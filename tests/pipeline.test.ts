import { describe, expect, it } from "vitest";
import {
  applyThreadChange,
  cardForThread,
  cardsForStage,
  chunk,
  compareCards,
  cursorFrom,
  cursorsFromInitial,
  DEFAULT_FILTERS,
  filterArgs,
  matchesFilters,
  mergeCards,
  shiftCount,
  sortKey,
  toPipelineContact,
  toPipelineCounts,
  type PipelineContact,
} from "@/lib/pipeline";

function card(id: string, stage: string, urut: string, extra: Partial<PipelineContact> = {}): PipelineContact {
  return {
    id,
    workspace_id: "ws",
    nama: id,
    nomor_hp: "6281200000000",
    assigned_to: null,
    stage_id: stage,
    sumber: "organik",
    ad_id: null,
    referral_headline: null,
    pesan_terakhir_pada: urut,
    pesan_terakhir_cuplikan: null,
    arah_pesan_terakhir: null,
    menunggu_balasan_sejak: null,
    wa_number_id_terakhir: null,
    jumlah_closing: 0,
    total_closing: 0,
    urut,
    threads: [{ id, wa_number_id: null, assigned_to: null, stage_id: stage }],
    ...extra,
  };
}

// Kartu pelanggan dengan beberapa thread; thread pertama = utama.
function customer(id: string, stage: string, others: { id: string; stage: string }[]): PipelineContact {
  return card(id, stage, "2026-12-01T10:00:00Z", {
    threads: [
      { id, wa_number_id: "n-" + id, assigned_to: null, stage_id: stage },
      ...others.map((o) => ({ id: o.id, wa_number_id: "n-" + o.id, assigned_to: null, stage_id: o.stage })),
    ],
  });
}

describe("filterArgs", () => {
  it("default: sembunyikan riwayat, tanpa filter CS/nomor", () => {
    expect(filterArgs(DEFAULT_FILTERS)).toEqual({ p_tanpa_riwayat: true, p_cs: null, p_wa_number: null });
  });
  it("riwayat ditampilkan dan filter terisi", () => {
    expect(filterArgs({ riwayat: true, cs: "u1", nomor: "n1" })).toEqual({ p_tanpa_riwayat: false, p_cs: "u1", p_wa_number: "n1" });
  });
});

describe("compareCards / cardsForStage", () => {
  it("terbaru dulu, id menurun sebagai pemutus seri", () => {
    const t = "2026-12-01T10:00:00.123456+00:00";
    const rows = [card("a", "s1", t), card("c", "s1", "2026-12-01T11:00:00+00:00"), card("b", "s1", t), card("x", "s2", t)];
    expect(cardsForStage(rows, "s1").map((c) => c.id)).toEqual(["c", "b", "a"]);
    expect(compareCards(rows[0]!, rows[2]!)).toBeGreaterThan(0);
  });
});

describe("cursorFrom / cursorsFromInitial", () => {
  it("kursor = kartu terakhir bila halaman penuh, urut apa adanya (mikrodetik)", () => {
    const rows = [card("b", "s", "2026-12-01T10:00:00.654321+00:00"), card("a", "s", "2026-12-01T09:00:00.123456+00:00")];
    expect(cursorFrom(rows, 2)).toEqual({ waktu: "2026-12-01T09:00:00.123456+00:00", id: "a" });
    expect(cursorFrom(rows, 3)).toBeNull();
  });
  it("per stage dari muatan awal", () => {
    const rows = [card("a", "s1", "2026-12-01T10:00:00Z"), card("b", "s1", "2026-12-01T09:00:00Z"), card("c", "s2", "2026-12-01T09:00:00Z")];
    expect(cursorsFromInitial(["s1", "s2", "s3"], rows, 2)).toEqual({
      s1: { waktu: "2026-12-01T09:00:00Z", id: "b" },
      s2: null,
      s3: null,
    });
  });
});

describe("mergeCards", () => {
  it("menambah kartu baru dan mengganti kartu dengan id sama", () => {
    const current = [card("a", "s1", "2026-12-01T10:00:00Z"), card("b", "s1", "2026-12-01T09:00:00Z")];
    const merged = mergeCards(current, [card("b", "s2", "2026-12-01T12:00:00Z"), card("c", "s1", "2026-12-01T08:00:00Z")]);
    expect(merged.map((c) => c.id).sort()).toEqual(["a", "b", "c"]);
    expect(merged.find((c) => c.id === "b")!.stage_id).toBe("s2");
  });
  it("tanpa kartu baru: daftar yang sama", () => {
    const current = [card("a", "s1", "2026-12-01T10:00:00Z")];
    expect(mergeCards(current, [])).toBe(current);
  });
  it("thread utama pelanggan berganti: kartu lama pelanggan yang sama dibuang", () => {
    const current = [customer("a1", "s1", [{ id: "a2", stage: "s1" }]), card("b", "s1", "2026-12-01T09:00:00Z")];
    const merged = mergeCards(current, [customer("a2", "s3", [{ id: "a1", stage: "s1" }])]);
    expect(merged.map((c) => c.id).sort()).toEqual(["a2", "b"]);
  });
});

