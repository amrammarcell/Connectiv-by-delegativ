// Closing dan Lost (PRD F7). Urutan alasan mengikuti PRD.

export const ALASAN_LOST = [
  "harga",
  "tidak_membalas",
  "tidak_sesuai",
  "kompetitor",
  "hanya_bertanya",
  "lainnya",
] as const;
export type AlasanLost = (typeof ALASAN_LOST)[number];

export const ALASAN_LABEL: Record<AlasanLost, string> = {
  harga: "Harga tidak cocok",
  tidak_membalas: "Tidak membalas / menghilang",
  tidak_sesuai: "Produk tidak sesuai kebutuhan",
  kompetitor: "Memilih kompetitor",
  hanya_bertanya: "Hanya bertanya-tanya",
  lainnya: "Lainnya",
};

export type DealStatus = "closing" | "lost";

export type Deal = {
  id: string;
  contact_id: string;
  status: DealStatus;
  nilai: number | null;
  alasan_lost: AlasanLost | null;
  catatan: string | null;
  oleh_user: string | null;
  pada: string;
  // Koreksi / pembatalan (opsional supaya data lama dan payload Realtime tetap cocok).
  dibatalkan_pada?: string | null;
  dibatalkan_oleh?: string | null;
  alasan_batal?: string | null;
  dikoreksi_pada?: string | null;
};

export const DEAL_COLUMNS =
  "id, contact_id, status, nilai, alasan_lost, catatan, oleh_user, pada, dibatalkan_pada, dibatalkan_oleh, alasan_batal, dikoreksi_pada" as const;

export type DealRevision = {
  id: string;
  deal_id: string;
  oleh_user: string | null;
  pada: string;
  nilai_lama: number | null;
  nilai_baru: number | null;
  alasan_lost_lama: AlasanLost | null;
  alasan_lost_baru: AlasanLost | null;
  catatan_lama: string | null;
  catatan_baru: string | null;
  alasan_koreksi: string;
};

export const DEAL_REVISION_COLUMNS =
  "id, deal_id, oleh_user, pada, nilai_lama, nilai_baru, alasan_lost_lama, alasan_lost_baru, catatan_lama, catatan_baru, alasan_koreksi" as const;

export function formatRupiah(value: number): string {
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
}

// "1.250.000" / "Rp 1.250.000" → 1250000; selain angka diabaikan.
export function parseRupiah(input: string): number | null {
  const digits = input.replace(/\D/g, "");
  if (!digits) return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

// Deal terbaru per kontak (deal yang dibatalkan diabaikan).
export function latestDealByContact(deals: Deal[]): Record<string, Deal> {
  const result: Record<string, Deal> = {};
  for (const d of deals) {
    if (d.dibatalkan_pada) continue;
    const current = result[d.contact_id];
    if (!current || current.pada < d.pada) result[d.contact_id] = d;
  }
  return result;
}

// Baru vs ulang: closing pertama yang tidak dibatalkan per kontak (urut pada,
// lalu id) = baru, sesudahnya = ulang. Sama dengan aturan di SQL.
export type OrderKind = "baru" | "ulang";

export function orderKinds(deals: Pick<Deal, "id" | "contact_id" | "status" | "pada" | "dibatalkan_pada">[]): Record<string, OrderKind> {
  const closings = deals
    .filter((d) => d.status === "closing" && !d.dibatalkan_pada)
    .sort((a, b) => (a.pada === b.pada ? (a.id < b.id ? -1 : 1) : a.pada < b.pada ? -1 : 1));
  const seen = new Set<string>();
  const result: Record<string, OrderKind> = {};
  for (const d of closings) {
    result[d.id] = seen.has(d.contact_id) ? "ulang" : "baru";
    seen.add(d.contact_id);
  }
  return result;
}

// Hak koreksi/pembatalan; aturan yang sama dijaga lagi oleh correct_deal dan
// cancel_deal di database. Di sini hanya untuk menampilkan tombol.
export type DealActor = { userId: string; peran: "owner" | "supervisor" | "cs" | null; isSuperAdmin: boolean };

export const CS_CORRECTION_WINDOW_MS = 24 * 60 * 60 * 1000;

export function canCorrectDeal(deal: Pick<Deal, "oleh_user" | "pada" | "dibatalkan_pada">, actor: DealActor, now: number = Date.now()): boolean {
  if (deal.dibatalkan_pada) return false;
  if (actor.isSuperAdmin || actor.peran === "owner" || actor.peran === "supervisor") return true;
  return actor.peran === "cs" && deal.oleh_user === actor.userId && now - Date.parse(deal.pada) <= CS_CORRECTION_WINDOW_MS;
}

export function canCancelDeal(deal: Pick<Deal, "dibatalkan_pada">, actor: DealActor): boolean {
  return !deal.dibatalkan_pada && (actor.isSuperAdmin || actor.peran === "owner" || actor.peran === "supervisor");
}

// Badge pelanggan lama dari agregat kontak (jumlah_closing, total_closing).
export function customerBadgeLabel(jumlah: number | null | undefined, total: number | null | undefined): string | null {
  if (!jumlah || jumlah < 1) return null;
  return `Pelanggan lama · ${jumlah}x order · ${formatRupiah(Number(total ?? 0))}`;
}

// Ringkasan satu revisi untuk riwayat koreksi.
export function describeRevision(r: DealRevision): string[] {
  const changes: string[] = [];
  if (r.nilai_lama !== r.nilai_baru) {
    changes.push(`Nilai ${r.nilai_lama != null ? formatRupiah(r.nilai_lama) : "—"} → ${r.nilai_baru != null ? formatRupiah(r.nilai_baru) : "—"}`);
  }
  if (r.alasan_lost_lama !== r.alasan_lost_baru) {
    changes.push(
      `Alasan ${r.alasan_lost_lama ? ALASAN_LABEL[r.alasan_lost_lama] : "—"} → ${r.alasan_lost_baru ? ALASAN_LABEL[r.alasan_lost_baru] : "—"}`,
    );
  }
  if ((r.catatan_lama ?? "") !== (r.catatan_baru ?? "")) changes.push("Catatan diubah");
  return changes;
}
