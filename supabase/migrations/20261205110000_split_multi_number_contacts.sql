-- Pemisahan sekali jalan: kontak lama yang pesannya tersebar di beberapa
-- nomor sales dipecah menjadi satu thread per nomor.
--
-- Butuh 20261205100000_thread_per_number (kolom contacts.wa_number_id dan
-- unique (workspace_id, nomor_hp, wa_number_id)).
--
-- Per kontak:
--   * kontak asli tetap untuk contacts.wa_number_id (diisi 20261205100000:
--     nomor milik CS yang di-assign, selain itu nomor pesan pertama);
--   * untuk tiap nomor lain di pesannya: thread nomor itu dipakai jika sudah
--     ada (pesan baru setelah 20261205100000), selain itu dibuat baru (nama
--     dan nomor HP sama, stage normal pertama, milik cs_pemilik nomor itu);
--   * pesan nomor itu dipindah, status baca (contact_reads) disalin, atribusi
--     iklan ikut pindah jika pesan pembawa referral-nya masuk ke nomor itu;
--   * ringkasan pesan terakhir dan status menunggu dihitung ulang di kedua sisi.
--   * kontak yang punya deal atau catatan TIDAK dipecah (dilaporkan).
--
-- Idempoten: menjalankan ulang tidak mengubah apa pun karena setelah dipecah
-- semua pesan kontak memakai nomor kontak itu. Fungsi tetap ada (hanya
-- service_role) untuk test dan untuk dijalankan ulang bila perlu:
--   select public.split_multi_number_contacts();          -- semua workspace
--   select public.split_multi_number_contacts('<ws id>');  -- satu workspace

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Hitung ulang ringkasan pesan terakhir + status menunggu satu kontak dari
-- pesannya (aturan sama dengan ingest_message).
-- ---------------------------------------------------------------------------

