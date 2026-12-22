import { existsSync, readFileSync } from "node:fs";
import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database";

// Konfigurasi dan data uji E2E.
//
// Akun: env E2E_OWNER_EMAIL/E2E_OWNER_PASSWORD/E2E_CS_EMAIL/E2E_CS_PASSWORD
// (CI), atau .qa-credentials.test.json dari `npm run seed:test` (lokal). Nilainya
// tidak pernah dicetak.
//
// Data yang dibuat test selalu berawalan E2E_PREFIX (nama kontak) dan
// `wamid.e2e.` (pesan), lalu dihapus di afterAll dan sekali lagi di
// global-teardown (jaga-jaga jika run terhenti). Kontak demo yang sudah ada
// tidak disentuh.

export const WORKSPACE_SLUG = process.env.E2E_WORKSPACE ?? "demo";
export const E2E_PREFIX = "E2E-TEST";
// Nomor WA kedua di workspace demo (dibuat global-setup). Label panjang supaya
// tab nomor di layar HP perlu digeser.
export const E2E_NUMBER_LABEL = `${E2E_PREFIX} Nomor Sales Kedua Cabang`;

type Role = "owner" | "cs";
type Account = { email: string; password: string };

export function account(role: Role): Account {
  const upper = role.toUpperCase();
  const email = process.env[`E2E_${upper}_EMAIL`];
  const password = process.env[`E2E_${upper}_PASSWORD`];
  if (email && password) return { email, password };
  if (existsSync(".qa-credentials.test.json")) {
    const all = JSON.parse(readFileSync(".qa-credentials.test.json", "utf8")) as Record<Role, Account>;
    if (all[role]?.email && all[role]?.password) return { email: all[role].email, password: all[role].password };
  }
  throw new Error(`Akun E2E ${role} tidak ditemukan: isi E2E_${upper}_EMAIL/PASSWORD atau jalankan npm run seed:test.`);
}

export const authFile = (role: Role) => `tests/e2e/.auth/${role}.json`;

export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("E2E butuh NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY.");
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type Admin = ReturnType<typeof adminClient>;

export async function workspaceId(admin: Admin): Promise<string> {
  const { data, error } = await admin.from("workspaces").select("id").eq("slug", WORKSPACE_SLUG).single();
  if (error) throw new Error(`Workspace ${WORKSPACE_SLUG} tidak ada (jalankan npm run seed:test): ${error.message}`);
  return data.id;
}

export async function userIdByEmail(admin: Admin, email: string): Promise<string> {
  const { data, error } = await admin.from("profiles").select("id").eq("email", email).single();
  if (error) throw new Error(`Profil akun E2E tidak ditemukan: ${error.message}`);
  return data.id;
}

// Kontak uji dengan satu pesan masuk. Nomor 62800… (blok yang tidak dipakai
// operator seluler) supaya tidak mungkin bentrok dengan kontak sungguhan.
export async function createTestContact(
  admin: Admin,
  opts: {
    workspaceId: string;
    label: string;
    assignedTo?: string | null;
    waNumberId?: string | null;
    // Thread kedua pelanggan yang sama: nomor HP sama, nomor sales lain.
    nomorHp?: string;
    nama?: string;
  },
) {
  const run = randomInt(10_000_000, 99_999_999);
  const { data: stage, error: stageError } = await admin
    .from("stages")
    .select("id")
    .eq("workspace_id", opts.workspaceId)
    .eq("tipe", "normal")
    .order("urutan")
    .limit(1)
    .single();
  if (stageError) throw stageError;

  const nama = opts.nama ?? `${E2E_PREFIX} ${opts.label} ${run}`;
  const { data, error } = await admin
    .from("contacts")
    .insert({
      workspace_id: opts.workspaceId,
      nomor_hp: opts.nomorHp ?? `62800${run}`,
      nama,
      sumber: "organik",
      stage_id: stage.id,
      assigned_to: opts.assignedTo ?? null,
      wa_number_id_terakhir: opts.waNumberId ?? null,
      // Nomor sales thread (identitas kontak = nomor HP + nomor sales).
      ...(opts.waNumberId ? { wa_number_id: opts.waNumberId } : {}),
    })
    .select("id")
    .single();
  if (error) throw error;
  await insertIncoming(admin, { workspaceId: opts.workspaceId, contactId: data.id, isi: `Halo dari ${nama}`, waNumberId: opts.waNumberId });
  return { id: data.id, nama, nomorHp: opts.nomorHp ?? `62800${run}` };
}

