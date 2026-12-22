# Arsitektur — Connectiv (Pilot + MVP)

Dokumen ini menjabarkan PRD v0.2 (`docs/PRD.md`) menjadi desain teknis. Jika ada yang bertentangan, PRD yang menentukan *apa*, dokumen ini menentukan *bagaimana*.

---

## 1. Gambaran besar

```mermaid
flowchart LR
  subgraph Meta
    CTWA[Iklan CTWA] --> WA[WhatsApp Business App<br/>HP CS]
    WA <-- Coexistence --> CAPI[Cloud API]
    MAPI[Marketing API]
  end

  CAPI -- webhook --> BSP[BSP]
  BSP -- webhook --> WH

  subgraph Vercel["Next.js di Vercel"]
    WH["/api/webhooks/whatsapp"]
    PROC[Processor<br/>adapter → normalisasi → simpan]
    CRON1["/api/cron/process-webhooks<br/>tiap 5 menit"]
    CRON2["/api/cron/meta-ads-sync<br/>harian 02:00 WIB"]
    UI[App: Inbox · Pipeline · Kontak · Dashboard · Admin]
  end

  subgraph Supabase
    DB[(Postgres + RLS)]
    RT[Realtime]
    ST[(Storage privat<br/>media)]
    AUTH[Auth]
  end

  WH -- simpan mentah --> DB
  WH -- after() --> PROC
  CRON1 -- retry yang gagal --> PROC
  PROC --> DB
  PROC -- unduh media --> ST
  CRON2 -- tarik insights --> MAPI
  CRON2 --> DB
  DB --> RT --> UI
  UI <--> AUTH
  UI -- query via RLS --> DB
```

Prinsip utama:
1. **Webhook tidak boleh lambat atau hilang.** Payload mentah disimpan dulu, baru diproses. Yang gagal diulang oleh cron.
2. **Isolasi workspace ada di database**, bukan di kode aplikasi. Semua akses dari UI lewat RLS dengan sesi user. Secret key Supabase (`sb_secret_…`, melewati RLS) hanya dipakai di webhook dan cron.
3. **BSP bisa diganti.** Semua format luar diubah ke satu tipe internal (`NormalizedEvent`) oleh adapter.
4. **Inbox harus cepat.** Data yang sering ditampilkan (pesan terakhir, status menunggu) didenormalisasi ke tabel `contacts`.

---

## 2. Stack

| Lapisan | Pilihan | Catatan |
|---|---|---|
| Framework | Next.js 16 (App Router, TypeScript, Server Components, Server Actions, `cacheComponents`) | `after()` untuk proses setelah respon, `proxy.ts` untuk refresh sesi |
| UI | Tailwind CSS + shadcn/ui, ikon lucide-react, chart Recharts | Bahasa UI Indonesia, format `id-ID`, zona waktu `Asia/Jakarta` |
| Data fetching klien | Supabase JS (`@supabase/ssr`) + TanStack Query untuk cache inbox | Realtime lewat `supabase.channel()` |
| Database | Supabase Postgres + RLS | Migrasi SQL via Supabase CLI (`supabase/migrations`) |
| Auth | Supabase Auth (email + password, opsi magic link) | Undangan user oleh Owner/Super Admin |
| Storage | Supabase Storage, bucket privat `media` | Akses via signed URL (berlaku 1 jam) |
| Hosting + cron | Vercel (Hobby untuk pilot, Pro saat berbayar) | Cron Vercel memanggil route dengan `CRON_SECRET` |
| Test | Vitest (unit + integrasi), Playwright (opsional, alur utama) | RLS diuji dengan dua user di dua workspace |
| Validasi | Zod | Payload webhook, input form, env |

---

## 3. Struktur folder

