// Perhitungan dashboard (murni, tanpa akses data) supaya mudah dites.

export const RANGES = {
  "hari-ini": "Hari ini",
  kemarin: "Kemarin",
  "7": "7 hari",
  "30": "30 hari",
  "90": "90 hari",
  bulan: "Bulan ini",
  "bulan-lalu": "Bulan lalu",
} as const;
export type RangeKey = keyof typeof RANGES;
// Urutan tampil (kunci angka di objek JS selalu diurutkan lebih dulu).
export const RANGE_ORDER: RangeKey[] = ["hari-ini", "kemarin", "7", "30", "90", "bulan", "bulan-lalu"];
export const DEFAULT_RANGE: RangeKey = "30";
// Rentang kustom paling panjang (inklusif), cukup untuk satu tahun kabisat.
export const MAX_RANGE_DAYS = 366;

export function parseRange(value: string | string[] | undefined): RangeKey {
  return typeof value === "string" && Object.hasOwn(RANGES, value) ? (value as RangeKey) : DEFAULT_RANGE;
}

// Tanggal hari ini (YYYY-MM-DD) menurut Asia/Jakarta.
export function todayJakarta(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

// Aritmetika tanggal kalender murni (tanpa jam/zona waktu) lewat UTC.
const toUtc = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (ymd: string, days: number) => fromUtc(toUtc(ymd) + days * 86_400_000);
// Jumlah hari inklusif: dari = sampai → 1.
export const spanDays = (dari: string, sampai: string) => Math.round((toUtc(sampai) - toUtc(dari)) / 86_400_000) + 1;

// YYYY-MM-DD yang benar-benar ada di kalender (tolak 2026-02-30, 2026-13-01).
export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 2000 && year <= 2100 && fromUtc(toUtc(value)) === value;
}

// Tanggal YYYY-MM-DD menurut Asia/Jakarta.
export function dateRange(key: RangeKey, now: Date = new Date()): { dari: string; sampai: string } {
  const today = todayJakarta(now);
  const monthStart = `${today.slice(0, 8)}01`;
  switch (key) {
    case "hari-ini":
      return { dari: today, sampai: today };
    case "kemarin": {
      const kemarin = addDays(today, -1);
      return { dari: kemarin, sampai: kemarin };
    }
    case "bulan":
      return { dari: monthStart, sampai: today };
    case "bulan-lalu": {
      const lastDay = addDays(monthStart, -1);
      return { dari: `${lastDay.slice(0, 8)}01`, sampai: lastDay };
    }
    default:
      return { dari: addDays(today, -(Number(key) - 1)), sampai: today };
  }
}

export type ResolvedRange = {
  // null = rentang kustom (?dari=&sampai=).
  preset: RangeKey | null;
  dari: string;
  sampai: string;
  // Pesan ramah jika parameter URL disesuaikan atau diabaikan.
  notice: string | null;
};

// Rentang dashboard dari URL. `dari`/`sampai` (kustom) menang atas `rentang`
// (preset). Parameter kustom yang tidak valid kembali ke 30 hari; tanggal
// akhir di masa depan dipotong ke hari ini; rentang > 366 hari dipotong ke
// 366 hari terakhir sampai tanggal akhir.
export function resolveRange(
  query: { rentang?: string | string[]; dari?: string | string[]; sampai?: string | string[] },
  now: Date = new Date(),
): ResolvedRange {
  const preset = (key: RangeKey, notice: string | null = null): ResolvedRange => ({ preset: key, ...dateRange(key, now), notice });
  if (query.dari === undefined && query.sampai === undefined) return preset(parseRange(query.rentang));

  const fallback = `menampilkan ${RANGES[DEFAULT_RANGE]} terakhir`;
  const today = todayJakarta(now);
  const dari = query.dari;
  const sampaiRaw = query.sampai === undefined || query.sampai === "" ? today : query.sampai;
  if (!isValidDate(dari) || !isValidDate(sampaiRaw)) return preset(DEFAULT_RANGE, `Tanggal di tautan tidak valid, ${fallback}.`);
  if (dari > today) return preset(DEFAULT_RANGE, `Tanggal mulai belum terjadi, ${fallback}.`);
  if (sampaiRaw < dari) return preset(DEFAULT_RANGE, `Tanggal akhir sebelum tanggal mulai, ${fallback}.`);

  const notices: string[] = [];
  let sampai = sampaiRaw;
  if (sampai > today) {
    sampai = today;
    notices.push("Tanggal akhir dipotong ke hari ini.");
  }
  let start = dari;
  if (spanDays(start, sampai) > MAX_RANGE_DAYS) {
    start = addDays(sampai, -(MAX_RANGE_DAYS - 1));
    notices.push(`Rentang maksimal ${MAX_RANGE_DAYS} hari, jadi yang ditampilkan ${MAX_RANGE_DAYS} hari sampai tanggal akhir.`);
  }
  return { preset: null, dari: start, sampai, notice: notices.length ? notices.join(" ") : null };
}

// Parameter URL rentang (untuk link dan form filter).
export function rangeParams(range: Pick<ResolvedRange, "preset" | "dari" | "sampai">): Record<string, string> {
  return range.preset ? { rentang: range.preset } : { dari: range.dari, sampai: range.sampai };
}

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

// "19 Des 2026", "1–30 Nov 2026", "28 Okt – 3 Nov 2026", "28 Des 2025 – 3 Jan 2026".
export function formatRangeLabel(dari: string, sampai: string): string {
  const parts = (ymd: string) => ({ y: ymd.slice(0, 4), m: BULAN[Number(ymd.slice(5, 7)) - 1], d: String(Number(ymd.slice(8, 10))) });
  const a = parts(dari);
  const b = parts(sampai);
  if (dari === sampai) return `${a.d} ${a.m} ${a.y}`;
  if (a.y !== b.y) return `${a.d} ${a.m} ${a.y} – ${b.d} ${b.m} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${a.m} – ${b.d} ${b.m} ${b.y}`;
  return `${a.d}–${b.d} ${b.m} ${b.y}`;
}