// Pesan masuk seperti hasil ingest webhook: pesan + ringkasan di kontak
// (inbox hanya menampilkan kontak yang punya pesan_terakhir_pada).
export async function insertIncoming(
  admin: Admin,
  opts: { workspaceId: string; contactId: string; isi: string; waNumberId?: string | null; at?: string },
) {
  const now = opts.at ?? new Date().toISOString();
  const { error } = await admin.from("messages").insert({
    workspace_id: opts.workspaceId,
    contact_id: opts.contactId,
    wa_message_id: `wamid.e2e.${opts.contactId}.${Date.now()}.${randomInt(1000)}`,
    arah: "masuk",
    tipe: "text",
    isi: opts.isi,
    dikirim_pada: now,
    wa_number_id: opts.waNumberId ?? null,
  });
  if (error) throw error;
  const { error: contactError } = await admin
    .from("contacts")
    .update({
      pesan_terakhir_pada: now,
      pesan_terakhir_cuplikan: opts.isi.slice(0, 120),
      arah_pesan_terakhir: "masuk",
      menunggu_balasan_sejak: now,
      ...(opts.waNumberId ? { wa_number_id_terakhir: opts.waNumberId } : {}),
    })
    .eq("id", opts.contactId);
  if (contactError) throw contactError;
}

// Menghapus semua kontak uji (pesan, deal, catatan, riwayat stage ikut
// terhapus lewat ON DELETE CASCADE).
export async function deleteTestContacts(admin: Admin, ids?: string[]) {
  const ws = await workspaceId(admin);
  let query = admin.from("contacts").delete().eq("workspace_id", ws).like("nama", `${E2E_PREFIX} %`);
  if (ids) query = query.in("id", ids);
  const { error } = await query;
  if (error) throw error;
}

// Nomor WA uji (label berawalan E2E-TEST) di workspace demo.
export async function testNumberIds(admin: Admin): Promise<string[]> {
  const ws = await workspaceId(admin);
  const { data, error } = await admin.from("wa_numbers").select("id").eq("workspace_id", ws).like("label", `${E2E_PREFIX} %`);
  if (error) throw error;
  return data.map((n) => n.id);
}

export async function deleteTestNumbers(admin: Admin) {
  const ws = await workspaceId(admin);
  const { error } = await admin.from("wa_numbers").delete().eq("workspace_id", ws).like("label", `${E2E_PREFIX} %`);
  if (error) throw error;
}

// Stage uji (nama berawalan E2E-TEST) di workspace demo: hapus (kontak uji
// harus sudah dihapus), lalu rapikan urutan stage asli kembali 1..n dengan
// Closing dan Lost di akhir. Urutan relatif stage asli tidak berubah.
export async function deleteTestStages(admin: Admin) {
  const ws = await workspaceId(admin);
  const { data: test, error } = await admin
    .from("stages")
    .select("id")
    .eq("workspace_id", ws)
    .like("nama", `${E2E_PREFIX} %`);
  if (error) throw error;
  if (!test.length) return;
  const ids = test.map((s) => s.id);
  // Kontak non-uji yang terlanjur dipindah ke stage uji dikembalikan ke stage pertama.
  const { data: rest, error: restError } = await admin
    .from("stages")
    .select("id, urutan, tipe")
    .eq("workspace_id", ws)
    .not("id", "in", `(${ids.join(",")})`)
    .order("urutan");
  if (restError) throw restError;
  const first = rest.find((s) => s.tipe === "normal");
  if (first) {
    const { error: moveError } = await admin.from("contacts").update({ stage_id: first.id }).in("stage_id", ids);
    if (moveError) throw moveError;
  }
  const { error: deleteError } = await admin.from("stages").delete().in("id", ids);
  if (deleteError) throw deleteError;
  const rank = { normal: 0, closing: 1, lost: 2 } as const;
  await restoreStageOrder(
    admin,
    [...rest].sort((a, b) => rank[a.tipe] - rank[b.tipe] || a.urutan - b.urutan).map((s, i) => ({ id: s.id, urutan: i + 1 })),
  );
}

// Menulis urutan stage satu per satu (constraint unik urutan tidak bisa
// ditunda lewat REST): pindah ke angka sementara dulu, lalu ke urutan akhir.
export async function restoreStageOrder(admin: Admin, order: { id: string; urutan: number; nama?: string }[]) {
  for (const [i, s] of order.entries()) {
    const { error } = await admin.from("stages").update({ urutan: 1000 + i }).eq("id", s.id);
    if (error) throw error;
  }
  for (const s of order) {
    const { error } = await admin
      .from("stages")
      .update({ urutan: s.urutan, ...(s.nama ? { nama: s.nama } : {}) })
      .eq("id", s.id);
    if (error) throw error;
  }
}