```
connectiv/
├─ app/
│  ├─ (auth)/login/                     # halaman login
│  ├─ (app)/w/[slug]/                   # semua halaman per workspace
│  │  ├─ inbox/                         # daftar chat + panel percakapan
│  │  │  └─ [contactId]/
│  │  ├─ pipeline/                      # kanban
│  │  ├─ kontak/                        # tabel kontak + detail
│  │  ├─ dashboard/                     # performa iklan, funnel, lost, respon
│  │  └─ pengaturan/                    # user, stage, nomor WA, batas waktu
│  ├─ admin/                            # Super Admin: workspace, nomor, sync, log
│  └─ api/
│     ├─ webhooks/whatsapp/route.ts     # GET verifikasi, POST terima event
│     └─ cron/
│        ├─ process-webhooks/route.ts
│        └─ meta-ads-sync/route.ts
├─ components/                          # komponen UI (shadcn di components/ui)
├─ lib/
│  ├─ supabase/                         # client server, browser, service-role
│  ├─ whatsapp/
│  │  ├─ types.ts                       # NormalizedEvent
│  │  ├─ signature.ts                   # verifikasi X-Hub-Signature-256
│  │  ├─ adapters/meta.ts               # format asli Meta
│  │  ├─ adapters/<bsp>.ts              # jika BSP mengubah format
│  │  ├─ processor.ts                   # simpan pesan, kontak, atribusi
│  │  └─ media.ts                       # unduh media ke Storage
│  ├─ meta-ads/sync.ts
│  ├─ auth/roles.ts                     # helper peran di server
│  └─ format.ts                         # rupiah, waktu relatif, nomor HP
├─ supabase/
│  ├─ migrations/                       # skema + RLS + fungsi
│  └─ seed.sql                          # data contoh untuk dev
├─ tests/
│  ├─ fixtures/webhooks/                # payload contoh dari dokumentasi Meta
│  ├─ whatsapp/                         # adapter + processor
│  └─ rls/                              # isolasi workspace & peran
├─ docs/                                # PRD, arsitektur, task
└─ CLAUDE.md
```

---

## 4. Model data

Mengikuti PRD bagian 4, dengan tambahan yang dibutuhkan untuk implementasi (ditandai ➕).

```mermaid
erDiagram
  workspaces ||--o{ memberships : punya
  profiles ||--o{ memberships : ikut
  workspaces ||--o{ wa_numbers : punya
  workspaces ||--o{ stages : punya
  workspaces ||--o{ contacts : punya
  contacts ||--o{ messages : punya
  wa_numbers ||--o{ messages : menerima
  contacts ||--o{ stage_history : tercatat
  contacts ||--o{ deals : menghasilkan
  contacts ||--o{ contact_notes : punya
  workspaces ||--o{ ad_accounts : punya
  ad_accounts ||--o{ ads : punya
  ads ||--o{ ad_insights_daily : harian
  ads ||--o{ contacts : "atribusi first-touch"
```

