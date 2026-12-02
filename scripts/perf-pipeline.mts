// Mengukur waktu muat papan Pipeline (hanya baca) terhadap project Supabase
// dari .env.local, sebelum dan sesudah paginasi per kolom:
//   before = 500 kontak terbaru (total) + 1000 deal terbaru
//   after  = pipeline_counts + pipeline_contacts (50 teratas per stage)
//            + deal kontak Closing/Lost yang termuat
// Juga menampilkan berapa kontak per stage yang terlihat di versi lama.
//
// Pakai:
//   npm run perf:pipeline                       (workspace sobat-import, 5 putaran)
//   npm run perf:pipeline -- --slug demo --runs 10
//
// Default memakai secret key (RLS dilewati). Untuk mengukur dengan RLS, isi
// PERF_EMAIL dan PERF_PASSWORD di environment; kredensial tidak dicetak.
// "after" dilewati bila migrasi 20261202100000_pipeline_columns belum ada.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CONTACT_COLUMNS } from "../components/inbox/types";
import { DEAL_COLUMNS } from "../lib/deals";

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const slug = arg("slug", "sobat-import");
const runs = Number(arg("runs", "5"));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !secret || !publishable) {
  console.error("NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, dan SUPABASE_SECRET_KEY harus ada.");
  process.exit(1);
}

const admin = createClient(url, secret, { auth: { persistSession: false } });
let db: SupabaseClient = admin;
let mode = "secret key (tanpa RLS)";
if (process.env.PERF_EMAIL && process.env.PERF_PASSWORD) {
  db = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await db.auth.signInWithPassword({ email: process.env.PERF_EMAIL, password: process.env.PERF_PASSWORD });
  if (error) throw new Error(`Login gagal: ${error.message}`);
  mode = "sesi user (RLS berlaku)";
}

const { data: ws } = await admin.from("workspaces").select("id").eq("slug", slug).single<{ id: string }>();
if (!ws) throw new Error(`Workspace ${slug} tidak ditemukan`);
const wsId = ws.id;
const { data: stages } = await admin.from("stages").select("id, nama, tipe").eq("workspace_id", wsId).order("urutan");

const bytes = (data: unknown) => Buffer.byteLength(JSON.stringify(data ?? null));

async function before() {
  const [contacts, deals] = await Promise.all([
    db.from("contacts").select(CONTACT_COLUMNS).eq("workspace_id", wsId).order("pesan_terakhir_pada", { ascending: false, nullsFirst: false }).limit(500),
    db.from("deals").select(DEAL_COLUMNS).eq("workspace_id", wsId).order("pada", { ascending: false }).limit(1000),
  ]);
  if (contacts.error) throw contacts.error;
  if (deals.error) throw deals.error;
  return { contacts: contacts.data, size: bytes(contacts.data) + bytes(deals.data) };
}

async function after() {
  const [counts, contacts] = await Promise.all([
    db.rpc("pipeline_counts", { ws: wsId }),
    db.rpc("pipeline_contacts", { ws: wsId }),
  ]);
  if (counts.error) throw counts.error;
  if (contacts.error) throw contacts.error;
  const closed = new Set((stages ?? []).filter((s) => s.tipe !== "normal").map((s) => s.id));
  const ids = (contacts.data as { id: string; stage_id: string }[]).filter((c) => closed.has(c.stage_id)).map((c) => c.id);
  const deals = ids.length ? await db.from("deals").select(DEAL_COLUMNS).in("contact_id", ids) : { data: [], error: null };
  if (deals.error) throw deals.error;
  return { counts: counts.data as { stage_id: string; total: number; riwayat: number }[], size: bytes(counts.data) + bytes(contacts.data) + bytes(deals.data) };
}

async function timed<T>(fn: () => Promise<T>) {
  const start = performance.now();
  const result = await fn();
  return { ms: performance.now() - start, result };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const fmt = (ms: number) => `${ms.toFixed(0)} ms`;

console.log(`Workspace ${slug}, ${runs} putaran, ${mode}\n`);

// Pemanasan (koneksi, cache plan).
await before();
const probe = await db.rpc("pipeline_counts", { ws: wsId });
const hasAfter = !probe.error;
if (!hasAfter) console.log(`after dilewati: ${probe.error?.message}\n`);
else await after();

const tb: number[] = [];
const ta: number[] = [];
let last: Awaited<ReturnType<typeof before>> | null = null;
let lastAfter: Awaited<ReturnType<typeof after>> | null = null;
for (let i = 0; i < runs; i++) {
  const b = await timed(before);
  tb.push(b.ms);
  last = b.result;
  if (hasAfter) {
    const a = await timed(after);
    ta.push(a.ms);
    lastAfter = a.result;
  }
}

console.log(`before  median ${fmt(median(tb))} (min ${fmt(Math.min(...tb))}, maks ${fmt(Math.max(...tb))}), payload ${(last!.size / 1024).toFixed(0)} KB`);
if (hasAfter) {
  console.log(`after   median ${fmt(median(ta))} (min ${fmt(Math.min(...ta))}, maks ${fmt(Math.max(...ta))}), payload ${(lastAfter!.size / 1024).toFixed(0)} KB`);
}

// Kontak per stage: terlihat di versi lama vs total sebenarnya.
console.log("\nStage                 total   terlihat(before)" + (hasAfter ? "   total(after)  riwayat" : ""));
for (const s of stages ?? []) {
  const { count } = await admin.from("contacts").select("id", { count: "exact", head: true }).eq("workspace_id", wsId).eq("stage_id", s.id);
  const total = count ?? 0;
  const seen = last!.contacts.filter((c) => c.stage_id === s.id).length;
  const row = lastAfter?.counts.find((c) => c.stage_id === s.id);
  console.log(
    `  ${s.nama.padEnd(18)} ${String(total).padStart(6)}   ${String(seen).padStart(8)}` +
      (row ? `   ${String(row.total).padStart(12)}  ${String(row.riwayat).padStart(7)}` : ""),
  );
}
