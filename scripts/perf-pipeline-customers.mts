// Mengukur fungsi Pipeline per pelanggan (pipeline_customers /
// pipeline_customer_counts) dibanding versi per thread (pipeline_contacts /
// pipeline_counts). Hanya baca: tidak menulis apa pun.
//
// Pakai sesi Owner/Supervisor/Super Admin supaya jalur pengelompokan per
// nomor HP benar-benar berjalan (dengan secret key auth.uid() null, jadi tidak
// ada yang digabung dan angkanya terlalu optimistis):
//   PERF_EMAIL=... PERF_PASSWORD=... npm run perf:pipeline-customers -- --slug hurricane --runs 9
//
// Kredensial tidak dicetak. Waktu DB ≈ median panggilan − median panggilan
// RPC ringan (latensi jaringan + PostgREST), jadi perkiraan kasar.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};
const slug = arg("slug", "hurricane");
const runs = Number(arg("runs", "7"));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !secret || !publishable) {
  console.error("NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, dan SUPABASE_SECRET_KEY harus ada.");
  process.exit(1);
}

const admin = createClient(url, secret, { auth: { persistSession: false } });
let db: SupabaseClient = admin;
let mode = "secret key (tanpa RLS, TANPA pengelompokan)";
if (process.env.PERF_EMAIL && process.env.PERF_PASSWORD) {
  db = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await db.auth.signInWithPassword({ email: process.env.PERF_EMAIL, password: process.env.PERF_PASSWORD });
  if (error) throw new Error(`Login gagal: ${error.message}`);
  mode = "sesi user (RLS berlaku)";
}

const { data: ws } = await admin.from("workspaces").select("id").eq("slug", slug).single<{ id: string }>();
if (!ws) throw new Error(`Workspace ${slug} tidak ditemukan`);
const wsId = ws.id;
const { data: stages } = await admin.from("stages").select("id, tipe").eq("workspace_id", wsId).order("urutan");
const first = (stages ?? []).find((s) => s.tipe === "normal");
const { data: recent } = await admin
  .from("contacts")
  .select("id")
  .eq("workspace_id", wsId)
  .order("pesan_terakhir_pada", { ascending: false, nullsFirst: false })
  .limit(3);
const someIds = (recent ?? []).map((c) => c.id);

type Result = PromiseLike<{ error: { message: string; code?: string } | null; data: unknown }>;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

async function time(fn: () => Result): Promise<{ ms: number; rows: number } | string> {
  const warm = await fn();
  if (warm.error) return `error ${warm.error.code ?? ""} ${warm.error.message}`;
  const samples: number[] = [];
  let rows = 0;
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    const { error, data } = await fn();
    samples.push(performance.now() - t);
    if (error) return `error ${error.code ?? ""} ${error.message}`;
    rows = Array.isArray(data) ? data.length : 1;
  }
  return { ms: median(samples), rows };
}

console.log(`Workspace ${slug}, median ${runs} putaran, ${mode}\n`);
const base = await time(() => db.rpc("is_member", { ws: wsId }));
if (typeof base === "string") throw new Error(`RPC dasar gagal: ${base}`);
console.log(`RPC ringan (latensi): ${base.ms.toFixed(0)} ms\n`);

const cases: [string, () => Result][] = [
  ["pipeline_contacts (muatan awal)", () => db.rpc("pipeline_contacts", { ws: wsId })],
  ["pipeline_counts", () => db.rpc("pipeline_counts", { ws: wsId })],
  ["pipeline_customers (muatan awal)", () => db.rpc("pipeline_customers", { ws: wsId })],
  ["pipeline_customers (stage pertama)", () => db.rpc("pipeline_customers", { ws: wsId, p_stage: first?.id ?? null })],
  ["pipeline_customers (p_ids, realtime)", () => db.rpc("pipeline_customers", { ws: wsId, p_ids: someIds })],
  ["pipeline_customer_counts", () => db.rpc("pipeline_customer_counts", { ws: wsId })],
];
for (const [name, fn] of cases) {
  const r = await time(fn);
  console.log(
    typeof r === "string"
      ? `${name.padEnd(40)} ${r}`
      : `${name.padEnd(40)} ${r.ms.toFixed(0).padStart(5)} ms  DB ≈ ${(r.ms - base.ms).toFixed(0).padStart(4)} ms  (${r.rows} baris)`,
  );
}