| Tabel | Kolom penting | Catatan |
|---|---|---|
| `workspaces` | id, nama, ➕slug (unik), batas_kuning_menit (15), batas_merah_menit (60), ➕zona_waktu | slug dipakai di URL `/w/[slug]` |
| ➕`profiles` | id (= `auth.users.id`), email, nama, ➕is_super_admin | pengganti tabel `users` karena auth dikelola Supabase |
| `memberships` | user_id, workspace_id, peran (`owner`/`supervisor`/`cs`) | PK gabungan |
| `wa_numbers` | id, workspace_id, phone_number_id (**unik global**), waba_id, label, nomor_tampil, ➕cs_pemilik (→ profiles), status, terakhir_terima_pesan, ➕tersambung_pada, ➕sync_kontak_pada, ➕sync_riwayat_pada | `phone_number_id` dari webhook menentukan workspace; `cs_pemilik` dipakai auto-assign |
| `contacts` | id, workspace_id, nomor_hp (E.164), ➕wa_number_id (→ wa_numbers), nama, assigned_to, stage_id, ad_id, ctwa_clid, ➕referral_headline, ➕referral_source_url, sumber (`ctwa`/`organik`), pesan_terakhir_pada, ➕pesan_terakhir_cuplikan, arah_pesan_terakhir, menunggu_balasan_sejak, ➕wa_number_id_terakhir, dibuat_pada | satu baris = satu **thread**, yaitu satu percakapan antara nomor HP pelanggan dan satu nomor sales: **unik (workspace_id, nomor_hp, wa_number_id) NULLS NOT DISTINCT** |
| `messages` | id, workspace_id, contact_id, wa_number_id, wa_message_id (**unik**), arah (`masuk`/`keluar`), tipe, isi, ➕media_path, ➕media_mime, ➕dari_history, dikirim_pada | `media_path` = path di Storage, bukan URL Meta |
| `stages` | id, workspace_id, nama, urutan, tipe (`normal`/`closing`/`lost`) | dibuat otomatis saat workspace dibuat |
| `stage_history` | id, contact_id, dari_stage, ke_stage, oleh_user, pada | ditulis oleh trigger saat `stage_id` berubah |
| `deals` | id, contact_id, ➕workspace_id, status, nilai, alasan_lost, catatan, ➕oleh_user, pada, ➕dibatalkan_pada, ➕dibatalkan_oleh, ➕alasan_batal, ➕dikoreksi_pada | `alasan_lost` = enum tetap. User tidak bisa update/delete langsung: koreksi lewat `correct_deal` (Owner/Supervisor/Super Admin kapan saja; CS pencatat dalam 24 jam selama kontak masih miliknya; status tetap), pembatalan lewat `cancel_deal` (Owner/Supervisor/Super Admin; deal terbaru → kontak kembali ke stage sebelumnya). Deal dibatalkan tidak dihitung di mana pun |
| ➕`deal_revisions` | id, deal_id, workspace_id, oleh_user, pada, nilai/alasan_lost/catatan lama & baru, alasan_koreksi | ditulis hanya oleh `correct_deal`; terbaca sesuai visibilitas deal |
| ➕`contact_notes` | id, contact_id, workspace_id, isi, oleh_user, pada | catatan internal (F5) |
| `ad_accounts` | id, workspace_id, meta_ad_account_id, status_sync, ➕terakhir_sync_pada, ➕error_terakhir | |
| `ads` | id, workspace_id, meta_ad_id (**unik per workspace**), nama_iklan, nama_adset, nama_campaign, ➕status | dibuat juga saat referral muncul sebelum sync |
| `ad_insights_daily` | ad_id, tanggal, spend, impressions, klik, percakapan_dimulai | **unik (ad_id, tanggal)**, upsert |
| `webhook_events` | id, sumber, payload_mentah (jsonb), ➕signature_valid, diproses (bool), ➕percobaan, error, diterima_pada, ➕diproses_pada | disimpan 90 hari |
| ➕`sync_runs` | id, jenis, workspace_id, mulai, selesai, status, error | log sinkronisasi untuk Super Admin |
| ➕`admin_access_log` | id, user_id, user_email, workspace_id, workspace_slug, path, aksi (lihat/aksi), pada | log akses Super Admin (PRD §6), ditulis `log_admin_access` (service role) dari `requireWorkspace` |
| ➕`page_visits` | id, workspace_id, user_id, halaman, pada | kunjungan dashboard untuk metrik pilot, dedupe 30 menit (`log_page_visit`) |
| ➕`ops_alerts` | id, jenis, judul, detail, jumlah, pertama_pada, terakhir_pada, selesai_pada, email_terkirim | alert cron/webhook/sync iklan, satu terbuka per jenis (`raise_ops_alert`, `resolve_ops_alert`) |

**Repeat order:** `contacts.jumlah_closing` / `total_closing` (trigger `deals_sync_contact_closing`) = closing yang tidak dibatalkan, untuk badge "Pelanggan lama". Baru vs ulang tidak disimpan: closing pertama yang tidak dibatalkan per kontak (urut `pada`, `id`) = baru, sesudahnya = ulang (`orderKinds` di `lib/deals.ts`, sama dengan SQL).

