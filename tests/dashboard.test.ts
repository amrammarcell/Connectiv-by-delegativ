import { describe, expect, it } from "vitest";
import {
  addDays,
  cheapChatInsight,
  dateRange,
  formatRangeLabel,
  isValidDate,
  parseRange,
  rangeParams,
  resolveRange,
  spanDays,
  summarize,
  validateCustomRange,
  withMetrics,
  type AdRow,
} from "@/lib/dashboard";
import { fetchInsights, parseInsight, syncRange } from "@/lib/meta-ads/sync";

const row = (over: Partial<AdRow>): AdRow => ({
  meta_ad_id: "1",
  nama_iklan: "Iklan",
  nama_campaign: null,
  spend: 0,
  chat: 0,
  closing: 0,
  revenue: 0,
  ...over,
});

describe("rentang tanggal", () => {
  const now = new Date("2026-11-18T07:00:00Z");
  it("7 hari, 30 hari, bulan ini (Asia/Jakarta)", () => {
    expect(dateRange("7", now)).toEqual({ dari: "2026-11-12", sampai: "2026-11-18" });
    expect(dateRange("30", now)).toEqual({ dari: "2026-10-20", sampai: "2026-11-18" });
    expect(dateRange("bulan", now)).toEqual({ dari: "2026-11-01", sampai: "2026-11-18" });
  });
  it("parameter tidak dikenal kembali ke 30 hari", () => {
    expect(parseRange("99")).toBe("30");
    expect(parseRange(undefined)).toBe("30");
    expect(parseRange("bulan")).toBe("bulan");
    expect(parseRange("toString")).toBe("30");
  });
  it("hari ini, kemarin, 90 hari, bulan lalu", () => {
    expect(dateRange("hari-ini", now)).toEqual({ dari: "2026-11-18", sampai: "2026-11-18" });
    expect(dateRange("kemarin", now)).toEqual({ dari: "2026-11-17", sampai: "2026-11-17" });
    expect(dateRange("90", now)).toEqual({ dari: "2026-08-21", sampai: "2026-11-18" });
    expect(dateRange("bulan-lalu", now)).toEqual({ dari: "2026-10-01", sampai: "2026-10-31" });
  });
  it("batas tengah malam WIB (UTC+7)", () => {
    // 16:59:59Z = 23:59:59 WIB tanggal 31 Des; 17:00Z = 00:00 WIB 1 Jan.
    const before = new Date("2026-12-31T16:59:59Z");
    const after = new Date("2026-12-31T17:00:00Z");
    expect(dateRange("hari-ini", before)).toEqual({ dari: "2026-12-31", sampai: "2026-12-31" });
    expect(dateRange("hari-ini", after)).toEqual({ dari: "2027-01-01", sampai: "2027-01-01" });
    expect(dateRange("kemarin", after)).toEqual({ dari: "2026-12-31", sampai: "2026-12-31" });
    expect(dateRange("bulan", after)).toEqual({ dari: "2027-01-01", sampai: "2027-01-01" });
    expect(dateRange("bulan-lalu", after)).toEqual({ dari: "2026-12-01", sampai: "2026-12-31" });
    expect(dateRange("bulan-lalu", before)).toEqual({ dari: "2026-11-01", sampai: "2026-11-30" });
  });
  it("bulan lalu di batas bulan: Maret → Februari (kabisat dan bukan)", () => {
    expect(dateRange("bulan-lalu", new Date("2028-03-01T00:00:00Z"))).toEqual({ dari: "2028-02-01", sampai: "2028-02-29" });
    expect(dateRange("bulan-lalu", new Date("2027-03-15T00:00:00Z"))).toEqual({ dari: "2027-02-01", sampai: "2027-02-28" });
    // 1 Maret 2027 00:30 WIB masih 28 Feb di UTC.
    expect(dateRange("kemarin", new Date("2027-02-28T17:30:00Z"))).toEqual({ dari: "2027-02-28", sampai: "2027-02-28" });
  });
});

