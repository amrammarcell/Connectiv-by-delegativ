# Connectiv

CRM WhatsApp dengan atribusi iklan Meta sampai closing, untuk klien Delegativ.

- Apa yang dibangun: `docs/PRD.md`
- Bagaimana dibangun: `docs/ARCHITECTURE.md`
- Task per sprint: `docs/TASKS.md` (centang task yang selesai)
- Pekerjaan berikutnya (9 jalur kerja): `docs/ROADMAP.md`

@AGENTS.md

## Stack

Next.js 16 (App Router, `cacheComponents` aktif) · TypeScript · Tailwind v4 + shadcn/ui (Base UI) · Supabase (Postgres + RLS, Auth, Realtime, Storage) · Vitest · Vercel.

Next.js 16 berbeda dari versi lama: `middleware.ts` sekarang `proxy.ts`, data runtime (`cookies()`, `headers()`, query DB) harus berada di dalam `<Suspense>` atau di-cache dengan `use cache`. Baca `node_modules/next/dist/docs/` sebelum memakai API yang belum pernah dipakai di repo ini.

## Perintah

```bash
npm run dev         # http://localhost:3000
npm run lint
npm run typecheck
npm test            # Vitest (unit + RLS/integrasi)
npm run test:e2e    # Playwright di database test, dev server port 3006 (docs/SETUP.md §9)
npm run dev:test -- --port 3006   # dev server terhadap database test (.env.test.local)
npm run db:types    # tipe dari skema Supabase → lib/supabase/database.types.ts (read-only)
npm run build
npm run db:push:test            # terapkan migrasi ke database test (connectiv-test)
npx supabase db push --remote   # terapkan migrasi ke PRODUKSI (connectiv-dev), setelah lolos di database test dan disetujui
npm run seed:test   # workspace /w/demo + akun QA di database test (.qa-credentials.test.json)
npm run seed:dev    # sama, tetapi di project .env.local (.qa-credentials.json)
npm run admin:promote -- email   # jadikan akun Super Admin
npm run webhook:tokens   # buat token webhook WhatsApp di .env.local (tidak dicetak)
npm run webhook:latest   # lihat webhook terakhir (-- 3 --raw untuk payload lengkap)
npm run webhook:reprocess   # proses ulang webhook tertunda (mis. setelah nomor didaftarkan)
npm run webhook:backfill-edits   # edit/revoke dari webhook lama (dry run; -- --apply untuk menerapkan)
```

Webhook WhatsApp: `app/api/webhooks/whatsapp/[token]/route.ts`. Lewat Dualhook, signature Meta tidak bisa diverifikasi (secret milik Dualhook), jadi token rahasia di URL wajib. Payload mentah selalu disimpan ke `webhook_events` sebelum membalas 200, lalu diproses dengan `after()`: `lib/whatsapp/adapter.ts` (format Meta → `NormalizedMessage`) → `lib/whatsapp/processor.ts` → fungsi SQL `ingest_messages` (per 200 pesan satu panggilan dan satu transaksi; tiap pesan lewat `ingest_message`: kontak, pesan, status menunggu, atribusi; lalu edit/revoke). `account_update` (mis. `PARTNER_REMOVED`) menandai `wa_numbers.status = terputus`. Nomor yang belum terdaftar di `wa_numbers` membuat event tertunda. Media (gambar, voice note, video, dokumen, stiker) diunduh setelahnya ke bucket privat `media` (`lib/whatsapp/media.ts`: Dualhook Runtime API atau Graph API) dan diulang cron harian; Inbox membukanya lewat `/api/media/[id]` (signed URL 1 jam). Route webhook, cron, dan `/admin` memakai `maxDuration = 300` (batas Vercel Hobby). Pemantauan webhook (fungsi SQL `webhook_event_stats`) dan peringatan nomor (`lib/wa-health.ts`) ada di `/admin`. Cron harian juga menghapus `webhook_events` terproses dan `sync_runs` > 90 hari (`lib/retention.ts`), mencatat detaknya di `sync_runs` (jenis `cron_harian`), dan membuka/menutup alert (`lib/alerts.ts`, tabel `ops_alerts`, banner di `/admin`, email Resend opsional). Akses Super Admin ke workspace klien tercatat di `admin_access_log` (`lib/activity.ts`); metrik pilot PRD §2.8 di `/admin/metrik` (fungsi SQL `pilot_metrics`, `lib/pilot-metrics.ts`). Lihat `docs/BSP.md` dan `docs/SETUP.md` §6.

Data iklan: `lib/meta-ads/sync.ts` (Marketing API, 3 hari terakhir, upsert `ads` + `ad_insights_daily`), dipanggil oleh `/api/cron/daily` (Vercel Cron, `CRON_SECRET`) dan tombol Sync di `/admin`. Dashboard memakai fungsi SQL `dashboard_*` (security invoker, tanggal Asia/Jakarta, kohort kontak per tanggal dibuat); perhitungan turunan di `lib/dashboard.ts`.

