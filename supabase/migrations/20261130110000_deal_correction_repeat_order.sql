-- Koreksi deal + repeat order.
--
-- deals tetap append-only bagi user (update/delete dicabut); perubahan hanya
-- lewat correct_deal (dicatat di deal_revisions) dan cancel_deal (soft cancel).
-- Deal yang dibatalkan tidak dihitung di mana pun.
--
-- "Baru vs ulang" tidak disimpan: closing pertama yang tidak dibatalkan per
-- kontak (urut pada, id) = baru, sesudahnya = ulang; dihitung saat dibaca.
--
-- Aditif dan kompatibel dengan kode yang sedang berjalan: kolom baru nullable
-- / ber-default, fungsi lama hanya diganti isinya (signature sama),
-- inbox_contacts hanya mendapat dua kolom tambahan di akhir.

-- ---------------------------------------------------------------------------
-- Kolom baru
-- ---------------------------------------------------------------------------

alter table public.deals
  add column dibatalkan_pada timestamptz,
  add column dibatalkan_oleh uuid references public.profiles (id) on delete set null,
  add column alasan_batal text check (alasan_batal is null or length(alasan_batal) <= 500),
  add column dikoreksi_pada timestamptz,
  add constraint deals_batal_wajib_alasan
    check (dibatalkan_pada is null or length(trim(coalesce(alasan_batal, ''))) > 0);

-- Ringkasan closing per kontak (badge "Pelanggan lama"), dijaga trigger.
alter table public.contacts
  add column jumlah_closing integer not null default 0,
  add column total_closing bigint not null default 0;

-- ---------------------------------------------------------------------------
-- Riwayat koreksi
-- ---------------------------------------------------------------------------

create table public.deal_revisions (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  oleh_user uuid references public.profiles (id) on delete set null,
  pada timestamptz not null default now(),
  nilai_lama bigint,
  nilai_baru bigint,
  alasan_lost_lama public.alasan_lost,
  alasan_lost_baru public.alasan_lost,
  catatan_lama text,
  catatan_baru text,
  alasan_koreksi text not null check (length(trim(alasan_koreksi)) between 1 and 500)
);

create index deal_revisions_deal_idx on public.deal_revisions (deal_id, pada);
create index deal_revisions_workspace_idx on public.deal_revisions (workspace_id);

alter table public.deal_revisions enable row level security;
revoke all on public.deal_revisions from anon;
-- Hanya lewat correct_deal (security definer).
revoke insert, update, delete on public.deal_revisions from authenticated;

-- Sama dengan visibilitas deal (RLS deals → kontak yang terlihat).
create policy "melihat revisi dari deal yang terlihat" on public.deal_revisions
  for select to authenticated
  using (exists (select 1 from public.deals d where d.id = deal_id));

-- ---------------------------------------------------------------------------
-- Agregat closing per kontak
-- ---------------------------------------------------------------------------

create function public.sync_contact_closing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contact uuid;
  v_jumlah integer;
  v_total bigint;
begin
  if tg_op = 'DELETE' then
    v_contact := old.contact_id;
  else
    v_contact := new.contact_id;
  end if;

  select count(*)::integer, coalesce(sum(d.nilai), 0)::bigint
  into v_jumlah, v_total
  from public.deals d
  where d.contact_id = v_contact and d.status = 'closing' and d.dibatalkan_pada is null;

  -- Hanya menulis jika berubah (deal Lost tidak memicu update/Realtime kontak).
  update public.contacts c
  set jumlah_closing = v_jumlah, total_closing = v_total
  where c.id = v_contact
    and (c.jumlah_closing, c.total_closing) is distinct from (v_jumlah, v_total);
  return null;
end;
$$;

revoke execute on function public.sync_contact_closing() from public, anon, authenticated;

create trigger deals_sync_contact_closing
  after insert or delete or update of status, nilai, dibatalkan_pada on public.deals
  for each row execute function public.sync_contact_closing();

-- Backfill.
update public.contacts c
set jumlah_closing = x.jumlah, total_closing = x.total
from (
  select d.contact_id, count(*)::integer as jumlah, sum(d.nilai)::bigint as total
  from public.deals d
  where d.status = 'closing' and d.dibatalkan_pada is null
  group by d.contact_id
) x
where x.contact_id = c.id;