describe("rentang kustom (URL)", () => {
  const now = new Date("2026-12-19T05:00:00Z"); // 19 Des 2026 12:00 WIB

  it("tanpa dari/sampai memakai preset", () => {
    expect(resolveRange({}, now)).toEqual({ preset: "30", dari: "2026-11-20", sampai: "2026-12-19", notice: null });
    expect(resolveRange({ rentang: "kemarin" }, now)).toMatchObject({ preset: "kemarin", dari: "2026-12-18" });
  });

  it("rentang valid dipakai apa adanya dan menang atas rentang", () => {
    expect(resolveRange({ rentang: "7", dari: "2026-11-01", sampai: "2026-11-30" }, now)).toEqual({
      preset: null,
      dari: "2026-11-01",
      sampai: "2026-11-30",
      notice: null,
    });
    expect(resolveRange({ dari: "2026-12-19", sampai: "2026-12-19" }, now)).toMatchObject({ preset: null, notice: null });
  });

  it("sampai kosong atau tidak ada berarti hari ini", () => {
    expect(resolveRange({ dari: "2026-12-01" }, now)).toMatchObject({ preset: null, dari: "2026-12-01", sampai: "2026-12-19" });
    expect(resolveRange({ dari: "2026-12-01", sampai: "" }, now)).toMatchObject({ sampai: "2026-12-19" });
  });

  it("tanggal akhir di masa depan dipotong ke hari ini (WIB)", () => {
    const r = resolveRange({ dari: "2026-12-01", sampai: "2027-01-31" }, now);
    expect(r).toMatchObject({ preset: null, dari: "2026-12-01", sampai: "2026-12-19" });
    expect(r.notice).toContain("hari ini");
    // 23:30 WIB 31 Des: "hari ini" masih 31 Des, 1 Jan dipotong.
    const late = new Date("2026-12-31T16:30:00Z");
    expect(resolveRange({ dari: "2026-12-01", sampai: "2027-01-01" }, late)).toMatchObject({ sampai: "2026-12-31" });
    // 00:30 WIB 1 Jan (masih 31 Des di UTC): 1 Jan sudah boleh.
    const early = new Date("2026-12-31T17:30:00Z");
    expect(resolveRange({ dari: "2027-01-01", sampai: "2027-01-01" }, early)).toMatchObject({ preset: null, notice: null });
  });

  it("rentang lebih dari 366 hari dipotong dengan pesan", () => {
    const r = resolveRange({ dari: "2024-01-01", sampai: "2026-06-30" }, now);
    expect(r).toMatchObject({ preset: null, dari: "2025-06-30", sampai: "2026-06-30" });
    expect(spanDays(r.dari, r.sampai)).toBe(366);
    expect(r.notice).toContain("366 hari");
    // Tepat 366 hari (tahun kabisat penuh) lolos tanpa pesan.
    expect(resolveRange({ dari: "2024-01-01", sampai: "2024-12-31" }, now)).toMatchObject({ dari: "2024-01-01", notice: null });
  });

  it("parameter tidak valid kembali ke 30 hari dengan pesan", () => {
    for (const q of [
      { dari: "kemarin", sampai: "2026-11-30" },
      { dari: "2026-02-30", sampai: "2026-03-05" },
      { dari: "2026-13-01" },
      { dari: "2026-11-1", sampai: "2026-11-30" },
      { sampai: "2026-11-30" },
      { dari: ["2026-11-01", "2026-11-02"], sampai: "2026-11-30" },
      { dari: "2026-11-30", sampai: "2026-11-01" },
      { dari: "2027-01-05", sampai: "2027-01-10" },
      { dari: "1999-12-31", sampai: "2000-01-05" },
    ]) {
      const r = resolveRange(q, now);
      expect(r, JSON.stringify(q)).toMatchObject({ preset: "30", dari: "2026-11-20", sampai: "2026-12-19" });
      expect(r.notice, JSON.stringify(q)).toContain("30 hari");
    }
  });

  it("parameter URL untuk link dan form", () => {
    expect(rangeParams({ preset: "bulan", dari: "x", sampai: "y" })).toEqual({ rentang: "bulan" });
    expect(rangeParams({ preset: null, dari: "2026-11-01", sampai: "2026-11-30" })).toEqual({ dari: "2026-11-01", sampai: "2026-11-30" });
  });

  it("label rentang aktif", () => {
    expect(formatRangeLabel("2026-11-01", "2026-11-30")).toBe("1–30 Nov 2026");
    expect(formatRangeLabel("2026-12-19", "2026-12-19")).toBe("19 Des 2026");
    expect(formatRangeLabel("2026-10-28", "2026-11-03")).toBe("28 Okt – 3 Nov 2026");
    expect(formatRangeLabel("2025-12-28", "2026-01-03")).toBe("28 Des 2025 – 3 Jan 2026");
    expect(formatRangeLabel("2026-08-01", "2026-08-17")).toBe("1–17 Agu 2026");
  });

  it("validasi isian picker", () => {
    const today = "2026-12-19";
    expect(validateCustomRange("2026-11-01", "2026-11-30", today)).toBeNull();
    expect(validateCustomRange("", "2026-11-30", today)).toMatch(/Isi tanggal/);
    expect(validateCustomRange("2026-11-30", "2026-11-01", today)).toMatch(/sebelum tanggal mulai/);
    expect(validateCustomRange("2026-12-20", "2026-12-25", today)).toMatch(/setelah hari ini/);
    expect(validateCustomRange("2024-01-01", "2026-01-01", today)).toMatch(/maksimal 366/);
    // Tanggal akhir di masa depan boleh (dipotong server) selama rentangnya masuk batas.
    expect(validateCustomRange("2026-12-01", "2026-12-31", today)).toBeNull();
  });

  it("aritmetika tanggal melewati akhir bulan dan tahun", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(spanDays("2026-11-01", "2026-11-30")).toBe(30);
    expect(isValidDate("2028-02-29")).toBe(true);
    expect(isValidDate("2027-02-29")).toBe(false);
  });
});

