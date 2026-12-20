-- pipeline_customer_counts: cek "hanya riwayat" per thread lewat index, bukan
-- hash seluruh pesan live.
--
-- Pada versi 20261220110000, planner boleh mengubah
--   not exists (select 1 from messages m where m.contact_id = c.id and not m.dari_history)
-- menjadi subplan ter-hash yang membaca SEMUA pesan live di tabel (semua
-- workspace) satu kali. Di PGlite rencana itu terlihat; di DB bersama tabel
-- messages besar, sehingga panggilan ini ~250 ms DB sementara
-- pipeline_counts (pencarian per kontak) ~30 ms.
--
-- Versi ini memakai LEFT JOIN LATERAL ... LIMIT 1: selalu pencarian per
-- thread lewat index pesan live (messages_balasan_idx), dan hanya untuk
-- thread di stage pertama (filter satu kali di dalam lateral). Hasil sama.
-- Hanya CREATE OR REPLACE satu fungsi; argumen dan kolom sama.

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
    -- Thread tunggal.
    select
      c.stage_id,
      c.stage_id = (select p.id from pertama p) and live.ada is null as hanya_riwayat,
      case when s.tipe = 'closing' then (
        select d.nilai from public.deals d
        where d.contact_id = c.id and d.dibatalkan_pada is null
        order by d.pada desc
        limit 1
      ) end as nilai
    from public.contacts c
    join public.stages s on s.id = c.stage_id
    left join lateral (
      select true as ada
      from public.messages m
      where c.stage_id = (select p.id from pertama p)
        and m.contact_id = c.id
        and not m.dari_history
      limit 1
    ) live on true
    where c.workspace_id = ws
      and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
      and (p_cs is null or c.assigned_to = p_cs)
      and not exists (select 1 from multi m where m.kunci = 'hp:' || c.nomor_hp)
    union all
    -- Pelanggan banyak thread: nilai = deal terakhir setiap thread Closing.
    select
      g.stage_id,
      g.stage_id = (select p.id from pertama p) and live.ada is null,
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
    left join lateral (
      select true as ada
      from public.messages m
      where g.stage_id = (select p.id from pertama p)
        and m.contact_id = any (g.ids)
        and not m.dari_history
      limit 1
    ) live on true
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
