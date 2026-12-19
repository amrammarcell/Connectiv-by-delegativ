// Papan Pipeline per kolom: setiap stage memuat kartunya sendiri lewat fungsi
// SQL pipeline_customers (keyset), jumlah per stage dari pipeline_customer_counts.
// Owner/Supervisor: satu kartu per pelanggan (nomor HP), id kartu = thread
// utama (paling maju), threads = semua thread pelanggan. CS: satu kartu per
// thread miliknya.
// Murni (tanpa React/Supabase) supaya bisa dipakai di server, klien, dan test.

import type { InboxContact } from "@/components/inbox/types";

// Kartu per halaman kolom (sama dengan default p_batas di SQL).
export const PIPELINE_PAGE_SIZE = 50;
// Maksimum id per panggilan p_ids (pembaruan realtime).
export const PIPELINE_ID_BATCH = 200;

// urut = kunci urutan dari SQL (string apa adanya, presisi mikrodetik; jangan
// lewat Date supaya kursor tidak terpotong ke milidetik).
export type PipelineThread = { id: string; wa_number_id: string | null; assigned_to: string | null; stage_id: string | null };
export type PipelineContact = InboxContact & { urut: string; threads: PipelineThread[] };

export type StageCount = { total: number; riwayat: number; nilai: number };
export type PipelineCounts = Record<string, StageCount>;

// Kursor halaman berikutnya per stage; null = tidak ada lagi.
export type Cursor = { waktu: string; id: string };
export type Cursors = Record<string, Cursor | null>;

export type PipelineFilters = {
  // Tampilkan kontak "hanya riwayat" di stage pertama.
  riwayat: boolean;
  cs: string;
  nomor: string;
};

export const DEFAULT_FILTERS: PipelineFilters = { riwayat: false, cs: "", nomor: "" };

// Argumen bersama untuk pipeline_contacts / pipeline_counts.
export function filterArgs(f: PipelineFilters) {
  return { p_tanpa_riwayat: !f.riwayat, p_cs: f.cs || null, p_wa_number: f.nomor || null };
}

type RawContact = Omit<PipelineContact, "sumber" | "arah_pesan_terakhir" | "threads"> & {
  sumber: string;
  arah_pesan_terakhir: string | null;
  // Json dari SQL; tidak ada pada pipeline_contacts lama (satu thread).
  threads?: unknown;
};

function isThread(value: unknown): value is PipelineThread {
  return typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string";
}

// Baris RPC → kartu (kolom text dengan check constraint dipersempit).
export function toPipelineContact(row: RawContact): PipelineContact {
  const threads = Array.isArray(row.threads) ? row.threads.filter(isThread) : [];
  return {
    ...row,
    threads: threads.length
      ? threads
      : [{ id: row.id, wa_number_id: row.wa_number_id_terakhir, assigned_to: row.assigned_to, stage_id: row.stage_id }],
    sumber: row.sumber === "ctwa" ? "ctwa" : "organik",
    arah_pesan_terakhir: row.arah_pesan_terakhir === "masuk" || row.arah_pesan_terakhir === "keluar" ? row.arah_pesan_terakhir : null,
  };
}

export function toPipelineCounts(rows: { stage_id: string; total: number; riwayat: number; nilai: number }[]): PipelineCounts {
  return Object.fromEntries(
    rows.map((r) => [r.stage_id, { total: Number(r.total), riwayat: Number(r.riwayat), nilai: Number(r.nilai) }]),
  );
}

const time = (value: string | null | undefined) => (value ? Date.parse(value) : 0);

