-- Index untuk kolom yang merujuk wa_numbers. Tanpa index ini, menghapus satu
-- nomor WA (on delete set null) memindai seluruh messages (~5 detik, sampai
-- kena statement timeout di teardown E2E), dan filter nomor di Pipeline /
-- Inbox (wa_number_id_terakhir) memindai semua kontak workspace.
--
-- contacts (workspace_id, nomor_hp) TIDAK ditambah: index unik
-- contacts_workspace_phone_number_key (workspace_id, nomor_hp, wa_number_id)
-- sudah diawali dua kolom itu dan dipakai untuk pencarian per nomor HP.
--
-- Aditif. Tanpa CONCURRENTLY (migrasi berjalan di dalam transaksi), jadi
-- penulisan ke tabel tertahan selama index dibangun (beberapa detik untuk
-- messages; webhook tetap menyimpan payload mentah dulu dan memproses ulang
-- yang tertunda). lock_timeout: gagal cepat bila tabel sedang terkunci lama,
-- aman diulang (if not exists).

set lock_timeout = '5s';

create index if not exists messages_wa_number_idx on public.messages (wa_number_id);
create index if not exists contacts_wa_number_idx on public.contacts (wa_number_id);
create index if not exists contacts_wa_number_terakhir_idx on public.contacts (wa_number_id_terakhir);

reset lock_timeout;