create function public.recompute_contact_last_message(p_contact uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last public.messages;
  v_last_out timestamptz;
  v_menunggu timestamptz;
begin
  select * into v_last
  from public.messages
  where contact_id = p_contact
  order by dikirim_pada desc, id desc
  limit 1;

  if not found then
    update public.contacts
    set pesan_terakhir_pada = null,
        pesan_terakhir_cuplikan = null,
        arah_pesan_terakhir = null,
        menunggu_balasan_sejak = null
    where id = p_contact;
    return;
  end if;

  select max(dikirim_pada) into v_last_out
  from public.messages
  where contact_id = p_contact and arah = 'keluar';

  -- Pesan masuk paling awal setelah balasan terakhir; riwayat > 7 hari diabaikan.
  select min(dikirim_pada) into v_menunggu
  from public.messages
  where contact_id = p_contact
    and arah = 'masuk'
    and (v_last_out is null or dikirim_pada > v_last_out)
    and not (dari_history and dikirim_pada < now() - interval '7 days');

  update public.contacts
  set pesan_terakhir_pada = v_last.dikirim_pada,
      pesan_terakhir_cuplikan = case
        when v_last.dihapus_pada is not null then 'Pesan dihapus'
        else left(coalesce(
          nullif(trim(v_last.isi), ''),
          case v_last.tipe
            when 'image' then 'Gambar'
            when 'video' then 'Video'
            when 'audio' then 'Voice note'
            when 'document' then coalesce('Dokumen: ' || v_last.nama_file, 'Dokumen')
            when 'sticker' then 'Stiker'
            when 'location' then 'Lokasi'
            when 'contacts' then 'Kontak'
            else 'Pesan'
          end
        ), 140)
      end,
      arah_pesan_terakhir = v_last.arah,
      wa_number_id_terakhir = coalesce(v_last.wa_number_id, wa_number_id_terakhir),
      menunggu_balasan_sejak = v_menunggu
  where id = p_contact;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pemisahan
-- ---------------------------------------------------------------------------

create function public.split_multi_number_contacts(p_workspace uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contact public.contacts;
  v_number public.wa_numbers;
  v_target public.contacts;
  v_stage_baru uuid;
  v_ref_number uuid;
  v_moved integer;
  v_split integer := 0;
  v_created integer := 0;
  v_reused integer := 0;
  v_messages integer := 0;
  v_skipped jsonb := '[]'::jsonb;
begin
  -- Kontak tanpa nomor sales tetapi punya pesan bernomor (mis. dibuat kode
  -- lama setelah 20261205100000 diisi): isi dengan aturan yang sama.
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
    )
  )
  where c.wa_number_id is null
    and (p_workspace is null or c.workspace_id = p_workspace)
    and exists (select 1 from public.messages m where m.contact_id = c.id and m.wa_number_id is not null)
    -- Jangan bentrok dengan thread yang sudah ada untuk nomor itu; kontak
    -- seperti ini tetap tanpa nomor dan pesannya dipindah di bawah.
    and not exists (
      select 1 from public.contacts o
      where o.workspace_id = c.workspace_id and o.nomor_hp = c.nomor_hp and o.id <> c.id
        and o.wa_number_id = (
          select m.wa_number_id from public.messages m
          where m.contact_id = c.id and m.wa_number_id is not null
          order by m.dikirim_pada, m.id limit 1
        )
    );

  for v_contact in
    select c.*
    from public.contacts c
    where (p_workspace is null or c.workspace_id = p_workspace)
      and exists (
        select 1 from public.messages m
        where m.contact_id = c.id and m.wa_number_id is not null
          and m.wa_number_id is distinct from c.wa_number_id
      )
    order by c.workspace_id, c.dibuat_pada, c.id
    for update
  loop
    if exists (select 1 from public.deals d where d.contact_id = v_contact.id)
       or exists (select 1 from public.contact_notes n where n.contact_id = v_contact.id) then
      v_skipped := v_skipped || jsonb_build_object('contact_id', v_contact.id, 'workspace_id', v_contact.workspace_id);
      raise notice 'Dilewati (punya deal/catatan): kontak % di workspace %', v_contact.id, v_contact.workspace_id;
      continue;
    end if;

    select id into v_stage_baru
    from public.stages
    where workspace_id = v_contact.workspace_id and tipe = 'normal'
    order by urutan
    limit 1;

    -- Nomor pesan pembawa referral (atribusi first-touch kontak ini).
    v_ref_number := null;
    if v_contact.ad_id is not null and v_contact.referral_pada is not null then
      select m.wa_number_id into v_ref_number
      from public.messages m
      where m.contact_id = v_contact.id and m.arah = 'masuk' and m.dikirim_pada = v_contact.referral_pada
      order by m.id
      limit 1;
    end if;

    for v_number in
      select n.*
      from public.wa_numbers n
      where n.id in (
        select distinct m.wa_number_id from public.messages m
        where m.contact_id = v_contact.id and m.wa_number_id is not null
          and m.wa_number_id is distinct from v_contact.wa_number_id
      )
      order by n.tersambung_pada, n.id
    loop
      select * into v_target
      from public.contacts
      where workspace_id = v_contact.workspace_id and nomor_hp = v_contact.nomor_hp and wa_number_id = v_number.id
      for update;

      if found then
        v_reused := v_reused + 1;
        update public.contacts set nama = coalesce(nama, v_contact.nama) where id = v_target.id;
      else
        insert into public.contacts (
          workspace_id, nomor_hp, wa_number_id, nama, assigned_to, stage_id, wa_number_id_terakhir, dibuat_pada
        )
        values (
          v_contact.workspace_id,
          v_contact.nomor_hp,
          v_number.id,
          v_contact.nama,
          v_number.cs_pemilik,
          v_stage_baru,
          v_number.id,
          -- Thread dimulai saat pesan pertama ke nomor ini (kohort dashboard).
          coalesce(
            (select min(m.dikirim_pada) from public.messages m
             where m.contact_id = v_contact.id and m.wa_number_id = v_number.id),
            now()
          )
        )
        returning * into v_target;
        v_created := v_created + 1;
      end if;

      update public.messages
      set contact_id = v_target.id
      where contact_id = v_contact.id and wa_number_id = v_number.id;
      get diagnostics v_moved = row_count;
      v_messages := v_messages + v_moved;

      -- Yang sudah membaca kontak lama tidak tiba-tiba melihat thread ini "baru".
      insert into public.contact_reads (user_id, contact_id, workspace_id, dibaca_pada)
      select r.user_id, v_target.id, r.workspace_id, r.dibaca_pada
      from public.contact_reads r
      where r.contact_id = v_contact.id
      on conflict (user_id, contact_id) do update
        set dibaca_pada = greatest(public.contact_reads.dibaca_pada, excluded.dibaca_pada);

      -- Atribusi ikut thread tempat pesan referral masuk.
      if v_ref_number = v_number.id then
        update public.contacts
        set sumber = 'ctwa',
            ad_id = v_contact.ad_id,
            ctwa_clid = v_contact.ctwa_clid,
            referral_headline = v_contact.referral_headline,
            referral_source_url = v_contact.referral_source_url,
            referral_pada = v_contact.referral_pada
        where id = v_target.id and (ad_id is null or referral_pada > v_contact.referral_pada);
        update public.contacts
        set sumber = 'organik', ad_id = null, ctwa_clid = null, referral_headline = null,
            referral_source_url = null, referral_pada = null
        where id = v_contact.id;
      end if;

      perform public.recompute_contact_last_message(v_target.id);
    end loop;

    perform public.recompute_contact_last_message(v_contact.id);
    v_split := v_split + 1;
  end loop;

  return jsonb_build_object(
    'kontak_dipecah', v_split,
    'thread_baru', v_created,
    'thread_dipakai_ulang', v_reused,
    'pesan_dipindah', v_messages,
    'dilewati', v_skipped
  );
end;
$$;

revoke execute on function public.recompute_contact_last_message(uuid), public.split_multi_number_contacts(uuid)
  from public, anon, authenticated;
grant execute on function public.recompute_contact_last_message(uuid), public.split_multi_number_contacts(uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- Jalankan sekali untuk semua workspace dan laporkan hasilnya.
-- ---------------------------------------------------------------------------

do $$
declare
  v_result jsonb;
begin
  v_result := public.split_multi_number_contacts(null);
  raise notice 'split_multi_number_contacts: kontak dipecah %, thread baru %, thread dipakai ulang %, pesan dipindah %, dilewati %',
    v_result ->> 'kontak_dipecah', v_result ->> 'thread_baru', v_result ->> 'thread_dipakai_ulang',
    v_result ->> 'pesan_dipindah', jsonb_array_length(v_result -> 'dilewati');
  if jsonb_array_length(v_result -> 'dilewati') > 0 then
    raise notice 'Kontak dilewati (punya deal/catatan): %', v_result -> 'dilewati';
  end if;
end;
$$;
