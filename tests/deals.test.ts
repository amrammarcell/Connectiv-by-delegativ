import { describe, expect, it } from "vitest";
import { parseRevenueMode, summarizeOrders, withMetrics } from "@/lib/dashboard";
import {
  canCancelDeal,
  canCorrectDeal,
  customerBadgeLabel,
  describeRevision,
  latestDealByContact,
  orderKinds,
  type Deal,
  type DealActor,
  type DealRevision,
} from "@/lib/deals";

const base: Deal = {
  id: "x",
  contact_id: "a",
  status: "closing",
  nilai: 100,
  alasan_lost: null,
  catatan: null,
  oleh_user: "cs1",
  pada: "2026-11-01T00:00:00Z",
};

describe("baru vs ulang", () => {
  it("closing pertama yang tidak dibatalkan per kontak = baru, sesudahnya ulang", () => {
    const kinds = orderKinds([
      { ...base, id: "3", pada: "2026-11-03T00:00:00Z" },
      { ...base, id: "1", pada: "2026-11-01T00:00:00Z", dibatalkan_pada: "2026-11-02T00:00:00Z" },
      { ...base, id: "2", pada: "2026-11-02T00:00:00Z" },
      { ...base, id: "4", status: "lost", pada: "2026-10-01T00:00:00Z" },
      { ...base, id: "5", contact_id: "b", pada: "2026-11-05T00:00:00Z" },
    ]);
    expect(kinds).toEqual({ "2": "baru", "3": "ulang", "5": "baru" });
  });

  it("waktu sama: urut id (sama dengan SQL)", () => {
    expect(orderKinds([{ ...base, id: "b" }, { ...base, id: "a" }])).toEqual({ a: "baru", b: "ulang" });
  });

  it("deal terbaru per kontak mengabaikan deal dibatalkan", () => {
    const latest = latestDealByContact([
      { ...base, id: "1", pada: "2026-11-01T00:00:00Z" },
      { ...base, id: "2", pada: "2026-11-02T00:00:00Z", dibatalkan_pada: "2026-11-03T00:00:00Z" },
    ]);
    expect(latest.a?.id).toBe("1");
  });
});

describe("hak koreksi dan pembatalan", () => {
  const now = Date.parse("2026-11-01T20:00:00Z");
  const actor = (peran: DealActor["peran"], userId = "cs1", isSuperAdmin = false): DealActor => ({ userId, peran, isSuperAdmin });

  it("Owner, Supervisor, Super Admin: kapan saja; CS pencatat: 24 jam", () => {
    const old = { ...base, pada: "2026-10-01T00:00:00Z" };
    expect(canCorrectDeal(old, actor("owner", "o"), now)).toBe(true);
    expect(canCorrectDeal(old, actor("supervisor", "s"), now)).toBe(true);
    expect(canCorrectDeal(old, actor(null, "sa", true), now)).toBe(true);
    expect(canCorrectDeal(base, actor("cs"), now)).toBe(true);
    expect(canCorrectDeal(old, actor("cs"), now)).toBe(false);
    expect(canCorrectDeal(base, actor("cs", "cs2"), now)).toBe(false);
    expect(canCorrectDeal({ ...base, pada: "2026-10-31T20:00:00Z" }, actor("cs"), now)).toBe(true);
    expect(canCorrectDeal({ ...base, pada: "2026-10-31T19:59:59Z" }, actor("cs"), now)).toBe(false);
  });

  it("deal dibatalkan tidak bisa dikoreksi atau dibatalkan lagi; CS tidak bisa membatalkan", () => {
    const cancelled = { ...base, dibatalkan_pada: "2026-11-01T10:00:00Z" };
    expect(canCorrectDeal(cancelled, actor("owner", "o"), now)).toBe(false);
    expect(canCancelDeal(cancelled, actor("owner", "o"))).toBe(false);
    expect(canCancelDeal(base, actor("supervisor", "s"))).toBe(true);
    expect(canCancelDeal(base, actor(null, "sa", true))).toBe(true);
    expect(canCancelDeal(base, actor("cs"))).toBe(false);
  });
});

describe("label", () => {
  it("badge pelanggan lama", () => {
    expect(customerBadgeLabel(0, 0)).toBeNull();
    expect(customerBadgeLabel(null, null)).toBeNull();
    expect(customerBadgeLabel(2, 1_250_000)).toBe("Pelanggan lama · 2x order · Rp 1.250.000");
  });

  it("ringkasan revisi", () => {
    const r: DealRevision = {
      id: "r",
      deal_id: "x",
      oleh_user: null,
      pada: "2026-11-01T00:00:00Z",
      nilai_lama: 100_000,
      nilai_baru: 150_000,
      alasan_lost_lama: null,
      alasan_lost_baru: null,
      catatan_lama: null,
      catatan_baru: "lunas",
      alasan_koreksi: "salah ketik",
    };
    expect(describeRevision(r)).toEqual(["Nilai Rp 100.000 → Rp 150.000", "Catatan diubah"]);
    expect(describeRevision({ ...r, nilai_lama: null, nilai_baru: null, alasan_lost_lama: "harga", alasan_lost_baru: "kompetitor", catatan_baru: null })).toEqual([
      "Alasan Harga tidak cocok → Memilih kompetitor",
    ]);
  });
});

describe("dashboard per tanggal order", () => {
  it("mode revenue default per tanggal order", () => {
    expect(parseRevenueMode(undefined)).toBe("order");
    expect(parseRevenueMode("kohort")).toBe("kohort");
    expect(parseRevenueMode(["kohort"])).toBe("order");
  });

  it("ringkasan order baru vs ulang (angka bisa string dari Postgres)", () => {
    expect(
      summarizeOrders({ order_baru: 1, order_ulang: 2, revenue_baru: "300000" as unknown as number, revenue_ulang: 250_000, order_iklan: 1, revenue_iklan: 200_000 }),
    ).toEqual({
      order: 3,
      orderBaru: 1,
      orderUlang: 2,
      revenue: 550_000,
      revenueBaru: 300_000,
      revenueUlang: 250_000,
      orderIklan: 1,
      revenueIklan: 200_000,
    });
    expect(summarizeOrders(undefined).order).toBe(0);
  });

  it("revenue_ulang ikut di metrik iklan", () => {
    const row = { meta_ad_id: "1", nama_iklan: null, nama_campaign: null, spend: 0, chat: 1, closing: 1, revenue: 10 };
    expect(withMetrics(row).revenue_ulang).toBe(0);
    expect(withMetrics({ ...row, revenue_ulang: "5" as unknown as number }).revenue_ulang).toBe(5);
  });
});