**Keputusan model yang perlu dikonfirmasi:** pipeline berbasis **kontak** (satu kontak = satu kartu; sejak migrasi `20261205100000` satu kontak = satu thread per nomor sales, jadi pelanggan yang chat ke dua nomor punya dua kartu). Kontak yang sudah Closing/Lost lalu chat lagi akan **dibuka ulang ke stage "Baru"**, sementara riwayatnya tetap di `deals` dan `stage_history`. Kalau klien pilot banyak repeat order, kita pertimbangkan pipeline berbasis deal sebelum Sprint 4.

---

## 5. Keamanan & multi-tenant

### 5.1 Fungsi bantu (SQL, `security definer`, `stable`)
- `is_member(ws uuid)` → user saat ini anggota workspace?
- `role_in(ws uuid)` → peran user di workspace.
- `is_super_admin()` → dari `profiles.is_super_admin`.

### 5.2 Kebijakan RLS
| Tabel | Owner | Supervisor | CS |
|---|---|---|---|
| `contacts`, `messages`, `deals`, `contact_notes`, `stage_history` | baca/ubah semua di workspace | baca semua, assign, ubah stage | **hanya kontak yang `assigned_to = auth.uid()`** |
| `stages`, `wa_numbers` (label), pengaturan workspace | kelola | baca | baca |
| `memberships` | kelola | baca | baca diri sendiri |
| `ads`, `ad_insights_daily`, dashboard | baca | baca | tidak (MVP) |
| `webhook_events`, `sync_runs`, `admin_access_log` | — | — | — (hanya Super Admin / service role) |

Super Admin mengakses workspace klien lewat halaman `/admin`, dan setiap akses tercatat di `admin_access_log` (path dari header `x-connectiv-path` yang diisi `proxy.ts`; Server Action dicatat sebagai `aksi`; ditulis dengan `after()` lewat `lib/activity.ts`). Log hanya bisa dibaca Super Admin (`/admin/log-akses`) dan tidak bisa diubah dari aplikasi. `page_visits` dan `ops_alerts` juga hanya ditulis service role.

### 5.3 Rahasia (environment variable)
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` (atau secret BSP), `WHATSAPP_ACCESS_TOKEN` (unduh media), `META_ADS_ACCESS_TOKEN` (system user Delegativ dengan akses partner ke ad account klien), `CRON_SECRET`. Divalidasi dengan Zod saat start.

### 5.4 Test isolasi (wajib, Sprint 1)
Dua workspace (A, B), masing-masing dengan Owner dan CS. Test memastikan: user A tidak bisa membaca/mengubah satu baris pun milik B di setiap tabel, CS hanya melihat kontak yang di-assign, dan langganan Realtime B tidak menerima event A.

---

## 6. Alur webhook WhatsApp

```mermaid
sequenceDiagram
  participant BSP
  participant R as /api/webhooks/whatsapp
  participant DB as Postgres
  participant P as Processor
  participant S as Storage

  BSP->>R: POST payload + signature
  R->>R: verifikasi signature (HMAC-SHA256)
  R->>DB: insert webhook_events (mentah)
  R-->>BSP: 200 OK (< 1 detik)
  R->>P: after(): proses event (maxDuration 300 dtk)
  P->>P: adapter → pesan, edit/revoke, account_update
  loop setiap 200 pesan (urut waktu)
    P->>DB: rpc ingest_messages (satu transaksi)
    Note over DB: per pesan: ingest_message → wa_number, upsert contact,<br/>insert message ON CONFLICT DO NOTHING, kolom denormalisasi;<br/>lalu edit/revoke atas pesan asli
    opt ada media
      P->>S: unduh dari Graph API, simpan ke media/
    end
  end
  P->>DB: account_update → wa_numbers.status
  P->>DB: tandai webhook_events.diproses
