-- Tambah dan hapus stage normal dari Pengaturan (Owner).
--
-- Aturan yang dijaga di database (bukan hanya di UI):
-- - tepat satu Closing dan satu Lost tetap ada (indeks unik lama + trigger
--   di bawah), dan keduanya tidak bisa dihapus selama workspace masih ada;
-- - minimal satu stage normal (stage pertama = stage masuk chat baru);
-- - maksimal 10 stage normal, nama unik per workspace (tanpa beda huruf besar);
-- - stage yang masih berisi kontak tidak bisa dihapus langsung: kontaknya
--   dipindah dulu lewat delete_stage dalam satu transaksi.
--
-- add_stage dan delete_stage berjalan sebagai pemanggil (security invoker),
-- jadi RLS "owner mengelola stage" dan "mengubah kontak sesuai peran" tetap
-- yang memutuskan. Pemindahan kontak memicu trigger record_stage_change, jadi
-- stage_history mencatat perpindahan (dari_stage menjadi null setelah stage
-- asal dihapus, sesuai FK on delete set null).
--
-- Aditif: tidak mengubah fungsi/kolom yang dipakai kode yang sedang berjalan.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Pengaman hapus stage (berlaku juga untuk DELETE langsung lewat PostgREST).
-- Hapus berantai karena workspace dihapus tetap boleh: saat itu baris
-- workspace sudah tidak ada.
-- ---------------------------------------------------------------------------

create function public.guard_stage_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    return old;
  end if;

  if old.tipe <> 'normal' then
    raise exception 'stage_akhir: Stage Closing dan Lost tidak bisa dihapus' using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.stages s
    where s.workspace_id = old.workspace_id and s.tipe = 'normal' and s.id <> old.id
  ) then
    raise exception 'stage_terakhir: Minimal harus ada satu stage normal' using errcode = '23514';
  end if;

  if exists (select 1 from public.contacts c where c.stage_id = old.id) then
    raise exception 'stage_berisi: Pindahkan kontak di stage ini sebelum menghapusnya' using errcode = '23503';
  end if;

  return old;
end;
$$;

revoke execute on function public.guard_stage_delete() from public, anon, authenticated;

create trigger stages_guard_delete
  before delete on public.stages
  for each row execute function public.guard_stage_delete();

-- ---------------------------------------------------------------------------
-- add_stage: stage normal baru setelah stage normal terakhir (sebelum Closing).
-- ---------------------------------------------------------------------------

create function public.add_stage(ws uuid, p_nama text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_nama text := btrim(coalesce(p_nama, ''));
  v_jumlah integer;
  v_urutan integer;
  v_id uuid;
begin
  if not (coalesce(public.role_in(ws) = 'owner', false) or coalesce(public.is_super_admin(), false)) then
    raise exception 'Hanya Owner yang bisa menambah stage' using errcode = '42501';
  end if;

  if length(v_nama) = 0 or length(v_nama) > 40 then
    raise exception 'nama_tidak_valid: Nama stage 1–40 karakter' using errcode = '22023';
  end if;

  -- Kunci stage workspace supaya dua penambahan bersamaan tidak bentrok urutan.
  perform 1 from public.stages where workspace_id = ws for update;

  if exists (select 1 from public.stages where workspace_id = ws and lower(btrim(nama)) = lower(v_nama)) then
    raise exception 'nama_dipakai: Nama stage sudah dipakai' using errcode = '23505';
  end if;

  select count(*), coalesce(max(urutan), 0) into v_jumlah, v_urutan
  from public.stages where workspace_id = ws and tipe = 'normal';

  if v_jumlah >= 10 then
    raise exception 'batas_stage: Maksimal 10 stage normal' using errcode = '22023';
  end if;

  -- Geser Closing/Lost (dan apa pun di belakang stage normal terakhir) satu
  -- langkah. Constraint urutan deferrable, jadi pergeseran boleh sementara
  -- bertabrakan sampai akhir transaksi.
  set constraints public.stages_workspace_id_urutan_key deferred;
  update public.stages set urutan = urutan + 1 where workspace_id = ws and urutan > v_urutan;

  insert into public.stages (workspace_id, nama, urutan, tipe)
  values (ws, v_nama, v_urutan + 1, 'normal')
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.add_stage(uuid, text) from public, anon;
grant execute on function public.add_stage(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- delete_stage: pindahkan kontak ke p_target (wajib jika stage berisi kontak),
-- hapus stage, lalu rapikan urutan. Mengembalikan jumlah kontak yang dipindah.
-- ---------------------------------------------------------------------------

create function public.delete_stage(ws uuid, p_stage uuid, p_target uuid default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_stage public.stages;
  v_target public.stages;
  v_dipindah integer := 0;
  v_urut uuid[];
  i integer;
begin
  if not (coalesce(public.role_in(ws) = 'owner', false) or coalesce(public.is_super_admin(), false)) then
    raise exception 'Hanya Owner yang bisa menghapus stage' using errcode = '42501';
  end if;

  -- Mengunci semua stage workspace: menyerialkan tambah/hapus/urut bersamaan,
  -- dan menahan insert kontak baru yang menunjuk stage ini (cek FK butuh kunci
  -- KEY SHARE) sampai transaksi ini selesai.
  perform 1 from public.stages where workspace_id = ws for update;

  select * into v_stage from public.stages where id = p_stage and workspace_id = ws;
  if v_stage.id is null then
    raise exception 'stage_tidak_ada: Stage tidak ditemukan' using errcode = 'P0002';
  end if;
  if v_stage.tipe <> 'normal' then
    raise exception 'stage_akhir: Stage Closing dan Lost tidak bisa dihapus' using errcode = '23514';
  end if;
  if not exists (select 1 from public.stages where workspace_id = ws and tipe = 'normal' and id <> p_stage) then
    raise exception 'stage_terakhir: Minimal harus ada satu stage normal' using errcode = '23514';
  end if;

  if p_target is not null then
    select * into v_target from public.stages where id = p_target and workspace_id = ws;
    if v_target.id is null or v_target.id = p_stage or v_target.tipe <> 'normal' then
      raise exception 'tujuan_tidak_valid: Stage tujuan harus stage normal lain di workspace ini' using errcode = '22023';
    end if;
  end if;

  if exists (select 1 from public.contacts where workspace_id = ws and stage_id = p_stage) then
    if p_target is null then
      raise exception 'tujuan_wajib: Pilih stage tujuan untuk kontak di stage ini' using errcode = '22023';
    end if;
    update public.contacts set stage_id = p_target where workspace_id = ws and stage_id = p_stage;
    get diagnostics v_dipindah = row_count;
  end if;

  delete from public.stages where id = p_stage and workspace_id = ws;
  if not found then
    raise exception 'Hanya Owner yang bisa menghapus stage' using errcode = '42501';
  end if;

  -- Rapikan urutan: stage normal 1..n, lalu Closing, lalu Lost.
  select array_agg(id order by case tipe when 'normal' then 0 when 'closing' then 1 else 2 end, urutan)
  into v_urut
  from public.stages where workspace_id = ws;

  set constraints public.stages_workspace_id_urutan_key deferred;
  for i in 1 .. coalesce(array_length(v_urut, 1), 0) loop
    update public.stages set urutan = i where id = v_urut[i] and urutan <> i;
  end loop;

  return v_dipindah;
end;
$$;

revoke execute on function public.delete_stage(uuid, uuid, uuid) from public, anon;
grant execute on function public.delete_stage(uuid, uuid, uuid) to authenticated;
