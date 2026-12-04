-- Satu percakapan per (nomor HP pelanggan, nomor WA sales).
--
-- Sebelumnya kontak unik per (workspace_id, nomor_hp): pelanggan yang chat ke
-- tiga nomor sales menjadi SATU kontak milik CS nomor pertama, sehingga CS
-- nomor lain tidak melihat percakapannya sendiri (RLS CS = kontak miliknya).
-- Sekarang tiap nomor sales punya thread sendiri dengan stage, deal, catatan,
-- dan atribusi first-touch sendiri, di-assign ke wa_numbers.cs_pemilik.
--
-- Isi migrasi ini (satu transaksi, aman untuk DB live dan kompatibel dengan
-- kode yang sedang berjalan, yang tidak menulis kontak sendiri):
--   1. kolom contacts.wa_number_id (nomor sales thread), diisi untuk kontak
--      yang ada dengan aturan yang sama dengan pemisahan di
--      20261205110000_split_multi_number_contacts: nomor milik CS yang
--      di-assign, selain itu nomor pesan pertama, selain itu nomor terakhir;
--   2. unique (workspace_id, nomor_hp) diganti unique index
--      (workspace_id, nomor_hp, wa_number_id) NULLS NOT DISTINCT;
--   3. ingest_message (signature sama) mencari/membuat kontak per nomor HP
--      DAN nomor sales; atribusi, status menunggu, dan buka ulang Closing/Lost
--      otomatis per thread karena semuanya per kontak;
--   4. fungsi baru contact_other_threads (thread lain dengan nomor HP sama,
--      hanya Owner/Supervisor/Super Admin) dan dashboard_unique_customers.
--
-- Kontak lama yang pesannya tersebar di beberapa nomor tetap satu kontak
-- sampai 20261205110000 dijalankan; pesan BARU ke nomor lain sudah masuk ke
-- thread nomor itu (pemisahan akan memindahkan pesan lama ke thread tersebut).
--
-- Sinkronisasi kontak smb_app_state_sync tidak membuat kontak (adapter
-- mengabaikan field itu), jadi tidak ada jalur lain yang perlu diubah.

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Kolom nomor sales thread
-- ---------------------------------------------------------------------------

alter table public.contacts
  add column if not exists wa_number_id uuid references public.wa_numbers (id) on delete set null;

comment on column public.contacts.wa_number_id is
  'Nomor WA sales thread ini. Identitas kontak = (workspace_id, nomor_hp, wa_number_id).';

-- Kontak yang ada: nomor yang dipakai pesannya dan dimiliki CS yang di-assign;
-- selain itu nomor pesan pertama; selain itu nomor terakhir (kontak tanpa pesan).
update public.contacts c
set wa_number_id = coalesce(
  (
    select m.wa_number_id
    from public.messages m
    join public.wa_numbers n on n.id = m.wa_number_id
    where m.contact_id = c.id and c.assigned_to is not null and n.cs_pemilik = c.assigned_to
    order by m.dikirim_pada, m.id
    limit 1
  ),
  (
    select m.wa_number_id
    from public.messages m
    where m.contact_id = c.id and m.wa_number_id is not null
    order by m.dikirim_pada, m.id
    limit 1
  ),
  c.wa_number_id_terakhir
)
where c.wa_number_id is null;

-- ---------------------------------------------------------------------------
-- 2. Identitas kontak baru
-- ---------------------------------------------------------------------------
-- NULLS NOT DISTINCT: kontak tanpa nomor sales (nomornya sudah dihapus)
-- tetap paling banyak satu per nomor HP.

create unique index if not exists contacts_workspace_phone_number_key
  on public.contacts (workspace_id, nomor_hp, wa_number_id) nulls not distinct;

-- Unique lama (workspace_id, nomor_hp), dicari menurut kolomnya, bukan nama.
do $$
declare
  v_name text;
begin
  for v_name in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.contacts'::regclass
      and con.contype = 'u'
      and (
        select array_agg(att.attname::text order by att.attname)
        from unnest(con.conkey) as k(attnum)
        join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
      ) = array['nomor_hp', 'workspace_id']
  loop
    execute format('alter table public.contacts drop constraint %I', v_name);
    raise notice 'Unique lama % dihapus', v_name;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Ingest per thread