Tipe skema: ketiga client Supabase memakai `Database` dari `lib/supabase/database.ts` (hasil `npm run db:types` + argumen RPC boleh null). Jangan menulis `.returns<>()` atau cast hasil query manual; kolom text dengan check constraint dipersempit dengan `.overrideTypes<Pick<Tipe, "kolom">[]>()`. Lookup stage/anggota/nomor WA/keanggotaan/daftar workspace ada di `lib/workspace-data.ts`.

Realtime di klien wajib lewat `lib/supabase/realtime.ts` (`subscribeWithAuth`) supaya JWT user terpasang dan RLS berlaku.

`npm test` juga menjalankan test RLS (`tests/rls/`) terhadap project Supabase khusus test (`connectiv-test`) dari `.env.test.local`; test itu dilewati jika kunci tidak ada (CI) dan **menolak berjalan terhadap produksi** (`tests/helpers/production-db.ts`). Project `connectiv-dev` di `.env.local` adalah database produksi. Worktree baru perlu menyalin `.env.test.local` dan `.qa-credentials.test.json` dari folder utama. Setiap tabel baru dengan `workspace_id` wajib ditambah ke test isolasi. Test integrasi (memakai database test) berjalan berurutan di project Vitest `integration`; file integrasi baru wajib ditambahkan ke `INTEGRATION_TESTS` di `vitest.config.mts`.

## Auth dan akses

- `proxy.ts` menyegarkan sesi dan mengarahkan ke `/login`. Hak akses per workspace dicek di `lib/auth.ts` (`requireUser`, `requireWorkspace`, `requireSuperAdmin`), lalu dijaga lagi oleh RLS.
- Komponen yang membaca sesi atau data user harus berada di dalam `<Suspense>`. `lib/supabase/server.ts` memanggil `connection()` supaya selalu dirender saat request.
- Server Action wajib memanggil `requireWorkspace`/`requireSuperAdmin` sendiri dan memakai `refresh()` dari `next/cache` setelah mengubah data.
- Pembuatan akun (`lib/accounts.ts`) memakai Admin API; pemanggil harus sudah memeriksa hak akses. Keanggotaan tetap ditulis lewat client sesi supaya RLS ikut memeriksa.

Di laptop pengembang (Windows), Node ada di `C:\Program Files\nodejs`. Jika `node` tidak ditemukan di Bash, tambahkan ke PATH.

## Struktur

- `app/(app)/w/[slug]/...` halaman per workspace (inbox, pipeline, kontak, dashboard, pengaturan)
- `app/api/...` route handler (webhook, cron, health)
- `components/ui` komponen shadcn (jangan diedit manual kecuali perlu), `components/` komponen aplikasi
- `lib/supabase/{client,server,admin}.ts` tiga jenis client Supabase
- `lib/env.ts` (publik) dan `lib/env.server.ts` (rahasia) validasi env dengan Zod
- `supabase/migrations` skema, RLS, fungsi SQL
- `tests/` Vitest

## Aturan

- **Bahasa UI Indonesia.** Format angka/Rupiah `id-ID`, zona waktu `Asia/Jakarta`. Kode, nama variabel, dan pesan commit dalam bahasa Inggris; komentar boleh Indonesia.
- **Isolasi workspace di database.** Setiap tabel dengan `workspace_id` wajib RLS. Query dari UI selalu lewat `lib/supabase/server.ts` atau `client.ts` (sesi user).
- **`lib/supabase/admin.ts` melewati RLS.** Hanya untuk webhook, cron, halaman Super Admin, dan cache data workspace yang jarang berubah (`lib/workspace-cache.ts`: stage, anggota, label nomor WA; dipanggil hanya setelah `requireWorkspace`, invalidasi dengan `updateTag(workspaceTags.*)` di Server Action yang mengubahnya).
- **Rahasia hanya di env var** (`.env.local`, Vercel). Jangan menulis kunci di kode, test, log, atau chat. Variabel baru: tambahkan ke schema Zod dan `.env.example`.
- **Test wajib** untuk webhook handler (adapter + processor, pakai fixture payload Meta) dan RLS (isolasi antar workspace dan peran).
- **Satu fitur per sesi**: rencana → kode → `lint`, `typecheck`, `test` → commit.
- Tampilan mengikuti Konsep 2 (minimalis, gaya iOS): hitam `#0A0A0A`, putih, latar `#F2F2F7`, oranye `#FF6B00` hanya untuk yang butuh perhatian, merah redup hanya untuk aksi destruktif; sales dibedakan lewat nama/monogram, bukan warna. Token warna ada di `app/globals.css`.