```

- **GET** (verifikasi pendaftaran): cocokkan `hub.verify_token`, balas `hub.challenge`.
- **Signature tidak valid**: tetap simpan dengan `signature_valid = false`, balas 401, tidak diproses.
- **Retry**: gangguan jaringan sesaat ("fetch failed") diulang 3× per batch. Event `diproses = false` diproses ulang oleh cron harian, tombol "Proses ulang" di `/admin` (Super Admin), atau `npm run webhook:reprocess`, dari yang terlama dengan batas waktu.
- **Pemantauan**: `/admin` menampilkan jumlah webhook tertunda/gagal per sumber dan error terakhir (`webhook_event_stats`), status nomor (terputus dari `account_update`, tanpa pesan > 24 jam) dan peringatan Coexistence (tidak ada balasan CS dari aplikasi ≥ 12 hari; batas 14 hari).
- **Retensi**: cron harian menghapus `webhook_events` yang sudah diproses dan `sync_runs` lebih tua dari 90 hari. Event yang belum diproses tidak pernah dihapus otomatis.
- **Idempoten**: dijamin oleh unique `wa_message_id`. Event yang sama dua kali tidak menggandakan pesan maupun memajukan status.

### 6.1 `NormalizedEvent`
```ts
type NormalizedEvent =
  | { kind: 'message'; phoneNumberId: string; waMessageId: string;
      direction: 'masuk' | 'keluar';           // messages = masuk, smb_message_echoes = keluar
      customerPhone: string; customerName?: string;
      type: 'text' | 'image' | 'document' | 'audio' | 'video' | 'sticker' | 'location' | 'other';
      text?: string; media?: { id: string; mime: string; filename?: string };
      referral?: { adId: string; headline?: string; sourceUrl?: string; ctwaClid?: string };
      sentAt: Date; fromHistory: boolean }
  | { kind: 'status'; waMessageId: string; status: 'sent' | 'delivered' | 'read' | 'failed'; at: Date }
  | { kind: 'unknown'; raw: unknown };
