// Nomor WhatsApp di tampilan multi-nomor: warna tetap per nomor dan tab
// default Inbox. Murni (tanpa React/Supabase) supaya bisa dipakai di server,
// klien, dan test.

import type { Peran } from "@/lib/types";

// Palet warna nomor. dot = penanda warna; bg/text = badge (kontras teks
// terhadap latar ≥ 4.5:1, WCAG AA). Teal utama sengaja tidak dipakai supaya
// tidak tertukar dengan tombol/tab aktif.
export const NUMBER_PALETTE = [
  { dot: "#2e90fa", bg: "#eff8ff", text: "#175cd3" },
  { dot: "#ee46bc", bg: "#fdf2fa", text: "#c11574" },
  { dot: "#f79009", bg: "#fffaeb", text: "#b54708" },
  { dot: "#7a5af8", bg: "#f4f3ff", text: "#5925dc" },
  { dot: "#16b364", bg: "#edfcf2", text: "#087443" },
  { dot: "#ef6820", bg: "#fef6ee", text: "#b93815" },
  { dot: "#06aed4", bg: "#ecfdff", text: "#0e7090" },
  { dot: "#667085", bg: "#f2f4f7", text: "#344054" },
] as const;

export type NumberColor = (typeof NUMBER_PALETTE)[number];

export type WaNumberInfo = {
  id: string;
  label: string;
  csPemilik: string | null;
  // Indeks di NUMBER_PALETTE.
  color: number;
};

type RawNumber = { id: string; label: string; cs_pemilik: string | null; tersambung_pada: string };

// Urutan tetap: nomor yang lebih dulu tersambung lebih dulu (id sebagai
// pemutus seri). Nomor baru selalu di belakang, jadi warna nomor lama tidak
// bergeser saat nomor ditambah.
export function orderNumbers<T extends Pick<RawNumber, "id" | "tersambung_pada">>(numbers: T[]): T[] {
  return [...numbers].sort((a, b) => a.tersambung_pada.localeCompare(b.tersambung_pada) || a.id.localeCompare(b.id));
}

export function withNumberColors(numbers: RawNumber[]): WaNumberInfo[] {
  return orderNumbers(numbers).map((n, i) => ({
    id: n.id,
    label: n.label,
    csPemilik: n.cs_pemilik,
    color: i % NUMBER_PALETTE.length,
  }));
}

export function numberColor(index: number): NumberColor {
  return NUMBER_PALETTE[((index % NUMBER_PALETTE.length) + NUMBER_PALETTE.length) % NUMBER_PALETTE.length]!;
}

// Tab nomor default saat Inbox dibuka tanpa pilihan tersimpan.
// "" = semua nomor. Owner/Supervisor → semua. CS → nomornya sendiri jika
// tepat satu; jika beberapa (atau tidak ada) → semua (RLS sudah membatasi CS
// pada kontak miliknya).
export function defaultNumberTab(peran: Peran | null, userId: string, numbers: Pick<WaNumberInfo, "id" | "csPemilik">[]): string {
  if (peran !== "cs") return "";
  const own = numbers.filter((n) => n.csPemilik === userId);
  return own.length === 1 ? own[0]!.id : "";
}

// Nilai tersimpan di localStorage: "semua" atau id nomor.
export const ALL_NUMBERS = "semua";

// Tab awal: pilihan terakhir user jika masih valid, selain itu default.
export function initialNumberTab(
  stored: string | null,
  peran: Peran | null,
  userId: string,
  numbers: Pick<WaNumberInfo, "id" | "csPemilik">[],
): string {
  if (stored === ALL_NUMBERS) return "";
  if (stored && numbers.some((n) => n.id === stored)) return stored;
  return defaultNumberTab(peran, userId, numbers);
}

export function numberTabStorageKey(workspaceId: string, userId: string) {
  return `connectiv:inbox-nomor:${workspaceId}:${userId}`;
}

// Jumlah belum dibaca per nomor (wa_number_id_terakhir); kunci "" = semua.
export type NumberCounts = Record<string, number>;

export function toNumberCounts(rows: { wa_number_id: string | null; belum_dibaca: number }[]): NumberCounts {
  const counts: NumberCounts = { "": 0 };
  for (const r of rows) {
    const n = Number(r.belum_dibaca);
    counts[""] = (counts[""] ?? 0) + n;
    if (r.wa_number_id) counts[r.wa_number_id] = (counts[r.wa_number_id] ?? 0) + n;
  }
  return counts;
}

// Indeks pesan tempat nomor WA berganti di satu percakapan (pesan bernomor
// pertama ikut dihitung). Kosong jika percakapan hanya memakai satu nomor.
export function numberChangeIndexes(messages: { wa_number_id: string | null }[]): Set<number> {
  const result = new Set<number>();
  const distinct = new Set(messages.map((m) => m.wa_number_id).filter(Boolean));
  if (distinct.size < 2) return result;
  let last: string | null = null;
  messages.forEach((m, i) => {
    if (m.wa_number_id && m.wa_number_id !== last) {
      result.add(i);
      last = m.wa_number_id;
    }
  });
  return result;
}

// Nomor yang pernah dihubungi kontak tetapi milik CS lain (bukan CS yang
// di-assign). Nomor tanpa CS pemilik diabaikan.
export function numbersOwnedByOthers(
  usedNumberIds: string[],
  numbers: WaNumberInfo[],
  assignedTo: string | null,
): WaNumberInfo[] {
  const used = new Set(usedNumberIds);
  return numbers.filter((n) => used.has(n.id) && n.csPemilik !== null && n.csPemilik !== assignedTo);
}

export type NumberStatsRow = {
  wa_number_id: string | null;
  chat: number;
  closing: number;
  revenue: number;
  respon_total: number;
  median_menit: number | null;
};

export type NumberComparison = {
  number: WaNumberInfo | null;
  chat: number;
  closing: number;
  revenue: number;
  responTotal: number;
  medianMenit: number | null;
};

// Baris tabel perbandingan nomor di dashboard: semua nomor (urutan tetap,
// juga yang belum punya data) lalu baris "Nomor dihapus/tidak diketahui"
// jika ada data tanpa nomor.
export function numberComparison(numbers: WaNumberInfo[], rows: NumberStatsRow[]): NumberComparison[] {
  const toRow = (number: WaNumberInfo | null, r: NumberStatsRow | undefined): NumberComparison => ({
    number,
    chat: Number(r?.chat ?? 0),
    closing: Number(r?.closing ?? 0),
    revenue: Number(r?.revenue ?? 0),
    responTotal: Number(r?.respon_total ?? 0),
    medianMenit: r?.median_menit == null ? null : Number(r.median_menit),
  });
  const known = new Set(numbers.map((n) => n.id));
  const result = numbers.map((n) => toRow(n, rows.find((r) => r.wa_number_id === n.id)));
  const rest = rows.filter((r) => !r.wa_number_id || !known.has(r.wa_number_id));
  if (rest.some((r) => Number(r.chat) || Number(r.respon_total))) {
    const sum = (k: "chat" | "closing" | "revenue" | "respon_total") => rest.reduce((t, r) => t + Number(r[k]), 0);
    result.push(
      toRow(null, { wa_number_id: null, chat: sum("chat"), closing: sum("closing"), revenue: sum("revenue"), respon_total: sum("respon_total"), median_menit: null }),
    );
  }
  return result;
}
