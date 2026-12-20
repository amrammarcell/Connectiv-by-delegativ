-- Pipeline per pelanggan: versi cepat dari fungsi di
-- 20261220100000_pipeline_per_customer (hasil sama, argumen dan kolom sama).
--
-- Masalah: pipeline_customer_groups mengelompokkan SELURUH workspace setiap
-- panggilan (window + array_agg + jsonb_agg untuk ~11 ribu thread di
-- Hurricane), dan karena fungsinya punya SET search_path ia tidak di-inline,
-- jadi filter stage / p_ids baru berlaku sesudahnya. Akibatnya
-- pipeline_customers dan pipeline_customer_counts ~550 ms waktu DB per
-- panggilan, termasuk setiap pembaruan realtime (p_ids).
--
-- Perbaikan: hampir semua pelanggan hanya punya satu thread. Pengelompokan
-- hanya dikerjakan untuk nomor HP yang punya lebih dari satu thread (setelah
-- filter nomor/CS), lewat fungsi bantu baru pipeline_customer_multi. Thread
-- lainnya diperlakukan seperti pipeline_contacts lama: dibaca per stage lewat
-- contacts_stage_idx, p_ids langsung dipakai sebagai filter, dan threads
-- (jsonb) hanya dibangun untuk kartu yang dikembalikan. Pada muatan kartu,
-- EXISTS "hanya riwayat" hanya dihitung untuk kandidat stage pertama sesuai
-- urutan sampai halaman penuh (subquery ber-ORDER BY dengan OFFSET 0 supaya
-- filter tidak didorong ke bawah sort).
--
-- Tanpa index baru: pengelompokan per nomor HP memakai index unik
-- contacts_workspace_phone_number_key (workspace_id, nomor_hp, wa_number_id).
-- Hanya CREATE FUNCTION / CREATE OR REPLACE (tanpa tabel, kolom, policy).
-- CS (gabung = false): pipeline_customer_multi kosong, semua thread lewat
-- jalur satu thread, sama seperti sebelumnya.

-- ---------------------------------------------------------------------------
-- Pelanggan dengan lebih dari satu thread (setelah filter), sudah
-- dikelompokkan. Kolom sama dengan pipeline_customer_groups. p_ids: hanya
-- nomor HP milik thread-thread ini (pembaruan realtime).
-- ---------------------------------------------------------------------------