```

### 6.2 Aturan pemrosesan
| Situasi | Aksi |
|---|---|
| Kontak baru | buat dengan stage tipe `normal` urutan pertama ("Baru"), `sumber = organik` |
| Pesan masuk membawa `referral` dan kontak belum punya `ad_id` | isi `ad_id`, `ctwa_clid`, headline, `sumber = ctwa` (**first-touch**, tidak pernah ditimpa). Buat baris `ads` minimal jika belum ada |
| Pesan masuk, `menunggu_balasan_sejak` kosong | isi dengan `sentAt` (kecuali `fromHistory` dan lebih tua dari 7 hari) |
| Pesan keluar (echo CS) | kosongkan `menunggu_balasan_sejak` |
| Selalu | perbarui `pesan_terakhir_pada`, `arah_pesan_terakhir`, cuplikan **hanya jika `sentAt` lebih baru** (aman untuk history yang datang tidak urut) |
| Kontak di stage Closing/Lost menerima pesan masuk baru (bukan history) | buka ulang ke "Baru" (lihat keputusan §4). Hanya thread nomor yang dichat lagi; thread nomor lain tidak tersentuh |
| `wa_numbers.terakhir_terima_pesan` | diperbarui setiap event, dasar status koneksi |
| Kontak baru dan nomor penerima punya `cs_pemilik` | `contacts.assigned_to = cs_pemilik` |
| Pesan `edit` | isi pesan asli diganti, `diedit_pada` diisi (edit yang lebih lama dari edit terakhir diabaikan; pesan yang sudah ditarik tidak bisa diedit) |
| Pesan `revoke` | `dihapus_pada` diisi, isi tetap disimpan; Inbox menampilkan "Pesan dihapus" (juga cuplikan jika pesan terakhir) |
| `account_update` `PARTNER_REMOVED` / `ACCOUNT_DELETED` / `ACCOUNT_OFFBOARDED` | semua nomor di WABA itu (atau nomor di `phone_number`) `status = terputus`, `status_alasan` = event; pesan baru non-riwayat menyambungkan lagi |

### Banyak nomor dalam satu workspace

Satu Inbox gabungan, tetapi **satu percakapan per (nomor HP pelanggan, nomor sales)** — lihat `contacts` di §4: unik `(workspace_id, nomor_hp, wa_number_id)`. Satu pelanggan yang chat ke dua nomor sales punya dua thread, masing-masing dengan stage, assign, dan atribusi iklan sendiri, jadi dua sales tidak saling mengambil percakapan. Penanda per nomor ada di `lib/wa-numbers.ts`:

- Warna tetap per nomor dari urutan `tersambung_pada, id` (palet 8 warna, kontras AA); nomor baru tidak menggeser warna nomor lama. Dipakai di tab, badge baris Inbox, header percakapan, kartu Pipeline, dan dashboard.
- Tab nomor di atas daftar Inbox (hanya jika > 1 nomor) menulis filter `nomor` di URL (= `wa_number_id_terakhir`, sama dengan `wa_number_id` untuk thread yang dibuat setelah migrasi `20261205100000`); jumlah belum dibaca per nomor dari fungsi SQL `inbox_number_summary` (security invoker). Pilihan terakhir disimpan per user di localStorage; default Owner/Supervisor "Semua nomor", CS nomor miliknya jika tepat satu (`cs_pemilik`).
- Percakapan: tidak ada lagi divider per nomor (semua pesan satu thread memakai nomor yang sama). Untuk Owner/Supervisor/Super Admin ada daftar tautan "Juga chat dengan" ke thread lain dengan nomor HP sama (fungsi SQL `contact_other_threads`); CS tidak melihatnya. Tidak ada assign ulang otomatis.
- Dashboard: tabel perbandingan per nomor/sales (`dashboard_numbers`: kohort kontak, median respon, closing tanpa deal batal, revenue). Karena satu pelanggan bisa jadi beberapa thread, "Chat masuk" didampingi **pelanggan unik** (nomor HP berbeda, fungsi SQL `dashboard_unique_customers`).
- Data lama dipecah sekali oleh migrasi `20261205110000_split_multi_number_contacts` (idempoten). Kontak yang punya deal atau catatan internal **tidak** dipecah dan dilaporkan oleh fungsi itu, supaya riwayat closing dan catatan tidak terbelah; kontak seperti ini tetap memegang pesan dari beberapa nomor.

---

## 7. Realtime

- Klien berlangganan `postgres_changes` pada `messages` dan `contacts` dengan filter `workspace_id=eq.<id>`. RLS tetap berlaku pada Realtime.
- Inbox: event `contacts` UPDATE → urutkan ulang daftar; event `messages` INSERT → tambahkan ke percakapan yang sedang dibuka.
- Pipeline: event `contacts` UPDATE (`stage_id`) → pindahkan kartu, sehingga dua supervisor melihat perubahan yang sama. Kontak yang belum termuat (chat baru, impor riwayat) dikumpulkan ±0,8 detik lalu diperiksa lewat `pipeline_contacts(p_ids)` dengan filter yang sama; jumlah per stage dimuat ulang lewat `pipeline_counts`.
- Pipeline per kolom (`lib/pipeline.ts`, `lib/pipeline-data.ts`): setiap stage memuat 50 kartu teratas (keyset `urut, id`; Closing/Lost diurutkan menurut deal atau pesan terakhir) dengan tombol "Muat lebih". Kontak "hanya riwayat" (tidak punya pesan `dari_history = false`, biasanya impor coexistence) disembunyikan dari stage pertama secara default; tautan "+N dari riwayat chat" menampilkannya. Di stage lain selalu tampil.
- Waktu relatif ("12 mnt lalu") dihitung di klien dengan timer 30 detik, tanpa query ulang.

---

## 8. Sinkronisasi Meta Ads

- Cron harian 02:00 WIB (`0 19 * * *` UTC). Untuk setiap `ad_accounts` aktif: tarik insights `level=ad`, `time_increment=1`, rentang **3 hari terakhir** (data Meta masih bisa berubah), field `spend, impressions, clicks, actions`. `percakapan_dimulai` diambil dari action `onsite_conversion.messaging_conversation_started_7d`.
- Upsert `ads` (nama iklan, ad set, campaign) dan `ad_insights_daily`.
- Setiap run dicatat di `sync_runs`. Kegagalan mengisi `ad_accounts.error_terakhir` dan muncul di halaman Admin.
- Tombol "Sync sekarang" di Admin memanggil fungsi yang sama untuk satu ad account.
- Akses: Delegativ memakai satu **system user token** di Business Manager sendiri, dengan akses partner (read-only) ke ad account klien. Satu token di env var, sesuai PRD §6.

---

## 9. Dashboard (query)

Dibuat sebagai fungsi SQL (`rpc`) dengan parameter `ws, dari, sampai, wa_number_id?`, berjalan di bawah RLS:

| Fungsi | Isi |
|---|---|
| `dashboard_ads` | per iklan: spend, chat (kontak dengan `ad_id` itu yang dibuat di rentang), closing, revenue, biaya/chat, **biaya/closing**, ROAS. Baris "Organik / Tidak diketahui" untuk kontak tanpa `ad_id` |
| `dashboard_ads_v3` | `dashboard_ads_v2` + `revenue_ulang` (closing ke-2 dst. per kontak) |
| `dashboard_orders` | order & revenue per **tanggal order** (`deals.pada`), dipecah baru vs ulang; default KPI revenue di dashboard (toggle "Per kohort lead" = perilaku lama) |
| `dashboard_funnel` | jumlah kontak yang pernah mencapai setiap stage normal (dari `stage_history`); Closing = punya deal closing yang tidak dibatalkan |
| `dashboard_lost_reasons` | distribusi `alasan_lost` |
| `dashboard_response_time` | median & P90 waktu dari pesan masuk pertama yang belum dibalas sampai balasan keluar berikutnya, hanya pesan non-history. Per hari dan per CS yang di-assign |

Kohort: chat dan closing dihitung berdasarkan **tanggal kontak dibuat**, supaya biaya per closing per iklan konsisten dengan spend di periode yang sama.

---

## 10. Lingkungan

| Lingkungan | Supabase | Vercel | Nomor WA |
|---|---|---|---|
| Dev (laptop) | project `connectiv-dev` di cloud (tanpa Docker) | `npm run dev` | payload contoh dari fixtures |
| Staging | `connectiv-dev` | Preview deployment | nomor internal Delegativ |
| Produksi | `connectiv-prod` | Production | nomor klien pilot |

Migrasi dijalankan dengan `supabase db push` ke project tujuan. Test RLS dan E2E berjalan terhadap project khusus test (`connectiv-test`), bukan produksi.

Fungsi Vercel dipin ke region yang sama dengan database lewat `regions` di `vercel.json` (sekarang `icn1` Seoul, sama dengan Supabase dev `ap-northeast-2`; untuk produksi Singapore ganti ke `sin1`). `/api/health` melaporkan `region` dan `db_latency_ms` untuk memeriksanya.

---

## 11. Observabilitas

- Halaman Admin: status setiap nomor WA (aktif jika ada event dalam 24 jam), jumlah webhook gagal, sync terakhir per ad account.
- Log terstruktur di route webhook dan cron (terlihat di Vercel Logs).
- Metrik pilot (PRD §2.8) dihitung dengan query manual di SQL editor selama pilot.

---

## 12. Keputusan & risiko terbuka

| # | Hal | Status |
|---|---|---|
| 1 | BSP pilot (wajib format asli Meta, Coexistence, `history`, `smb_message_echoes`) | **Belum dipilih**, menghambat uji nyata Sprint 2 (kode tetap bisa jalan dengan fixture) |
| 2 | Pipeline berbasis kontak, buka ulang saat repeat | Usulan, perlu konfirmasi |
| 3 | Jam operasional untuk waktu respon | Belum: MVP menghitung 24 jam |
| 4 | Batas Vercel Hobby (cron harian saja, durasi fungsi) | Cron 5 menit untuk retry butuh Pro, atau ganti dengan Supabase `pg_cron` |
| 5 | Kecocokan `referral.source_id` dengan `ad_id` Marketing API | Diverifikasi saat uji di nomor internal |