-- ---------------------------------------------------------------------------
-- Koreksi deal
-- ---------------------------------------------------------------------------
-- Owner/Supervisor/Super Admin kapan saja; CS hanya deal yang ia catat sendiri,
-- dalam 24 jam sejak pada, dan kontaknya masih di-assign ke dia. Status tidak
-- bisa diubah; deal yang dibatalkan tidak bisa dikoreksi.

create function public.correct_deal(
  p_deal uuid,
  p_nilai bigint,
  p_alasan_lost public.alasan_lost,
  p_catatan text,
  p_alasan_koreksi text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.deals;
  v_peran public.peran_workspace;
  v_uid uuid := (select auth.uid());
  v_catatan text := nullif(trim(p_catatan), '');
  v_alasan text := nullif(trim(p_alasan_koreksi), '');
begin
  select * into v from public.deals where id = p_deal for update;
  if not found then
    raise exception 'Deal tidak ditemukan' using errcode = '42501';
  end if;

  v_peran := public.role_in(v.workspace_id);
  if not (
    public.is_super_admin()
    or v_peran in ('owner', 'supervisor')
    or (
      v_peran = 'cs'
      and v.oleh_user = v_uid
      and now() - v.pada <= interval '24 hours'
      and exists (select 1 from public.contacts c where c.id = v.contact_id and c.assigned_to = v_uid)
    )
  ) then
    raise exception 'Tidak diizinkan mengoreksi deal ini' using errcode = '42501';
  end if;

  if v.dibatalkan_pada is not null then
    raise exception 'Deal yang dibatalkan tidak bisa dikoreksi' using errcode = '22023';
  end if;
  if v_alasan is null then
    raise exception 'Alasan koreksi wajib diisi' using errcode = '22023';
  end if;
  if v.status = 'closing' and (p_nilai is null or p_alasan_lost is not null) then
    raise exception 'Closing wajib nilai dan statusnya tidak bisa diubah' using errcode = '22023';
  end if;
  if v.status = 'lost' and (p_alasan_lost is null or p_nilai is not null) then
    raise exception 'Lost wajib alasan dan statusnya tidak bisa diubah' using errcode = '22023';
  end if;
  if p_nilai is not distinct from v.nilai
    and p_alasan_lost is not distinct from v.alasan_lost
    and v_catatan is not distinct from v.catatan then
    raise exception 'Tidak ada perubahan' using errcode = '22023';
  end if;

  insert into public.deal_revisions (
    deal_id, workspace_id, oleh_user,
    nilai_lama, nilai_baru, alasan_lost_lama, alasan_lost_baru, catatan_lama, catatan_baru, alasan_koreksi
  )
  values (
    v.id, v.workspace_id, v_uid,
    v.nilai, p_nilai, v.alasan_lost, p_alasan_lost, v.catatan, v_catatan, v_alasan
  );

  -- Check constraint deals tetap berlaku (nilai > 0, catatan wajib untuk Lainnya).
  update public.deals
  set nilai = p_nilai, alasan_lost = p_alasan_lost, catatan = v_catatan, dikoreksi_pada = now()
  where id = v.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pembatalan deal
-- ---------------------------------------------------------------------------
-- Owner/Supervisor/Super Admin. Jika deal ini adalah deal terbaru kontak yang
-- belum dibatalkan dan kontak masih di stage Closing/Lost yang sesuai, kontak
-- dikembalikan ke stage sebelum ia masuk ke stage itu (stage_history); jika
-- stage itu bukan stage normal atau sudah tidak ada: stage normal pertama.

create function public.cancel_deal(p_deal uuid, p_alasan text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.deals;
  v_alasan text := nullif(trim(p_alasan), '');
  v_contact public.contacts;
  v_stage uuid;
  v_target uuid;
begin
  select * into v from public.deals where id = p_deal for update;
  if not found then
    raise exception 'Deal tidak ditemukan' using errcode = '42501';
  end if;
  if not (public.is_super_admin() or public.role_in(v.workspace_id) in ('owner', 'supervisor')) then
    raise exception 'Hanya Owner atau Supervisor yang bisa membatalkan deal' using errcode = '42501';
  end if;
  if v.dibatalkan_pada is not null then
    raise exception 'Deal sudah dibatalkan' using errcode = '22023';
  end if;
  if v_alasan is null then
    raise exception 'Alasan pembatalan wajib diisi' using errcode = '22023';
  end if;
  if length(v_alasan) > 500 then
    raise exception 'Alasan pembatalan maksimal 500 karakter' using errcode = '22023';
  end if;

  update public.deals
  set dibatalkan_pada = now(), dibatalkan_oleh = (select auth.uid()), alasan_batal = v_alasan
  where id = v.id;

  select * into v_contact from public.contacts where id = v.contact_id for update;
  select s.id into v_stage
  from public.stages s
  where s.workspace_id = v.workspace_id and s.tipe = v.status::text::public.tipe_stage;

  if v_contact.stage_id is not distinct from v_stage
    and v_stage is not null
    and not exists (
      select 1 from public.deals d
      where d.contact_id = v.contact_id and d.id <> v.id and d.dibatalkan_pada is null
        and (d.pada, d.id) > (v.pada, v.id)
    ) then
    select s.id into v_target
    from public.stage_history h
    join public.stages s on s.id = h.dari_stage and s.tipe = 'normal' and s.workspace_id = v.workspace_id
    where h.contact_id = v.contact_id
      and h.id = (
        select h2.id from public.stage_history h2
        where h2.contact_id = v.contact_id and h2.ke_stage = v_stage
        order by h2.pada desc, h2.id desc
        limit 1
      );

    if v_target is null then
      select s.id into v_target
      from public.stages s
      where s.workspace_id = v.workspace_id and s.tipe = 'normal'
      order by s.urutan
      limit 1;
    end if;

    if v_target is not null then
      update public.contacts set stage_id = v_target where id = v.contact_id;
    end if;
  end if;
end;
$$;

revoke execute on function public.correct_deal(uuid, bigint, public.alasan_lost, text, text),
  public.cancel_deal(uuid, text) from public, anon;
grant execute on function public.correct_deal(uuid, bigint, public.alasan_lost, text, text),
  public.cancel_deal(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Dashboard: deal yang dibatalkan tidak dihitung (isi diganti, signature sama)
-- ---------------------------------------------------------------------------


-- v3 = v2 + revenue_ulang (closing ke-2 dst. per kontak). Kohort kontak per
-- tanggal dibuat, seperti v2.
create function public.dashboard_ads_v3(ws uuid, dari date, sampai date, p_wa_number uuid default null, p_cs uuid default null)
returns table (
  meta_ad_id text,
  nama_iklan text,
  nama_campaign text,
  spend numeric,
  chat bigint,
  closing bigint,
  revenue numeric,
  revenue_ulang numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  with kontak as (
    select c.id, c.ad_id
    from public.contacts c
    where c.workspace_id = ws
      and (c.dibuat_pada at time zone 'Asia/Jakarta')::date between dari and sampai
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
  ),
  urut as (
    select d.contact_id, d.nilai,
      row_number() over (partition by d.contact_id order by d.pada, d.id) as ke
    from public.deals d
    join kontak k on k.id = d.contact_id
    where d.status = 'closing' and d.dibatalkan_pada is null
  ),
  nilai as (
    select u.contact_id, sum(u.nilai) as revenue, coalesce(sum(u.nilai) filter (where u.ke > 1), 0) as revenue_ulang
    from urut u
    group by u.contact_id
  ),
  hasil as (
    select k.ad_id, count(*) as chat, count(n.contact_id) as closing,
      coalesce(sum(n.revenue), 0) as revenue, coalesce(sum(n.revenue_ulang), 0) as revenue_ulang
    from kontak k
    left join nilai n on n.contact_id = k.id
    group by k.ad_id
  ),
  biaya as (
    select a.meta_ad_id, sum(i.spend) as spend
    from public.ad_insights_daily i
    join public.ads a on a.id = i.ad_id
    where i.workspace_id = ws and i.tanggal between dari and sampai
    group by a.meta_ad_id
  )
  select
    coalesce(h.ad_id, b.meta_ad_id) as meta_ad_id,
    coalesce(
      a.nama_iklan,
      (select c.referral_headline from public.contacts c
       where c.workspace_id = ws and c.ad_id = coalesce(h.ad_id, b.meta_ad_id) and c.referral_headline is not null
       limit 1)
    ) as nama_iklan,
    a.nama_campaign,
    coalesce(b.spend, 0) as spend,
    coalesce(h.chat, 0) as chat,
    coalesce(h.closing, 0) as closing,
    coalesce(h.revenue, 0) as revenue,
    coalesce(h.revenue_ulang, 0) as revenue_ulang
  from hasil h
  full outer join biaya b on b.meta_ad_id = h.ad_id
  left join public.ads a on a.workspace_id = ws and a.meta_ad_id = coalesce(h.ad_id, b.meta_ad_id);
$$;

create or replace function public.dashboard_ads(ws uuid, dari date, sampai date, p_wa_number uuid default null)
returns table (
  meta_ad_id text,
  nama_iklan text,
  nama_campaign text,
  spend numeric,
  chat bigint,
  closing bigint,
  revenue numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select v.meta_ad_id, v.nama_iklan, v.nama_campaign, v.spend, v.chat, v.closing, v.revenue
  from public.dashboard_ads_v3(ws, dari, sampai, p_wa_number, null) v;
$$;

create or replace function public.dashboard_ads_v2(ws uuid, dari date, sampai date, p_wa_number uuid default null, p_cs uuid default null)
returns table (
  meta_ad_id text,
  nama_iklan text,
  nama_campaign text,
  spend numeric,
  chat bigint,
  closing bigint,
  revenue numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select v.meta_ad_id, v.nama_iklan, v.nama_campaign, v.spend, v.chat, v.closing, v.revenue
  from public.dashboard_ads_v3(ws, dari, sampai, p_wa_number, p_cs) v;
$$;

-- Funnel: "mencapai Closing" = punya deal closing yang tidak dibatalkan (bukan
-- stage_history, supaya pembatalan ikut mengoreksi funnel). Stage normal
-- tercapai jika pernah masuk ke stage itu atau sesudahnya, atau sudah Closing.
create or replace function public.dashboard_funnel_v2(ws uuid, dari date, sampai date, p_wa_number uuid default null, p_cs uuid default null)
returns table (stage_id uuid, nama text, urutan integer, tipe public.tipe_stage, jumlah bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with kontak as (
    select c.id
    from public.contacts c
    where c.workspace_id = ws
      and (c.dibuat_pada at time zone 'Asia/Jakarta')::date between dari and sampai
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
  ),
  capai as (
    select k.id,
      (select max(s.urutan)
       from public.stage_history h
       join public.stages s on s.id = h.ke_stage
       where h.contact_id = k.id and s.tipe = 'normal') as maks,
      exists (
        select 1 from public.deals d
        where d.contact_id = k.id and d.status = 'closing' and d.dibatalkan_pada is null
      ) as closing
    from kontak k
  )
  select s.id, s.nama, s.urutan, s.tipe,
    case
      when s.tipe = 'closing' then (select count(*) from capai where closing)
      else (select count(*) from capai where closing or maks >= s.urutan)
    end as jumlah
  from public.stages s
  where s.workspace_id = ws and s.tipe <> 'lost'
  order by s.urutan;
$$;

create or replace function public.dashboard_funnel(ws uuid, dari date, sampai date)
returns table (stage_id uuid, nama text, urutan integer, tipe public.tipe_stage, jumlah bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from public.dashboard_funnel_v2(ws, dari, sampai, null, null);
$$;

create or replace function public.dashboard_lost_reasons_v2(ws uuid, dari date, sampai date, p_wa_number uuid default null, p_cs uuid default null)
returns table (alasan public.alasan_lost, jumlah bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.alasan_lost, count(*)
  from public.deals d
  join public.contacts c on c.id = d.contact_id
  where d.workspace_id = ws
    and d.status = 'lost'
    and d.dibatalkan_pada is null
    and (d.pada at time zone 'Asia/Jakarta')::date between dari and sampai
    and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
    and (p_cs is null or c.assigned_to = p_cs)
  group by d.alasan_lost
  order by count(*) desc;
$$;

create or replace function public.dashboard_lost_reasons(ws uuid, dari date, sampai date)
returns table (alasan public.alasan_lost, jumlah bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from public.dashboard_lost_reasons_v2(ws, dari, sampai, null, null);
$$;

-- Order per TANGGAL ORDER (pada deal, Asia/Jakarta), dipecah baru vs ulang.
-- Urutan order dihitung dari seluruh riwayat kontak, lalu disaring tanggal,
-- jadi order ulang di periode ini tetap "ulang" walau order pertamanya lama.
-- Filter nomor/CS memakai nomor terakhir dan assign kontak saat ini.
create function public.dashboard_orders(ws uuid, dari date, sampai date, p_wa_number uuid default null, p_cs uuid default null)
returns table (
  order_baru bigint,
  order_ulang bigint,
  revenue_baru numeric,
  revenue_ulang numeric,
  order_iklan bigint,
  revenue_iklan numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  with urut as (
    select d.contact_id, d.nilai, d.pada,
      row_number() over (partition by d.contact_id order by d.pada, d.id) as ke
    from public.deals d
    where d.workspace_id = ws and d.status = 'closing' and d.dibatalkan_pada is null
  ),
  pilih as (
    select u.ke, u.nilai, c.ad_id
    from urut u
    join public.contacts c on c.id = u.contact_id
    where (u.pada at time zone 'Asia/Jakarta')::date between dari and sampai
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
  )
  select
    count(*) filter (where ke = 1),
    count(*) filter (where ke > 1),
    coalesce(sum(nilai) filter (where ke = 1), 0)::numeric,
    coalesce(sum(nilai) filter (where ke > 1), 0)::numeric,
    count(*) filter (where ad_id is not null),
    coalesce(sum(nilai) filter (where ad_id is not null), 0)::numeric
  from pilih;
$$;

revoke execute on function public.dashboard_ads_v3(uuid, date, date, uuid, uuid),
  public.dashboard_orders(uuid, date, date, uuid, uuid) from public, anon;
grant execute on function public.dashboard_ads_v3(uuid, date, date, uuid, uuid),
  public.dashboard_orders(uuid, date, date, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Inbox: dua kolom ringkasan closing di akhir (kode lama mengabaikannya).
-- Return type berubah, jadi drop + create dalam transaksi migrasi ini.
-- ---------------------------------------------------------------------------

drop function public.inbox_contacts(uuid, text, boolean, boolean, text, uuid, uuid, boolean, uuid, text, date, date, text, timestamptz, uuid, integer);

create function public.inbox_contacts(
  ws uuid,
  p_urutan text default 'terbaru',
  p_menunggu boolean default false,
  p_belum_dibaca boolean default false,
  p_sumber text default null,
  p_wa_number uuid default null,
  p_cs uuid default null,
  p_tanpa_cs boolean default false,
  p_stage uuid default null,
  p_iklan text default null,
  p_dari date default null,
  p_sampai date default null,
  p_cari text default null,
  p_kursor_waktu timestamptz default null,
  p_kursor_id uuid default null,
  p_batas integer default 50
)
returns table (
  id uuid,
  workspace_id uuid,
  nama text,
  nomor_hp text,
  assigned_to uuid,
  stage_id uuid,
  sumber text,
  ad_id text,
  referral_headline text,
  pesan_terakhir_pada timestamptz,
  pesan_terakhir_cuplikan text,
  arah_pesan_terakhir public.arah_pesan,
  menunggu_balasan_sejak timestamptz,
  wa_number_id_terakhir uuid,
  dibaca_pada timestamptz,
  jumlah_closing integer,
  total_closing bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id, c.workspace_id, c.nama, c.nomor_hp, c.assigned_to, c.stage_id, c.sumber, c.ad_id,
    c.referral_headline, c.pesan_terakhir_pada, c.pesan_terakhir_cuplikan, c.arah_pesan_terakhir,
    c.menunggu_balasan_sejak, c.wa_number_id_terakhir, r.dibaca_pada,
    c.jumlah_closing, c.total_closing
  from public.contacts c
  left join public.contact_reads r on r.contact_id = c.id and r.user_id = (select auth.uid())
  where c.workspace_id = ws
    and c.pesan_terakhir_pada is not null
    and ((not p_menunggu and p_urutan <> 'menunggu') or c.menunggu_balasan_sejak is not null)
    and (not p_belum_dibaca or (
      c.arah_pesan_terakhir = 'masuk' and (r.dibaca_pada is null or r.dibaca_pada < c.pesan_terakhir_pada)
    ))
    and (p_sumber is null or c.sumber = p_sumber)
    and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
    and (p_cs is null or c.assigned_to = p_cs)
    and (not p_tanpa_cs or c.assigned_to is null)
    and (p_stage is null or c.stage_id = p_stage)
    and (p_iklan is null or c.ad_id = p_iklan)
    and (p_dari is null or (c.pesan_terakhir_pada at time zone 'Asia/Jakarta')::date >= p_dari)
    and (p_sampai is null or (c.pesan_terakhir_pada at time zone 'Asia/Jakarta')::date <= p_sampai)
    and (
      p_cari is null or btrim(p_cari) = ''
      or c.nama ilike '%' || replace(replace(replace(btrim(p_cari), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      -- angka saja; awalan 0 (format lokal) dicocokkan sebagai 62
      or (regexp_replace(p_cari, '\D', '', 'g') <> ''
        and c.nomor_hp like '%' || regexp_replace(regexp_replace(p_cari, '\D', '', 'g'), '^0', '62') || '%')
    )
    and (
      p_kursor_waktu is null
      or (p_urutan = 'menunggu' and (c.menunggu_balasan_sejak, c.id) > (p_kursor_waktu, p_kursor_id))
      or (p_urutan <> 'menunggu' and (c.pesan_terakhir_pada, c.id) < (p_kursor_waktu, p_kursor_id))
    )
  order by
    case when p_urutan = 'menunggu' then c.menunggu_balasan_sejak end asc,
    case when p_urutan <> 'menunggu' then c.pesan_terakhir_pada end desc,
    case when p_urutan = 'menunggu' then c.id end asc,
    case when p_urutan <> 'menunggu' then c.id end desc
  limit least(greatest(coalesce(p_batas, 50), 1), 200);
$$;

revoke execute on function public.inbox_contacts(uuid, text, boolean, boolean, text, uuid, uuid, boolean, uuid, text, date, date, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.inbox_contacts(uuid, text, boolean, boolean, text, uuid, uuid, boolean, uuid, text, date, date, text, timestamptz, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Metrik pilot: deal yang dibatalkan tidak dihitung (isi diganti).
-- ---------------------------------------------------------------------------

create or replace function public.pilot_metrics(ws uuid, dari date, sampai date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mulai timestamptz := (dari::timestamp at time zone 'Asia/Jakarta');
  v_akhir timestamptz := ((sampai + 1)::timestamp at time zone 'Asia/Jakarta');
  v_mirror jsonb;
  v_referral jsonb;
  v_closing jsonb;
  v_ctwa jsonb;
  v_visits jsonb;
  v_messages jsonb;
begin
  -- 1. Mirroring: ID pesan yang dikirim Meta lewat webhook (pesan masuk, echo
  -- balasan CS, riwayat) untuk nomor workspace ini, dibanding yang tersimpan.
  -- Tipe yang memang tidak disimpan (system, unsupported, ephemeral, edit,
  -- revoke) tidak dihitung.
  with nomor as (
    select n.phone_number_id from public.wa_numbers n where n.workspace_id = ws
  ),
  ev as (
    select e.id as event_id, e.payload_mentah as p, e.diproses
    from public.webhook_events e
    where e.diterima_pada >= v_mulai and e.diterima_pada < v_akhir
      and e.signature_valid is distinct from false
  ),
  ch as (
    select ev.event_id, c ->> 'field' as field, c -> 'value' as v, ev.diproses
    from ev,
      jsonb_array_elements(public.pilot_json_array(ev.p -> 'entry')) en,
      jsonb_array_elements(public.pilot_json_array(en -> 'changes')) c
    where c -> 'value' -> 'metadata' ->> 'phone_number_id' in (select phone_number_id from nomor)
  ),
  msg as (
    select ch.field, m from ch, jsonb_array_elements(public.pilot_json_array(ch.v -> 'messages')) m
    where ch.field = 'messages'
    union all
    select ch.field, m from ch, jsonb_array_elements(public.pilot_json_array(ch.v -> 'message_echoes')) m
    where ch.field = 'smb_message_echoes'
    union all
    select ch.field, m
    from ch,
      jsonb_array_elements(public.pilot_json_array(ch.v -> 'history')) h,
      jsonb_array_elements(public.pilot_json_array(h -> 'threads')) t,
      jsonb_array_elements(public.pilot_json_array(t -> 'messages')) m
    where ch.field = 'history'
  ),
  ids as (
    select m ->> 'id' as wa_id, bool_or(field = 'history') as riwayat
    from msg
    where m ->> 'id' is not null
      and coalesce(m ->> 'type', '') not in ('system', 'unsupported', 'ephemeral', 'edit', 'revoke')
    group by m ->> 'id'
  ),
  cek as (
    select ids.riwayat, exists (select 1 from public.messages x where x.wa_message_id = ids.wa_id) as ada
    from ids
  ),
  ref as (
    select m ->> 'from' as pengirim, nullif(m -> 'referral' ->> 'source_id', '') as source_id
    from msg
    where field = 'messages' and jsonb_typeof(m -> 'referral') = 'object'
  )
  select
    jsonb_build_object(
      'dikirim_meta', (select count(*) from cek),
      'tersimpan', (select count(*) from cek where ada),
      'dikirim_meta_live', (select count(*) from cek where not riwayat),
      'tersimpan_live', (select count(*) from cek where not riwayat and ada),
      'event_total', (select count(distinct ch.event_id) from ch),
      'event_belum_diproses', (select count(distinct ch.event_id) from ch where not ch.diproses)
    ),
    jsonb_build_object(
      'pelanggan_referral', (select count(distinct pengirim) from ref),
      'pelanggan_referral_dengan_id', (select count(distinct pengirim) from ref where source_id is not null)
    )
  into v_mirror, v_referral;

  -- Pesan tersimpan (non-riwayat) di rentang, untuk konteks.
  select jsonb_build_object(
    'masuk', count(*) filter (where m.arah = 'masuk'),
    'keluar', count(*) filter (where m.arah = 'keluar')
  )
  into v_messages
  from public.messages m
  where m.workspace_id = ws and not m.dari_history
    and m.dikirim_pada >= v_mulai and m.dikirim_pada < v_akhir;

  -- 2. Chat ditandai Closing/Lost: kohort kontak yang dibuat di rentang dan
  -- punya minimal satu pesan non-riwayat (chat sungguhan, bukan impor riwayat).
  with kontak as (
    select c.id
    from public.contacts c
    where c.workspace_id = ws and c.dibuat_pada >= v_mulai and c.dibuat_pada < v_akhir
      and exists (select 1 from public.messages m where m.contact_id = c.id and not m.dari_history)
  ),
  tandai as (
    select k.id,
      bool_or(d.status = 'closing') as closing,
      bool_or(d.status = 'lost') as lost
    from kontak k
    join public.deals d on d.contact_id = k.id and d.dibatalkan_pada is null
    group by k.id
  )
  select jsonb_build_object(
    'kontak', (select count(*) from kontak),
    'ditandai', (select count(*) from tandai),
    'closing', (select count(*) from tandai where closing),
    'lost', (select count(*) from tandai where lost and not closing)
  )
  into v_closing;

  -- 3. CTWA: percakapan dari iklan menurut Meta (insights) dibanding chat
  -- yang membawa ID iklan; plus kontak baru yang teratribusi ke iklan.
  select jsonb_build_object(
    'percakapan_meta', coalesce((
      select sum(i.percakapan_dimulai) from public.ad_insights_daily i
      where i.workspace_id = ws and i.tanggal between dari and sampai
    ), 0),
    'akun_iklan_aktif', (select count(*) from public.ad_accounts a where a.workspace_id = ws and a.aktif),
    'kontak_ctwa', (
      select count(*) from public.contacts c
      where c.workspace_id = ws and c.ad_id is not null
        and c.referral_pada >= v_mulai and c.referral_pada < v_akhir
    ),
    'kontak_ctwa_iklan_dikenal', (
      select count(*) from public.contacts c
      where c.workspace_id = ws and c.ad_id is not null
        and c.referral_pada >= v_mulai and c.referral_pada < v_akhir
        and exists (select 1 from public.ads a where a.workspace_id = ws and a.meta_ad_id = c.ad_id)
    )
  ) || v_referral
  into v_ctwa;

  -- 4. Kunjungan dashboard Owner/Supervisor.
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', x.user_id, 'nama', x.nama, 'peran', x.peran, 'kunjungan', x.kunjungan, 'terakhir', x.terakhir
  ) order by x.kunjungan desc, x.nama), '[]'::jsonb)
  into v_visits
  from (
    select m.user_id, coalesce(p.nama, p.email) as nama, m.peran::text as peran,
      count(v.id) as kunjungan, max(v.pada) as terakhir
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    left join public.page_visits v
      on v.user_id = m.user_id and v.workspace_id = ws and v.halaman = 'dashboard'
      and v.pada >= v_mulai and v.pada < v_akhir
    where m.workspace_id = ws and m.peran in ('owner', 'supervisor')
    group by m.user_id, p.nama, p.email, m.peran
  ) x;

  return jsonb_build_object(
    'mirror', v_mirror || jsonb_build_object('pesan', v_messages),
    'closing', v_closing,
    'ctwa', v_ctwa,
    'kunjungan', v_visits
  );
end;
$$;