// Terbaru dulu; id menurun sebagai pemutus seri (sama dengan SQL).
export function compareCards(a: Pick<PipelineContact, "urut" | "id">, b: Pick<PipelineContact, "urut" | "id">): number {
  return time(b.urut) - time(a.urut) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

// Kunci urutan untuk baris realtime (tanpa urut dari SQL). Closing/Lost:
// yang terbaru dari pesan terakhir dan deal terakhir yang tidak dibatalkan.
export function sortKey(
  contact: Pick<InboxContact, "pesan_terakhir_pada"> & { dibuat_pada?: string | null },
  closed: boolean,
  latestDealPada?: string,
): string {
  const base = contact.pesan_terakhir_pada ?? contact.dibuat_pada ?? new Date(0).toISOString();
  if (!closed || !latestDealPada) return base;
  return time(latestDealPada) > time(base) ? latestDealPada : base;
}

// Gabung kartu baru ke daftar: kartu dengan id sama diganti (data terbaru),
// dan kartu lama pelanggan yang sama (thread utamanya berganti) dibuang.
export function mergeCards(current: PipelineContact[], incoming: PipelineContact[]): PipelineContact[] {
  if (incoming.length === 0) return current;
  const incomingThreads = new Set(incoming.flatMap((c) => c.threads.map((t) => t.id)));
  const byId = new Map(
    current.filter((c) => !c.threads.some((t) => incomingThreads.has(t.id))).map((c) => [c.id, c]),
  );
  for (const c of incoming) byId.set(c.id, c);
  return [...byId.values()];
}

// Kartu yang memuat thread ini (thread utama atau thread lain pelanggan).
export function cardForThread(cards: PipelineContact[], threadId: string): PipelineContact | undefined {
  return cards.find((c) => c.id === threadId || c.threads.some((t) => t.id === threadId));
}

// Perubahan satu thread (realtime atau optimistis) pada kartunya: chip thread
// selalu diperbarui; kolom kartu hanya bila thread itu thread utama.
export function applyThreadChange(card: PipelineContact, threadId: string, change: Partial<PipelineThread>): PipelineContact {
  return {
    ...card,
    ...(threadId === card.id && change.stage_id !== undefined ? { stage_id: change.stage_id } : {}),
    ...(threadId === card.id && change.assigned_to !== undefined ? { assigned_to: change.assigned_to } : {}),
    threads: card.threads.map((t) => (t.id === threadId ? { ...t, ...change } : t)),
  };
}

// Kartu satu stage, terurut.
export function cardsForStage(contacts: PipelineContact[], stageId: string): PipelineContact[] {
  return contacts.filter((c) => c.stage_id === stageId).sort(compareCards);
}

// Kursor dari satu halaman hasil server: kartu terakhir bila halaman penuh.
export function cursorFrom(rows: Pick<PipelineContact, "urut" | "id">[], pageSize = PIPELINE_PAGE_SIZE): Cursor | null {
  if (rows.length < pageSize) return null;
  const last = rows[rows.length - 1]!;
  return { waktu: last.urut, id: last.id };
}

// Kursor semua stage dari muatan awal (p_stage null: p_batas teratas per stage).
export function cursorsFromInitial(stageIds: string[], rows: PipelineContact[], pageSize = PIPELINE_PAGE_SIZE): Cursors {
  return Object.fromEntries(stageIds.map((id) => [id, cursorFrom(cardsForStage(rows, id), pageSize)]));
}

// Kartu tetap terlihat dengan filter CS/nomor saat ini (pembaruan realtime
// bisa memindahkan kontak keluar dari filter).
export function matchesFilters(contact: Pick<InboxContact, "assigned_to" | "wa_number_id_terakhir">, f: PipelineFilters): boolean {
  if (f.cs && contact.assigned_to !== f.cs) return false;
  if (f.nomor && contact.wa_number_id_terakhir !== f.nomor) return false;
  return true;
}

// Perpindahan stage optimistis: jumlah stage asal -1, tujuan +1.
export function shiftCount(counts: PipelineCounts, from: string | null, to: string): PipelineCounts {
  const next = { ...counts };
  if (from && next[from]) next[from] = { ...next[from], total: Math.max(0, next[from].total - 1) };
  if (next[to]) next[to] = { ...next[to], total: next[to].total + 1 };
  return next;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