// Validasi isian picker (klien). null = boleh diterapkan.
export function validateCustomRange(dari: string, sampai: string, today: string): string | null {
  if (!isValidDate(dari) || !isValidDate(sampai)) return "Isi tanggal mulai dan tanggal akhir.";
  if (sampai < dari) return "Tanggal akhir tidak boleh sebelum tanggal mulai.";
  if (dari > today) return "Tanggal mulai tidak boleh setelah hari ini.";
  if (spanDays(dari, sampai > today ? today : sampai) > MAX_RANGE_DAYS)
    return `Rentang maksimal ${MAX_RANGE_DAYS} hari. Persempit tanggalnya, ya.`;
  return null;
}

export type AdRow = {
  meta_ad_id: string | null;
  nama_iklan: string | null;
  nama_campaign: string | null;
  spend: number;
  chat: number;
  closing: number;
  revenue: number;
  // Revenue dari closing ke-2 dst. per kontak (dashboard_ads_v3).
  revenue_ulang?: number;
};

export type AdMetrics = AdRow & {
  revenue_ulang: number;
  biayaPerChat: number | null;
  biayaPerClosing: number | null;
  roas: number | null;
};

export function withMetrics(row: AdRow): AdMetrics {
  const spend = Number(row.spend);
  const revenue = Number(row.revenue);
  return {
    ...row,
    spend,
    revenue,
    revenue_ulang: Number(row.revenue_ulang ?? 0),
    chat: Number(row.chat),
    closing: Number(row.closing),
    biayaPerChat: spend > 0 && row.chat > 0 ? spend / Number(row.chat) : null,
    biayaPerClosing: spend > 0 && row.closing > 0 ? spend / Number(row.closing) : null,
    roas: spend > 0 ? revenue / spend : null,
  };
}

export type Summary = {
  spend: number;
  chat: number;
  chatIklan: number;
  chatOrganik: number;
  closing: number;
  closingIklan: number;
  revenue: number;
  revenueIklan: number;
  biayaPerClosing: number | null;
  roas: number | null;
};

export function summarize(rows: AdMetrics[]): Summary {
  const iklan = rows.filter((r) => r.meta_ad_id);
  const organik = rows.find((r) => !r.meta_ad_id);
  const sum = (list: AdMetrics[], key: "spend" | "chat" | "closing" | "revenue") =>
    list.reduce((total, r) => total + r[key], 0);
  const spend = sum(iklan, "spend");
  const closingIklan = sum(iklan, "closing");
  const revenueIklan = sum(iklan, "revenue");
  return {
    spend,
    chat: sum(rows, "chat"),
    chatIklan: sum(iklan, "chat"),
    chatOrganik: organik?.chat ?? 0,
    closing: sum(rows, "closing"),
    closingIklan,
    revenue: sum(rows, "revenue"),
    revenueIklan,
    biayaPerClosing: spend > 0 && closingIklan > 0 ? spend / closingIklan : null,
    roas: spend > 0 ? revenueIklan / spend : null,
  };
}

// Iklan dengan biaya per chat termurah tetapi biaya per closing termahal:
// pesan utama produk ("chat murah belum tentu jadi penjualan").
export function cheapChatInsight(rows: AdMetrics[]) {
  const candidates = rows.filter((r) => r.meta_ad_id && r.biayaPerChat !== null);
  if (candidates.length < 2) return null;
  const cheapest = [...candidates].sort((a, b) => a.biayaPerChat! - b.biayaPerChat!)[0]!;
  const withClosing = candidates.filter((r) => r.biayaPerClosing !== null);
  const worstClosing = withClosing.sort((a, b) => b.biayaPerClosing! - a.biayaPerClosing!)[0];
  if (cheapest.closing === 0) return { ad: cheapest, kind: "tanpa-closing" as const };
  if (worstClosing && worstClosing.meta_ad_id === cheapest.meta_ad_id) return { ad: cheapest, kind: "closing-mahal" as const };
  return null;
}

// Revenue KPI: per tanggal order (default) atau per kohort lead (kontak yang
// masuk di periode, perilaku lama).
export type RevenueMode = "order" | "kohort";

export function parseRevenueMode(value: string | string[] | undefined): RevenueMode {
  return value === "kohort" ? "kohort" : "order";
}

export type OrderRow = {
  order_baru: number;
  order_ulang: number;
  revenue_baru: number;
  revenue_ulang: number;
  order_iklan: number;
  revenue_iklan: number;
};

export type OrderSummary = {
  order: number;
  orderBaru: number;
  orderUlang: number;
  revenue: number;
  revenueBaru: number;
  revenueUlang: number;
  orderIklan: number;
  revenueIklan: number;
};

// Baris dashboard_orders (bigint/numeric bisa datang sebagai string).
export function summarizeOrders(row: Partial<OrderRow> | null | undefined): OrderSummary {
  const n = (v: unknown) => Number(v ?? 0) || 0;
  const orderBaru = n(row?.order_baru);
  const orderUlang = n(row?.order_ulang);
  const revenueBaru = n(row?.revenue_baru);
  const revenueUlang = n(row?.revenue_ulang);
  return {
    order: orderBaru + orderUlang,
    orderBaru,
    orderUlang,
    revenue: revenueBaru + revenueUlang,
    revenueBaru,
    revenueUlang,
    orderIklan: n(row?.order_iklan),
    revenueIklan: n(row?.revenue_iklan),
  };
}
