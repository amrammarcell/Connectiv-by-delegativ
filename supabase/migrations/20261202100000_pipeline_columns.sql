-- Pipeline per kolom: setiap stage memuat kartunya sendiri (50 teratas +
-- "Muat lebih" dengan keyset), jumlah per stage di header kolom, dan kontak
-- "hanya riwayat" (impor riwayat chat coexistence, belum pernah chat sejak
-- nomor tersambung) disembunyikan dari stage pertama secara default.
--
-- Aditif: satu index dan dua fungsi baru; tidak ada tabel/kolom/policy yang
-- diubah. Fungsi berjalan sebagai pemanggil (security invoker), jadi RLS
-- contacts/messages/deals/stages yang membatasi: CS hanya melihat kontak
-- miliknya, workspace lain kosong. Tidak ada pengecekan peran di sini.
--
-- Kontak "hanya riwayat" = tidak punya satu pun pesan dengan
-- dari_history = false (EXISTS memakai index parsial messages_balasan_idx).
-- Begitu kontak itu chat lagi, ia otomatis lolos dan muncul.
--
-- Urutan kartu (urut, menurun; id sebagai pemutus seri):
--   stage normal   : pesan terakhir (dibuat_pada bila belum ada pesan)
--   Closing / Lost : yang paling baru dari pesan terakhir dan deal terakhir
--                    yang tidak dibatalkan
-- Kursor = (urut, id) kartu terakhir halaman sebelumnya. Klien wajib
-- mengirim balik string urut apa adanya (presisi mikrodetik).

set lock_timeout = '5s';

-- Kartu per stage dalam satu workspace.
create index if not exists contacts_stage_idx on public.contacts (workspace_id, stage_id);

reset lock_timeout;

-- ---------------------------------------------------------------------------
-- Kartu satu stage (p_stage) atau p_batas teratas setiap stage (p_stage null,
-- untuk muatan awal; kursor diabaikan). p_ids: hanya kontak ini (pembaruan
-- realtime: kontak baru diperiksa lewat filter yang sama, termasuk riwayat).
-- ---------------------------------------------------------------------------

create function public.pipeline_contacts(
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
  urut timestamptz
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
  )
  select k.*
  from tahap t
  cross join lateral (
    select
      c.id, c.workspace_id, c.nama, c.nomor_hp, c.assigned_to, c.stage_id, c.sumber, c.ad_id,
      c.referral_headline, c.pesan_terakhir_pada, c.pesan_terakhir_cuplikan, c.arah_pesan_terakhir,
      c.menunggu_balasan_sejak, c.wa_number_id_terakhir, c.jumlah_closing, c.total_closing,
      u.urut
    from public.contacts c
    cross join lateral (
      select case
        when t.tipe = 'normal' then coalesce(c.pesan_terakhir_pada, c.dibuat_pada)
        -- greatest() mengabaikan null (kontak tanpa deal aktif).
        else greatest(
          coalesce(c.pesan_terakhir_pada, c.dibuat_pada),
          (select max(d.pada) from public.deals d where d.contact_id = c.id and d.dibatalkan_pada is null)
        )
      end as urut
    ) u
    where c.workspace_id = ws
      and c.stage_id = t.id
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
      and (p_ids is null or c.id = any (p_ids))
      and (
        not coalesce(p_tanpa_riwayat, true)
        or not t.es_pertama
        or exists (select 1 from public.messages m where m.contact_id = c.id and not m.dari_history)
      )
      and (
        p_stage is null
        or p_kursor_waktu is null
        or (u.urut, c.id) < (p_kursor_waktu, p_kursor_id)
      )
    order by u.urut desc, c.id desc
    limit least(greatest(coalesce(p_batas, 50), 1), 200)
  ) k
  order by t.urutan, k.urut desc, k.id desc;
$$;

-- ---------------------------------------------------------------------------
-- Jumlah per stage dengan filter yang sama. total = kartu yang ditampilkan
-- (tanpa kontak hanya riwayat bila p_tanpa_riwayat); riwayat = kontak hanya
-- riwayat di stage pertama (untuk tautan "+N dari riwayat chat"); nilai =
-- jumlah nilai deal terakhir yang tidak dibatalkan (stage Closing saja).
-- ---------------------------------------------------------------------------

create function public.pipeline_counts(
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
  kontak as (
    select
      c.id,
      c.stage_id,
      s.tipe,
      -- CASE menjamin EXISTS hanya dihitung untuk stage pertama.
      case
        when c.stage_id = (select p.id from pertama p)
          then not exists (select 1 from public.messages m where m.contact_id = c.id and not m.dari_history)
        else false
      end as hanya_riwayat
    from public.contacts c
    join public.stages s on s.id = c.stage_id
    where c.workspace_id = ws
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
  )
  select
    s.id,
    count(k.id) filter (where not (coalesce(p_tanpa_riwayat, true) and k.hanya_riwayat)),
    count(k.id) filter (where k.hanya_riwayat),
    coalesce(sum(
      case when k.tipe = 'closing' then (
        select d.nilai from public.deals d
        where d.contact_id = k.id and d.dibatalkan_pada is null
        order by d.pada desc
        limit 1
      ) end
    ), 0)
  from public.stages s
  left join kontak k on k.stage_id = s.id
  where s.workspace_id = ws
  group by s.id, s.urutan
  order by s.urutan;
$$;

revoke execute on function
  public.pipeline_contacts(uuid, uuid, boolean, uuid, uuid, timestamptz, uuid, integer, uuid[]),
  public.pipeline_counts(uuid, boolean, uuid, uuid)
from public, anon;

grant execute on function
  public.pipeline_contacts(uuid, uuid, boolean, uuid, uuid, timestamptz, uuid, integer, uuid[]),
  public.pipeline_counts(uuid, boolean, uuid, uuid)
to authenticated;