describe("metrik iklan", () => {
  it("biaya per chat, biaya per closing, ROAS", () => {
    expect(withMetrics(row({ spend: 3_100_000, chat: 141, closing: 24, revenue: 38_400_000 }))).toMatchObject({
      biayaPerChat: 3_100_000 / 141,
      biayaPerClosing: 3_100_000 / 24,
      roas: 38_400_000 / 3_100_000,
    });
  });

  it("tanpa spend atau tanpa closing → null, bukan nol atau tak hingga", () => {
    expect(withMetrics(row({ spend: 0, chat: 5, closing: 1, revenue: 100 }))).toMatchObject({
      biayaPerChat: null,
      biayaPerClosing: null,
      roas: null,
    });
    expect(withMetrics(row({ spend: 1000, chat: 5, closing: 0 })).biayaPerClosing).toBeNull();
  });

  it("ringkasan memisahkan iklan dan organik", () => {
    const s = summarize(
      [
        row({ meta_ad_id: "a", spend: 1000, chat: 10, closing: 2, revenue: 5000 }),
        row({ meta_ad_id: "b", spend: 1000, chat: 20, closing: 0, revenue: 0 }),
        row({ meta_ad_id: null, chat: 7, closing: 1, revenue: 900 }),
      ].map(withMetrics),
    );
    expect(s).toMatchObject({ spend: 2000, chat: 37, chatIklan: 30, chatOrganik: 7, closing: 3, closingIklan: 2, revenue: 5900 });
    expect(s.biayaPerClosing).toBe(1000);
    expect(s.roas).toBe(2.5);
  });

  it("insight chat murah: iklan dengan biaya per chat termurah tapi closing termahal", () => {
    const rows = [
      row({ meta_ad_id: "a", nama_iklan: "Bundling", spend: 3_100_000, chat: 141, closing: 24 }),
      row({ meta_ad_id: "b", nama_iklan: "Ongkir", spend: 2_200_000, chat: 120, closing: 2 }),
    ].map(withMetrics);
    expect(cheapChatInsight(rows)).toMatchObject({ kind: "closing-mahal", ad: { nama_iklan: "Ongkir" } });
    expect(cheapChatInsight(rows.slice(0, 1))).toBeNull();
  });
});

describe("Meta Ads insights", () => {
  it("parseInsight membaca spend, klik, dan percakapan dimulai", () => {
    expect(
      parseInsight({
        ad_id: "120200000000000001",
        ad_name: "Promo Bundling",
        campaign_name: "Ramadhan",
        date_start: "2026-11-17",
        spend: "125000.50",
        impressions: "10000",
        clicks: "321",
        actions: [
          { action_type: "link_click", value: "300" },
          { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "42" },
        ],
      }),
    ).toEqual({
      metaAdId: "120200000000000001",
      namaIklan: "Promo Bundling",
      namaAdset: null,
      namaCampaign: "Ramadhan",
      tanggal: "2026-11-17",
      spend: 125000.5,
      impressions: 10000,
      klik: 321,
      percakapanDimulai: 42,
    });
  });

  it("syncRange menarik ulang 3 hari terakhir", () => {
    expect(syncRange(new Date("2026-11-18T07:00:00Z"))).toEqual({ since: "2026-11-15", until: "2026-11-18" });
  });

  it("fetchInsights mengikuti paging dan melempar error Meta", async () => {
    const pages: Record<string, unknown> = {
      first: { data: [{ ad_id: "1", date_start: "2026-11-17" }], paging: { next: "https://graph.facebook.com/next" } },
      "https://graph.facebook.com/next": { data: [{ ad_id: "2", date_start: "2026-11-17" }] },
    };
    const fetchFn = async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (url.includes("/insights?") ? pages.first : pages[url]),
    });
    const rows = await fetchInsights("act_1", "token", { since: "2026-11-15", until: "2026-11-18" }, { graphVersion: "v27.0", fetchFn });
    expect(rows.map((r) => r.ad_id)).toEqual(["1", "2"]);

    const failing = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: "Invalid token", code: 190 } }) });
    await expect(
      fetchInsights("act_1", "token", { since: "a", until: "b" }, { graphVersion: "v27.0", fetchFn: failing }),
    ).rejects.toThrow(/Invalid token/);
  });
});