create function public.pipeline_customer_multi(
  ws uuid,
  p_wa_number uuid default null,
  p_cs uuid default null,
  p_ids uuid[] default null
)
returns table (
  kunci text,
  utama uuid,
  stage_id uuid,
  tipe public.tipe_stage,
  ids uuid[],
  threads jsonb,
  aktivitas timestamptz,
  jumlah_closing integer,
  total_closing bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with hp as (
    select c.nomor_hp
    from public.contacts c
    where coalesce(public.is_super_admin() or public.role_in(ws) in ('owner', 'supervisor'), false)
      and c.workspace_id = ws
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
      and (
        p_ids is null
        or c.nomor_hp in (select i.nomor_hp from public.contacts i where i.workspace_id = ws and i.id = any (p_ids))
      )
    group by c.nomor_hp
    having count(*) > 1
  ),
  thread as (
    select
      c.id,
      c.nomor_hp,
      c.wa_number_id,
      c.assigned_to,
      c.stage_id,
      s.tipe,
      coalesce(c.pesan_terakhir_pada, c.dibuat_pada) as aktivitas,
      c.jumlah_closing,
      c.total_closing,
      row_number() over (
        partition by c.nomor_hp
        order by
          case s.tipe when 'closing' then 3 when 'normal' then 2 else 1 end desc,
          case when s.tipe = 'normal' then s.urutan end desc nulls last,
          coalesce(c.pesan_terakhir_pada, c.dibuat_pada) desc,
          c.id desc
      ) as ke
    from public.contacts c
    join public.stages s on s.id = c.stage_id
    where c.workspace_id = ws
      and c.nomor_hp in (select hp.nomor_hp from hp)
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
  )
  select
    'hp:' || t.nomor_hp,
    (array_agg(t.id order by t.ke))[1],
    (array_agg(t.stage_id order by t.ke))[1],
    (array_agg(t.tipe order by t.ke))[1],
    array_agg(t.id order by t.ke),
    jsonb_agg(
      jsonb_build_object('id', t.id, 'wa_number_id', t.wa_number_id, 'assigned_to', t.assigned_to, 'stage_id', t.stage_id)
      order by t.ke
    ),
    max(t.aktivitas),
    sum(t.jumlah_closing)::integer,
    sum(t.total_closing)::bigint
  from thread t
  group by t.nomor_hp;
$$;

-- ---------------------------------------------------------------------------
-- Semua pelanggan (hasil sama dengan versi sebelumnya): pelanggan banyak
-- thread dari pipeline_customer_multi + thread tunggal apa adanya.
-- ---------------------------------------------------------------------------

create or replace function public.pipeline_customer_groups(
  ws uuid,
  p_wa_number uuid default null,
  p_cs uuid default null
)
returns table (
  kunci text,
  utama uuid,
  stage_id uuid,
  tipe public.tipe_stage,
  ids uuid[],
  threads jsonb,
  aktivitas timestamptz,
  jumlah_closing integer,
  total_closing bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with akses as (
    select coalesce(public.is_super_admin() or public.role_in(ws) in ('owner', 'supervisor'), false) as gabung
  ),
  multi as materialized (
    select * from public.pipeline_customer_multi(ws, p_wa_number, p_cs, null)
  )
  select m.kunci, m.utama, m.stage_id, m.tipe, m.ids, m.threads, m.aktivitas, m.jumlah_closing, m.total_closing
  from multi m
  union all
  select
    case when a.gabung then 'hp:' || c.nomor_hp else 'id:' || c.id::text end,
    c.id,
    c.stage_id,
    s.tipe,
    array[c.id],
    jsonb_build_array(
      jsonb_build_object('id', c.id, 'wa_number_id', c.wa_number_id, 'assigned_to', c.assigned_to, 'stage_id', c.stage_id)
    ),
    coalesce(c.pesan_terakhir_pada, c.dibuat_pada),
    c.jumlah_closing,
    c.total_closing::bigint
  from public.contacts c
  join public.stages s on s.id = c.stage_id
  cross join akses a
  where c.workspace_id = ws
    and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
    and (p_cs is null or c.assigned_to = p_cs)
    and not exists (select 1 from multi m where m.kunci = 'hp:' || c.nomor_hp);
$$;

-- ---------------------------------------------------------------------------
-- Kartu (aturan sama dengan 20261220100000). Struktur mengikuti
-- pipeline_contacts: per stage (lateral) ambil kandidat terurut, saring
-- "hanya riwayat" sambil jalan, berhenti di p_batas.
-- ---------------------------------------------------------------------------

create or replace function public.pipeline_customers(
  ws uuid,
  p_stage uuid default null,
  p_tanpa_riwayat boolean default true,
  p_wa_number uuid default null,
  p_cs uuid default null,
  p_kursor_waktu timestamptz default null,
  p_kursor_id uuid default null,
  p_batas integer default 50,
  p_ids uuid[] default null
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
  jumlah_closing integer,
  total_closing bigint,
  urut timestamptz,
  threads jsonb
)
language sql
stable
security invoker
set search_path = ''
as $$
  with pertama as (
    select s.id
    from public.stages s
    where s.workspace_id = ws and s.tipe = 'normal'
    order by s.urutan
    limit 1
  ),
  tahap as (
    select s.id, s.tipe, s.urutan, coalesce(s.id = (select p.id from pertama p), false) as es_pertama
    from public.stages s
    where s.workspace_id = ws and (p_stage is null or s.id = p_stage)
  ),
  multi as materialized (
    select * from public.pipeline_customer_multi(ws, p_wa_number, p_cs, p_ids)
  ),
  -- Satu baris per pelanggan: thread tunggal (threads null, dibangun di akhir)
  -- dan pelanggan banyak thread. Dipakai sekali (di lateral), jadi di-inline
  -- dan filter stage ikut turun ke contacts_stage_idx.
  kandidat as (
    select
      c.id as utama,
      c.stage_id,
      array[c.id] as ids,
      null::jsonb as threads,
      coalesce(c.pesan_terakhir_pada, c.dibuat_pada) as aktivitas,
      c.jumlah_closing,
      c.total_closing::bigint as total_closing
    from public.contacts c
    where c.workspace_id = ws
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
      and (p_ids is null or c.id = any (p_ids))
      and not exists (select 1 from multi m where m.kunci = 'hp:' || c.nomor_hp)
    union all
    select m.utama, m.stage_id, m.ids, m.threads, m.aktivitas, m.jumlah_closing, m.total_closing
    from multi m
    where p_ids is null or m.ids && p_ids
  )
  select
    c.id, c.workspace_id,
    coalesce(c.nama, (select o.nama from public.contacts o where o.id = any (h.ids) and o.nama is not null limit 1)),
    c.nomor_hp, c.assigned_to, c.stage_id, c.sumber, c.ad_id,
    c.referral_headline, c.pesan_terakhir_pada, c.pesan_terakhir_cuplikan, c.arah_pesan_terakhir,
    c.menunggu_balasan_sejak, c.wa_number_id_terakhir, h.jumlah_closing, h.total_closing,
    h.urut,
    coalesce(
      h.threads,
      jsonb_build_array(
        jsonb_build_object('id', c.id, 'wa_number_id', c.wa_number_id, 'assigned_to', c.assigned_to, 'stage_id', c.stage_id)
      )
    )
  from tahap t
  cross join lateral (
    select r.*
    from (
      select k.*, u.urut
      from kandidat k
      cross join lateral (
        select case
          when t.tipe = 'normal' then k.aktivitas
          -- greatest() mengabaikan null (tanpa deal aktif).
          else greatest(
            k.aktivitas,
            (select max(d.pada) from public.deals d where d.contact_id = any (k.ids) and d.dibatalkan_pada is null)
          )
        end as urut
      ) u
      where k.stage_id = t.id
        and (
          p_stage is null
          or p_kursor_waktu is null
          or (u.urut, k.utama) < (p_kursor_waktu, p_kursor_id)
        )
      order by u.urut desc, k.utama desc
      -- Pagar optimizer: EXISTS di bawah dihitung setelah sort, berurutan,
      -- dan berhenti begitu p_batas kartu lolos.
      offset 0
    ) r
    where not coalesce(p_tanpa_riwayat, true)
      or not t.es_pertama
      or exists (select 1 from public.messages m where m.contact_id = any (r.ids) and not m.dari_history)
    limit least(greatest(coalesce(p_batas, 50), 1), 200)
  ) h
  join public.contacts c on c.id = h.utama
  order by t.urutan, h.urut desc, h.utama desc;
$$;

-- ---------------------------------------------------------------------------
-- Jumlah pelanggan per stage (aturan sama dengan 20261220100000).
-- ---------------------------------------------------------------------------

create or replace function public.pipeline_customer_counts(
  ws uuid,
  p_tanpa_riwayat boolean default true,
  p_wa_number uuid default null,
  p_cs uuid default null
)
returns table (stage_id uuid, total bigint, riwayat bigint, nilai numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with pertama as (
    select s.id
    from public.stages s
    where s.workspace_id = ws and s.tipe = 'normal'
    order by s.urutan
    limit 1
  ),
  multi as materialized (
    select * from public.pipeline_customer_multi(ws, p_wa_number, p_cs, null)
  ),
  pelanggan as (
    -- Thread tunggal: sama dengan pipeline_counts.
    select
      c.stage_id,
      -- CASE menjamin EXISTS hanya dihitung untuk stage pertama.
      case
        when c.stage_id = (select p.id from pertama p)
          then not exists (select 1 from public.messages m where m.contact_id = c.id and not m.dari_history)
        else false
      end as hanya_riwayat,
      case when s.tipe = 'closing' then (
        select d.nilai from public.deals d
        where d.contact_id = c.id and d.dibatalkan_pada is null
        order by d.pada desc
        limit 1
      ) end as nilai
    from public.contacts c
    join public.stages s on s.id = c.stage_id
    where c.workspace_id = ws
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
      and not exists (select 1 from multi m where m.kunci = 'hp:' || c.nomor_hp)
    union all
    -- Pelanggan banyak thread: nilai = deal terakhir setiap thread Closing.
    select
      g.stage_id,
      case
        when g.stage_id = (select p.id from pertama p)
          then not exists (select 1 from public.messages m where m.contact_id = any (g.ids) and not m.dari_history)
        else false
      end,
      case when g.tipe = 'closing' then (
        select sum(n.nilai)
        from public.contacts t
        join public.stages ts on ts.id = t.stage_id and ts.tipe = 'closing'
        cross join lateral (
          select d.nilai from public.deals d
          where d.contact_id = t.id and d.dibatalkan_pada is null
          order by d.pada desc
          limit 1
        ) n
        where t.id = any (g.ids)
      ) end
    from multi g
  )
  select
    s.id,
    count(k.stage_id) filter (where not (coalesce(p_tanpa_riwayat, true) and k.hanya_riwayat)),
    count(k.stage_id) filter (where k.hanya_riwayat),
    coalesce(sum(k.nilai), 0)
  from public.stages s
  left join pelanggan k on k.stage_id = s.id
  where s.workspace_id = ws
  group by s.id, s.urutan
  order by s.urutan;
$$;

revoke execute on function public.pipeline_customer_multi(uuid, uuid, uuid, uuid[]) from public, anon;
grant execute on function public.pipeline_customer_multi(uuid, uuid, uuid, uuid[]) to authenticated;