-- ---------------------------------------------------------------------------

create or replace function public.ingest_message(
  p_phone_number_id text,
  p_wa_message_id text,
  p_arah public.arah_pesan,
  p_customer_phone text,
  p_customer_name text,
  p_tipe text,
  p_isi text,
  p_media_id text,
  p_media_mime text,
  p_nama_file text,
  p_referral jsonb,
  p_dikirim_pada timestamptz,
  p_dari_history boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number public.wa_numbers;
  v_contact public.contacts;
  v_stage_baru uuid;
  v_stage_tipe public.tipe_stage;
  v_cuplikan text;
  v_message_id uuid;
begin
  select * into v_number from public.wa_numbers where phone_number_id = p_phone_number_id;
  if not found then
    return 'unknown_number';
  end if;

  if not p_dari_history then
    update public.wa_numbers
    set terakhir_terima_pesan = now(), status = 'aktif'
    where id = v_number.id;
  end if;

  select id into v_stage_baru
  from public.stages
  where workspace_id = v_number.workspace_id and tipe = 'normal'
  order by urutan
  limit 1;

  -- Thread = (nomor HP pelanggan, nomor sales). Thread baru milik CS nomor itu.
  insert into public.contacts (workspace_id, nomor_hp, wa_number_id, nama, assigned_to, stage_id, wa_number_id_terakhir)
  values (
    v_number.workspace_id,
    p_customer_phone,
    v_number.id,
    nullif(trim(p_customer_name), ''),
    v_number.cs_pemilik,
    v_stage_baru,
    v_number.id
  )
  on conflict (workspace_id, nomor_hp, wa_number_id) do update
    set nama = coalesce(excluded.nama, public.contacts.nama)
  returning * into v_contact;

  insert into public.messages (
    workspace_id, contact_id, wa_number_id, wa_message_id, arah, tipe, isi,
    media_id, media_mime, nama_file, dari_history, dikirim_pada
  )
  values (
    v_number.workspace_id, v_contact.id, v_number.id, p_wa_message_id, p_arah, p_tipe, p_isi,
    p_media_id, p_media_mime, p_nama_file, p_dari_history, p_dikirim_pada
  )
  on conflict (wa_message_id) do nothing
  returning id into v_message_id;

  if v_message_id is null then
    return 'duplicate';
  end if;

  -- Atribusi first-touch per thread: iklan pertama yang membawa pelanggan ke
  -- nomor ini, tidak pernah ditimpa.
  if p_arah = 'masuk' and p_referral is not null and v_contact.ad_id is null
     and nullif(p_referral ->> 'source_id', '') is not null then
    update public.contacts
    set sumber = 'ctwa',
        ad_id = p_referral ->> 'source_id',
        ctwa_clid = p_referral ->> 'ctwa_clid',
        referral_headline = p_referral ->> 'headline',
        referral_source_url = p_referral ->> 'source_url',
        referral_pada = p_dikirim_pada
    where id = v_contact.id;
  end if;

  v_cuplikan := left(coalesce(
    nullif(trim(p_isi), ''),
    case p_tipe
      when 'image' then 'Gambar'
      when 'video' then 'Video'
      when 'audio' then 'Voice note'
      when 'document' then coalesce('Dokumen: ' || p_nama_file, 'Dokumen')
      when 'sticker' then 'Stiker'
      when 'location' then 'Lokasi'
      when 'contacts' then 'Kontak'
      else 'Pesan'
    end
  ), 140);

  -- Kolom "pesan terakhir" hanya diperbarui oleh pesan yang lebih baru, supaya
  -- riwayat yang datang tidak berurutan tidak menimpa keadaan terkini.
  update public.contacts
  set pesan_terakhir_pada = p_dikirim_pada,
      pesan_terakhir_cuplikan = v_cuplikan,
      arah_pesan_terakhir = p_arah,
      wa_number_id_terakhir = v_number.id
  where id = v_contact.id
    and (pesan_terakhir_pada is null or pesan_terakhir_pada <= p_dikirim_pada);

  if p_arah = 'masuk' then
    -- Menunggu balasan sejak pesan masuk paling awal yang belum dibalas.
    -- Riwayat lama (> 7 hari) diabaikan supaya inbox tidak langsung merah.
    if not (p_dari_history and p_dikirim_pada < now() - interval '7 days') then
      update public.contacts
      set menunggu_balasan_sejak = p_dikirim_pada
      where id = v_contact.id
        and (menunggu_balasan_sejak is null or menunggu_balasan_sejak > p_dikirim_pada)
        and not exists (
          select 1 from public.messages m
          where m.contact_id = v_contact.id and m.arah = 'keluar' and m.dikirim_pada >= p_dikirim_pada
        );
    end if;

    -- Thread yang sudah Closing/Lost lalu chat lagi (ke nomor yang sama)
    -- dibuka ulang ke stage awal. Thread nomor lain tidak tersentuh.
    if not p_dari_history and v_contact.stage_id is not null then
      select tipe into v_stage_tipe from public.stages where id = v_contact.stage_id;
      if v_stage_tipe in ('closing', 'lost') then
        update public.contacts set stage_id = v_stage_baru where id = v_contact.id;
      end if;
    end if;
  else
    update public.contacts
    set menunggu_balasan_sejak = null
    where id = v_contact.id and menunggu_balasan_sejak <= p_dikirim_pada;
  end if;

  return 'inserted';
end;
$$;

revoke execute on function public.ingest_message(text, text, public.arah_pesan, text, text, text, text, text, text, text, jsonb, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.ingest_message(text, text, public.arah_pesan, text, text, text, text, text, text, text, jsonb, timestamptz, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- 4a. Thread lain dengan nomor HP yang sama ("Juga chat dengan: ...")
-- ---------------------------------------------------------------------------
-- Hanya Owner/Supervisor/Super Admin: CS tidak boleh tahu thread CS lain,
-- bahkan lewat fungsi ini (RLS saja akan menampilkan thread CS itu sendiri
-- di nomor lain, jadi peran dicek eksplisit).

create function public.contact_other_threads(ws uuid, p_contact uuid)
returns table (
  contact_id uuid,
  wa_number_id uuid,
  assigned_to uuid,
  stage_id uuid,
  pesan_terakhir_pada timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select o.id, o.wa_number_id, o.assigned_to, o.stage_id, o.pesan_terakhir_pada
  from public.contacts c
  join public.contacts o
    on o.workspace_id = c.workspace_id and o.nomor_hp = c.nomor_hp and o.id <> c.id
  where c.workspace_id = ws
    and c.id = p_contact
    and coalesce(public.is_super_admin() or public.role_in(ws) in ('owner', 'supervisor'), false)
  order by o.pesan_terakhir_pada desc nulls last, o.id;
$$;

-- ---------------------------------------------------------------------------
-- 4b. Dashboard: pelanggan unik (nomor HP berbeda) di kohort "Chat masuk"
-- ---------------------------------------------------------------------------
-- Kohort dan filter sama dengan dashboard_ads_v3 (kontak dibuat di rentang,
-- tanggal Asia/Jakarta, nomor terakhir, CS). Satu pelanggan yang chat ke dua
-- nomor = 2 chat masuk, 1 pelanggan unik.

create function public.dashboard_unique_customers(
  ws uuid,
  dari date,
  sampai date,
  p_wa_number uuid default null,
  p_cs uuid default null
)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select count(distinct c.nomor_hp)
  from public.contacts c
  where c.workspace_id = ws
    and (c.dibuat_pada at time zone 'Asia/Jakarta')::date between dari and sampai
    and (p_wa_number is null or c.wa_number_id_terakhir = p_wa_number)
    and (p_cs is null or c.assigned_to = p_cs);
$$;

revoke execute on function public.contact_other_threads(uuid, uuid), public.dashboard_unique_customers(uuid, date, date, uuid, uuid)
  from public, anon;
grant execute on function public.contact_other_threads(uuid, uuid), public.dashboard_unique_customers(uuid, date, date, uuid, uuid)
  to authenticated;
