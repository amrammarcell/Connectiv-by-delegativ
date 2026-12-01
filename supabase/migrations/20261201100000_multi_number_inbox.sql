-- Tampilan multi-nomor: jumlah per nomor untuk tab Inbox, nomor yang pernah
-- dipakai satu kontak (peringatan "pelanggan sama, nomor berbeda"), dan
-- perbandingan sales per nomor di dashboard.
--
-- Semua aditif (fungsi baru, tidak ada tabel/kolom yang diubah) dan berjalan
-- sebagai pemanggil (security invoker): RLS contacts/messages/deals yang
-- membatasi. CS hanya menghitung kontak miliknya; workspace lain kosong.
--
-- dashboard_numbers memakai deals.dibatalkan_pada dari migrasi
-- 20261130110000_deal_correction_repeat_order (harus diterapkan lebih dulu).

-- ---------------------------------------------------------------------------
-- Jumlah per nomor WA (nomor terakhir kontak) untuk tab nomor di Inbox.
-- wa_number_id null = kontak tanpa nomor terakhir (nomor sudah dihapus).
-- ---------------------------------------------------------------------------

create function public.inbox_number_summary(ws uuid)
returns table (wa_number_id uuid, total bigint, belum_dibaca bigint, menunggu bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    c.wa_number_id_terakhir,
    count(*),
    count(*) filter (
      where c.arah_pesan_terakhir = 'masuk' and (r.dibaca_pada is null or r.dibaca_pada < c.pesan_terakhir_pada)
    ),
    count(*) filter (where c.menunggu_balasan_sejak is not null)
  from public.contacts c
  left join public.contact_reads r on r.contact_id = c.id and r.user_id = (select auth.uid())
  where c.workspace_id = ws and c.pesan_terakhir_pada is not null
  group by c.wa_number_id_terakhir;
$$;

-- ---------------------------------------------------------------------------
-- Nomor WA yang pernah dipakai satu kontak (dari pesannya), untuk peringatan
-- di header percakapan bila nomor milik CS lain juga dihubungi.
-- ---------------------------------------------------------------------------

create function public.contact_wa_numbers(ws uuid, p_contact uuid)
returns table (wa_number_id uuid, jumlah bigint, terakhir timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.wa_number_id, count(*), max(m.dikirim_pada)
  from public.messages m
  where m.workspace_id = ws and m.contact_id = p_contact and m.wa_number_id is not null
  group by m.wa_number_id;
$$;

-- ---------------------------------------------------------------------------
-- Dashboard: perbandingan per nomor WA untuk rentang tanggal (Asia/Jakarta).
-- chat/closing/revenue = kohort kontak dibuat di rentang, per nomor terakhir
-- kontak (sama dengan dashboard_*_v2). closing = kontak dengan deal closing
-- yang tidak dibatalkan; revenue = jumlah nilai deal tersebut.
-- respon = percakapan yang dimulai customer di rentang, per nomor pesan
-- pembukanya (sama dengan dashboard_response_v2 dengan p_wa_number).
-- ---------------------------------------------------------------------------

create function public.dashboard_numbers(ws uuid, dari date, sampai date)
returns table (
  wa_number_id uuid,
  chat bigint,
  closing bigint,
  revenue numeric,
  respon_total bigint,
  median_menit numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  with kontak as (
    select c.id, c.wa_number_id_terakhir as nomor
    from public.contacts c
    where c.workspace_id = ws
      and (c.dibuat_pada at time zone 'Asia/Jakarta')::date between dari and sampai
  ),
  nilai as (
    select d.contact_id, sum(d.nilai) as revenue
    from public.deals d
    join kontak k on k.id = d.contact_id
    where d.workspace_id = ws and d.status = 'closing' and d.dibatalkan_pada is null
    group by d.contact_id
  ),
  per_kontak as (
    select k.nomor, count(*) as chat, count(n.contact_id) as closing, coalesce(sum(n.revenue), 0) as revenue
    from kontak k
    left join nilai n on n.contact_id = k.id
    group by k.nomor
  ),
  m as (
    select msg.contact_id, msg.wa_number_id, msg.arah, msg.dikirim_pada,
      lag(msg.arah) over (partition by msg.contact_id order by msg.dikirim_pada) as arah_sebelum
    from public.messages msg
    where msg.workspace_id = ws and not msg.dari_history
  ),
  mulai as (
    select contact_id, wa_number_id, dikirim_pada
    from m
    where arah = 'masuk'
      and (arah_sebelum is null or arah_sebelum = 'keluar')
      and (dikirim_pada at time zone 'Asia/Jakarta')::date between dari and sampai
  ),
  pasang as (
    select mu.wa_number_id,
      extract(epoch from (
        (select min(x.dikirim_pada) from public.messages x
         where x.contact_id = mu.contact_id and x.arah = 'keluar' and not x.dari_history
           and x.dikirim_pada > mu.dikirim_pada)
        - mu.dikirim_pada
      )) / 60.0 as menit
    from mulai mu
  ),
  respon as (
    select p.wa_number_id, count(*) as total,
      round(percentile_cont(0.5) within group (order by p.menit)::numeric, 1) as median_menit
    from pasang p
    group by p.wa_number_id
  ),
  gabung as (
    select nomor, chat, closing, revenue, 0::bigint as respon_total, null::numeric as median_menit from per_kontak
    union all
    select wa_number_id, 0, 0, 0, total, median_menit from respon
  )
  select g.nomor, sum(g.chat)::bigint, sum(g.closing)::bigint, sum(g.revenue), sum(g.respon_total)::bigint, max(g.median_menit)
  from gabung g
  group by g.nomor;
$$;

revoke execute on function
  public.inbox_number_summary(uuid),
  public.contact_wa_numbers(uuid, uuid),
  public.dashboard_numbers(uuid, date, date)
from public, anon;

grant execute on function
  public.inbox_number_summary(uuid),
  public.contact_wa_numbers(uuid, uuid),
  public.dashboard_numbers(uuid, date, date)
to authenticated;
