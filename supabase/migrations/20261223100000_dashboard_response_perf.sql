-- Kecepatan respon di Dashboard: hasil dan signature sama, kerja jauh lebih sedikit.
--
-- Versi lama membaca semua pesan live workspace lalu, untuk setiap pesan pembuka,
-- membaca ulang semua balasan kontak itu (Hurricane 30 hari: ±549 ribu buffer).
-- Versi ini membaca pesan mulai tanggal `dari` satu kali; pesan sebelumnya dan
-- balasan pertama dihitung dari satu urutan yang sama.
--
-- Waktu WhatsApp berpresisi detik, jadi pesan masuk dan keluar bisa seri. Dulu
-- urutannya acak (total bisa berubah antar pemanggilan); sekarang seri diurutkan
-- menurut waktu tersimpan, lalu id.
--
-- create or replace mempertahankan grant yang ada.

create or replace function public.dashboard_response_v2(ws uuid, dari date, sampai date, p_wa_number uuid default null, p_cs uuid default null)
returns table (
  assigned_to uuid,
  is_total boolean,
  total bigint,
  dibalas bigint,
  median_menit numeric,
  p90_menit numeric,
  cepat bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with m as (
    select msg.contact_id, msg.arah, msg.dikirim_pada,
      -- Urutan menurun: lead = pesan sebelumnya menurut waktu.
      lead(msg.arah) over (
        partition by msg.contact_id order by msg.dikirim_pada desc, msg.dibuat_pada desc, msg.id desc
      ) as arah_sebelum,
      -- Balasan pertama yang waktunya benar-benar setelah pesan ini.
      min(msg.dikirim_pada) filter (where msg.arah = 'keluar')
        over (w range between unbounded preceding and interval '1 microsecond' preceding) as balasan
    from public.messages msg
    where msg.workspace_id = ws and not msg.dari_history
      and msg.dikirim_pada >= (dari::timestamp at time zone 'Asia/Jakarta')
      and (p_wa_number is null or msg.wa_number_id = p_wa_number)
    window w as (partition by msg.contact_id order by msg.dikirim_pada desc)
  ),
  pasang as (
    select m.contact_id, extract(epoch from (m.balasan - m.dikirim_pada)) / 60.0 as menit
    from m
    where m.arah = 'masuk'
      and m.dikirim_pada < ((sampai + 1)::timestamp at time zone 'Asia/Jakarta')
      and (
        m.arah_sebelum = 'keluar'
        -- Pesan pertama kontak dalam rentang: lihat satu pesan sebelum `dari`.
        or (m.arah_sebelum is null and coalesce((
          select x.arah from public.messages x
          where x.contact_id = m.contact_id and not x.dari_history
            and x.dikirim_pada < (dari::timestamp at time zone 'Asia/Jakarta')
            and (p_wa_number is null or x.wa_number_id = p_wa_number)
          order by x.dikirim_pada desc, x.dibuat_pada desc, x.id desc
          limit 1
        ), 'keluar') = 'keluar')
      )
  ),
  batas as (
    select w.batas_kuning_menit as kuning from public.workspaces w where w.id = ws
  )
  select
    c.assigned_to,
    grouping(c.assigned_to) = 1 as is_total,
    count(*) as total,
    count(p.menit) as dibalas,
    round(percentile_cont(0.5) within group (order by p.menit)::numeric, 1) as median_menit,
    round(percentile_cont(0.9) within group (order by p.menit)::numeric, 1) as p90_menit,
    count(*) filter (where p.menit <= (select kuning from batas)) as cepat
  from pasang p
  join public.contacts c on c.id = p.contact_id
  where p_cs is null or c.assigned_to = p_cs
  group by grouping sets ((c.assigned_to), ());
$$;
