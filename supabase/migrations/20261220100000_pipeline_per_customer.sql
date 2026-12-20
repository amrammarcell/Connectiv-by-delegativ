-- Pipeline: satu kartu per pelanggan (nomor HP sama di workspace), Inbox
-- tetap satu thread per nomor sales (20261205100000_thread_per_number).
--
-- Aturan (Owner/Supervisor/Super Admin):
--   * kolom kartu = stage thread "utama", yaitu thread paling maju:
--       ada thread di stage Closing → Closing;
--       selain itu thread di stage normal dengan urutan tertinggi;
--       Lost hanya jika semua thread Lost.
--     Seri: pesan terakhir paling baru, lalu id.
--   * kartu membawa semua thread pelanggan (threads, urut dari yang utama)
--     untuk chip "Sales · Stage";
--   * jumlah per kolom = pelanggan unik;
--   * "hanya riwayat" per pelanggan: tidak satu pun threadnya punya pesan
--     live (dari_history = false), dan hanya disembunyikan di stage pertama;
--   * seret / tombol di kartu memindahkan thread utama saja (id kartu).
-- CS: hanya melihat threadnya sendiri (RLS), dan tidak digabung: satu kartu
-- per thread, sama seperti sebelumnya (peran dicek eksplisit).
--
-- Filter nomor / CS berlaku per thread sebelum digabung: dengan filter
-- nomor X, kartu hanya berisi thread nomor X.
--
-- Aditif: tiga fungsi baru (security invoker; RLS contacts/messages/deals/
-- stages yang membatasi). pipeline_contacts/pipeline_counts tidak diubah
-- (dipakai kode yang sedang berjalan sampai versi baru ter-deploy).

-- ---------------------------------------------------------------------------
-- Pengelompokan bersama: satu baris per pelanggan dengan thread utamanya.
-- ---------------------------------------------------------------------------

create function public.pipeline_customer_groups(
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
  thread as (
    select
      c.id,
      c.wa_number_id,
      c.assigned_to,
      c.stage_id,
      s.tipe,
      coalesce(c.pesan_terakhir_pada, c.dibuat_pada) as aktivitas,
      c.jumlah_closing,
      c.total_closing,
      case when a.gabung then 'hp:' || c.nomor_hp else 'id:' || c.id::text end as kunci,
      row_number() over (
        partition by case when a.gabung then 'hp:' || c.nomor_hp else 'id:' || c.id::text end
        order by
          case s.tipe when 'closing' then 3 when 'normal' then 2 else 1 end desc,
          case when s.tipe = 'normal' then s.urutan end desc nulls last,
          coalesce(c.pesan_terakhir_pada, c.dibuat_pada) desc,
          c.id desc
      ) as ke
    from public.contacts c
    join public.stages s on s.id = c.stage_id
    cross join akses a
    where c.workspace_id = ws
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
  )
  select
    t.kunci,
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
  group by t.kunci;
$$;

-- ---------------------------------------------------------------------------
-- Kartu: argumen dan kolom sama dengan pipeline_contacts, ditambah threads.
-- id = thread utama; jumlah_closing/total_closing = total semua thread
-- pelanggan. urut: stage normal = aktivitas terakhir pelanggan; Closing/Lost
-- = yang paling baru dari itu dan deal terakhir yang tidak dibatalkan.
-- p_ids: kartu pelanggan yang punya salah satu thread ini (realtime).
-- ---------------------------------------------------------------------------

create function public.pipeline_customers(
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
  kartu as (
    select
      g.*,
      case
        when g.tipe = 'normal' then g.aktivitas
        -- greatest() mengabaikan null (tanpa deal aktif).
        else greatest(
          g.aktivitas,
          (select max(d.pada) from public.deals d where d.contact_id = any (g.ids) and d.dibatalkan_pada is null)
        )
      end as urut
    from public.pipeline_customer_groups(ws, p_wa_number, p_cs) g
    where (p_stage is null or g.stage_id = p_stage)
      and (p_ids is null or g.ids && p_ids)
      and (
        case
          when coalesce(p_tanpa_riwayat, true) and g.stage_id = (select p.id from pertama p)
            then exists (select 1 from public.messages m where m.contact_id = any (g.ids) and not m.dari_history)
          else true
        end
      )
  ),
  halaman as (
    select
      k.*,
      row_number() over (partition by k.stage_id order by k.urut desc, k.utama desc) as ke
    from kartu k
    where p_stage is null or p_kursor_waktu is null or (k.urut, k.utama) < (p_kursor_waktu, p_kursor_id)
  )
  select
    c.id, c.workspace_id,
    coalesce(c.nama, (select o.nama from public.contacts o where o.id = any (h.ids) and o.nama is not null limit 1)),
    c.nomor_hp, c.assigned_to, c.stage_id, c.sumber, c.ad_id,
    c.referral_headline, c.pesan_terakhir_pada, c.pesan_terakhir_cuplikan, c.arah_pesan_terakhir,
    c.menunggu_balasan_sejak, c.wa_number_id_terakhir, h.jumlah_closing, h.total_closing,
    h.urut, h.threads
  from halaman h
  join public.contacts c on c.id = h.utama
  join public.stages s on s.id = h.stage_id
  where h.ke <= least(greatest(coalesce(p_batas, 50), 1), 200)
  order by s.urutan, h.urut desc, h.utama desc;
$$;

-- ---------------------------------------------------------------------------
-- Jumlah pelanggan per stage (argumen dan kolom sama dengan pipeline_counts).
-- nilai = jumlah nilai deal terakhir yang tidak dibatalkan dari setiap thread
-- Closing milik pelanggan di kolom Closing.
-- ---------------------------------------------------------------------------

create function public.pipeline_customer_counts(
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
  pelanggan as (
    select
      g.stage_id,
      g.tipe,
      g.ids,
      case
        when g.stage_id = (select p.id from pertama p)
          then not exists (select 1 from public.messages m where m.contact_id = any (g.ids) and not m.dari_history)
        else false
      end as hanya_riwayat
    from public.pipeline_customer_groups(ws, p_wa_number, p_cs) g
  )
  select
    s.id,
    count(k.stage_id) filter (where not (coalesce(p_tanpa_riwayat, true) and k.hanya_riwayat)),
    count(k.stage_id) filter (where k.hanya_riwayat),
    coalesce(sum(
      case when k.tipe = 'closing' then (
        select sum(n.nilai)
        from public.contacts t
        join public.stages ts on ts.id = t.stage_id and ts.tipe = 'closing'
        cross join lateral (
          select d.nilai from public.deals d
          where d.contact_id = t.id and d.dibatalkan_pada is null
          order by d.pada desc
          limit 1
        ) n
        where t.id = any (k.ids)
      ) end
    ), 0)
  from public.stages s
  left join pelanggan k on k.stage_id = s.id
  where s.workspace_id = ws
  group by s.id, s.urutan
  order by s.urutan;
$$;

revoke execute on function
  public.pipeline_customer_groups(uuid, uuid, uuid),
  public.pipeline_customers(uuid, uuid, boolean, uuid, uuid, timestamptz, uuid, integer, uuid[]),
  public.pipeline_customer_counts(uuid, boolean, uuid, uuid)
from public, anon;

grant execute on function
  public.pipeline_customer_groups(uuid, uuid, uuid),
  public.pipeline_customers(uuid, uuid, boolean, uuid, uuid, timestamptz, uuid, integer, uuid[]),
  public.pipeline_customer_counts(uuid, boolean, uuid, uuid)
to authenticated;
