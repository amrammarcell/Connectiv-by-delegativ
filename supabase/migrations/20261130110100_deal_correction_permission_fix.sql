-- Perbaikan keamanan untuk 20261130110000: role_in() bernilai NULL bagi
-- non-anggota, sehingga "if not (... or NULL)" bernilai NULL dan tidak
-- menolak. Akibatnya user yang bukan anggota workspace bisa mengoreksi atau
-- membatalkan deal workspace lain. Sekarang NULL dianggap tidak berhak.
-- Hanya isi fungsi yang berubah (signature dan grant sama).

create or replace function public.correct_deal(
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
  if not coalesce((
    public.is_super_admin()
    or v_peran in ('owner', 'supervisor')
    or (
      v_peran = 'cs'
      and v.oleh_user = v_uid
      and now() - v.pada <= interval '24 hours'
      and exists (select 1 from public.contacts c where c.id = v.contact_id and c.assigned_to = v_uid)
    )
  ), false) then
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

create or replace function public.cancel_deal(p_deal uuid, p_alasan text)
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
  if not coalesce(public.is_super_admin() or public.role_in(v.workspace_id) in ('owner', 'supervisor'), false) then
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