describe("cardForThread / applyThreadChange", () => {
  const c = customer("a1", "s2", [{ id: "a2", stage: "s1" }]);
  it("menemukan kartu dari thread utama atau thread lain", () => {
    expect(cardForThread([c], "a1")).toBe(c);
    expect(cardForThread([c], "a2")).toBe(c);
    expect(cardForThread([c], "x")).toBeUndefined();
  });
  it("thread lain: hanya chipnya yang berubah, kolom kartu tetap", () => {
    const next = applyThreadChange(c, "a2", { stage_id: "s3" });
    expect(next.stage_id).toBe("s2");
    expect(next.threads.find((t) => t.id === "a2")!.stage_id).toBe("s3");
  });
  it("thread utama: kolom kartu ikut berubah", () => {
    const next = applyThreadChange(c, "a1", { stage_id: "s3", assigned_to: "u1" });
    expect(next).toMatchObject({ stage_id: "s3", assigned_to: "u1" });
    expect(next.threads[0]).toMatchObject({ stage_id: "s3", assigned_to: "u1" });
  });
});

describe("sortKey", () => {
  it("stage normal: pesan terakhir, lalu dibuat_pada", () => {
    expect(sortKey({ pesan_terakhir_pada: "2026-12-01T10:00:00Z" }, false, "2026-12-02T10:00:00Z")).toBe("2026-12-01T10:00:00Z");
    expect(sortKey({ pesan_terakhir_pada: null, dibuat_pada: "2026-11-01T10:00:00Z" }, false)).toBe("2026-11-01T10:00:00Z");
  });
  it("Closing/Lost: yang terbaru dari pesan terakhir dan deal", () => {
    expect(sortKey({ pesan_terakhir_pada: "2026-12-01T10:00:00Z" }, true, "2026-12-02T10:00:00Z")).toBe("2026-12-02T10:00:00Z");
    expect(sortKey({ pesan_terakhir_pada: "2026-12-03T10:00:00Z" }, true, "2026-12-02T10:00:00Z")).toBe("2026-12-03T10:00:00Z");
    expect(sortKey({ pesan_terakhir_pada: "2026-12-03T10:00:00Z" }, true)).toBe("2026-12-03T10:00:00Z");
  });
});

describe("matchesFilters", () => {
  const c = { assigned_to: "u1", wa_number_id_terakhir: "n1" };
  it("tanpa filter: selalu lolos", () => expect(matchesFilters(c, DEFAULT_FILTERS)).toBe(true));
  it("CS dan nomor", () => {
    expect(matchesFilters(c, { ...DEFAULT_FILTERS, cs: "u1", nomor: "n1" })).toBe(true);
    expect(matchesFilters(c, { ...DEFAULT_FILTERS, cs: "u2" })).toBe(false);
    expect(matchesFilters(c, { ...DEFAULT_FILTERS, nomor: "n2" })).toBe(false);
  });
});

describe("shiftCount", () => {
  it("asal -1, tujuan +1, tidak di bawah nol", () => {
    const counts = { a: { total: 1, riwayat: 5, nilai: 0 }, b: { total: 0, riwayat: 0, nilai: 0 } };
    expect(shiftCount(counts, "a", "b")).toEqual({ a: { total: 0, riwayat: 5, nilai: 0 }, b: { total: 1, riwayat: 0, nilai: 0 } });
    expect(shiftCount({ a: { total: 0, riwayat: 0, nilai: 0 } }, "a", "x").a!.total).toBe(0);
    expect(shiftCount(counts, null, "b").b!.total).toBe(1);
  });
});

describe("konversi baris RPC", () => {
  it("toPipelineCounts: angka (bigint/numeric bisa berupa string)", () => {
    expect(toPipelineCounts([{ stage_id: "s", total: "3" as unknown as number, riwayat: 2, nilai: "150000" as unknown as number }])).toEqual({
      s: { total: 3, riwayat: 2, nilai: 150000 },
    });
  });
  it("toPipelineContact: sumber/arah dipersempit", () => {
    const row = { ...card("a", "s", "2026-12-01T10:00:00Z"), sumber: "lain", arah_pesan_terakhir: "aneh" };
    const c = toPipelineContact(row);
    expect(c.sumber).toBe("organik");
    expect(c.arah_pesan_terakhir).toBeNull();
    expect(toPipelineContact({ ...row, sumber: "ctwa", arah_pesan_terakhir: "masuk" }).sumber).toBe("ctwa");
  });
  it("toPipelineContact: threads dari SQL, atau satu thread (fungsi lama tanpa threads)", () => {
    const { threads: _ignored, ...base } = card("a", "s", "2026-12-01T10:00:00Z", { wa_number_id_terakhir: "n1" });
    void _ignored;
    expect(toPipelineContact(base).threads).toEqual([{ id: "a", wa_number_id: "n1", assigned_to: null, stage_id: "s" }]);
    const json = [
      { id: "a", wa_number_id: "n1", assigned_to: null, stage_id: "s" },
      { id: "b", wa_number_id: "n2", assigned_to: "u", stage_id: "t" },
    ];
    expect(toPipelineContact({ ...base, threads: json }).threads).toEqual(json);
  });
});

describe("chunk", () => {
  it("membagi rata dengan sisa", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});
