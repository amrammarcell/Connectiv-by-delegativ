import { describe, expect, it } from "vitest";
import {
  ALL_NUMBERS,
  NUMBER_PALETTE,
  defaultNumberTab,
  initialNumberTab,
  numberChangeIndexes,
  numberColor,
  numberComparison,
  numbersOwnedByOthers,
  toNumberCounts,
  withNumberColors,
} from "@/lib/wa-numbers";

const raw = (id: string, tersambung: string, cs: string | null = null) => ({
  id,
  label: `Nomor ${id}`,
  cs_pemilik: cs,
  tersambung_pada: tersambung,
});

// Luminans relatif WCAG untuk menguji kontras palet.
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe("warna nomor", () => {
  it("urut menurut waktu tersambung, warna mengikuti urutan", () => {
    const list = withNumberColors([raw("c", "2026-03-01"), raw("a", "2026-01-01"), raw("b", "2026-02-01")]);
    expect(list.map((n) => [n.id, n.color])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 2],
    ]);
  });

  it("deterministik terlepas dari urutan masukan, id memutus seri", () => {
    const input = [raw("y", "2026-01-01"), raw("x", "2026-01-01"), raw("z", "2025-12-31")];
    const a = withNumberColors(input);
    const b = withNumberColors([...input].reverse());
    expect(a).toEqual(b);
    expect(a.map((n) => n.id)).toEqual(["z", "x", "y"]);
  });

  it("nomor baru tidak menggeser warna nomor lama", () => {
    const before = withNumberColors([raw("a", "2026-01-01"), raw("b", "2026-02-01")]);
    const after = withNumberColors([raw("a", "2026-01-01"), raw("b", "2026-02-01"), raw("c", "2026-05-01")]);
    expect(after.slice(0, 2)).toEqual(before);
  });

  it("berputar setelah palet habis", () => {
    const many = Array.from({ length: NUMBER_PALETTE.length + 2 }, (_, i) => raw(`n${String(i).padStart(2, "0")}`, `2026-01-${String(i + 1).padStart(2, "0")}`));
    const list = withNumberColors(many);
    expect(list.at(-1)!.color).toBe(1);
    expect(numberColor(NUMBER_PALETTE.length)).toBe(NUMBER_PALETTE[0]);
    expect(numberColor(-1)).toBe(NUMBER_PALETTE.at(-1));
  });

  it("teks badge kontras ≥ 4.5:1 terhadap latarnya dan terhadap putih", () => {
    for (const c of NUMBER_PALETTE) {
      expect(contrast(c.text, c.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.text, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("tab nomor default", () => {
  const numbers = [
    { id: "n1", csPemilik: "cs-a" },
    { id: "n2", csPemilik: "cs-b" },
    { id: "n3", csPemilik: "cs-b" },
    { id: "n4", csPemilik: null },
  ];

  it("Owner/Supervisor → semua nomor", () => {
    expect(defaultNumberTab("owner", "cs-a", numbers)).toBe("");
    expect(defaultNumberTab("supervisor", "cs-a", numbers)).toBe("");
    expect(defaultNumberTab(null, "cs-a", numbers)).toBe("");
  });

  it("CS dengan satu nomor → nomornya; beberapa/tidak ada → semua", () => {
    expect(defaultNumberTab("cs", "cs-a", numbers)).toBe("n1");
    expect(defaultNumberTab("cs", "cs-b", numbers)).toBe("");
    expect(defaultNumberTab("cs", "cs-c", numbers)).toBe("");
  });

  it("pilihan tersimpan menang jika masih valid", () => {
    expect(initialNumberTab("n2", "cs", "cs-a", numbers)).toBe("n2");
    expect(initialNumberTab(ALL_NUMBERS, "cs", "cs-a", numbers)).toBe("");
    // nomor sudah dihapus / nilai rusak → default
    expect(initialNumberTab("hilang", "cs", "cs-a", numbers)).toBe("n1");
    expect(initialNumberTab(null, "owner", "x", numbers)).toBe("");
  });
});

describe("jumlah per nomor", () => {
  it("menjumlahkan belum dibaca, termasuk kontak tanpa nomor ke total", () => {
    expect(
      toNumberCounts([
        { wa_number_id: "n1", belum_dibaca: 2 },
        { wa_number_id: "n2", belum_dibaca: 0 },
        { wa_number_id: null, belum_dibaca: 1 },
      ]),
    ).toEqual({ "": 3, n1: 2, n2: 0 });
  });
});

describe("divider pergantian nomor", () => {
  it("kosong jika hanya satu nomor", () => {
    expect([...numberChangeIndexes([{ wa_number_id: "a" }, { wa_number_id: null }, { wa_number_id: "a" }])]).toEqual([]);
  });

  it("menandai pesan pertama dan setiap pergantian; pesan tanpa nomor dilewati", () => {
    const idx = numberChangeIndexes([
      { wa_number_id: null },
      { wa_number_id: "a" },
      { wa_number_id: "a" },
      { wa_number_id: "b" },
      { wa_number_id: null },
      { wa_number_id: "b" },
      { wa_number_id: "a" },
    ]);
    expect([...idx]).toEqual([1, 3, 6]);
  });
});

describe("pelanggan sama, nomor berbeda", () => {
  const numbers = withNumberColors([raw("n1", "2026-01-01", "cs-a"), raw("n2", "2026-02-01", "cs-b"), raw("n3", "2026-03-01")]);

  it("hanya nomor milik CS lain yang pernah dihubungi", () => {
    expect(numbersOwnedByOthers(["n1", "n2", "n3"], numbers, "cs-a").map((n) => n.id)).toEqual(["n2"]);
    expect(numbersOwnedByOthers(["n1"], numbers, "cs-a")).toEqual([]);
    expect(numbersOwnedByOthers(["n1", "n2"], numbers, null).map((n) => n.id)).toEqual(["n1", "n2"]);
  });
});

describe("perbandingan nomor di dashboard", () => {
  const numbers = withNumberColors([raw("n1", "2026-01-01", "cs-a"), raw("n2", "2026-02-01", "cs-b")]);

  it("semua nomor tampil berurutan; data tanpa nomor jadi satu baris", () => {
    const rows = numberComparison(numbers, [
      { wa_number_id: "n2", chat: 4, closing: 1, revenue: 500000, respon_total: 3, median_menit: 7.5 },
      { wa_number_id: null, chat: 2, closing: 0, revenue: 0, respon_total: 0, median_menit: null },
      { wa_number_id: "dihapus", chat: 1, closing: 1, revenue: 100, respon_total: 1, median_menit: 2 },
    ]);
    expect(rows.map((r) => [r.number?.id ?? null, r.chat, r.closing, r.revenue, r.medianMenit])).toEqual([
      ["n1", 0, 0, 0, null],
      ["n2", 4, 1, 500000, 7.5],
      [null, 3, 1, 100, null],
    ]);
  });

  it("tanpa data tanpa-nomor, tidak ada baris tambahan", () => {
    expect(numberComparison(numbers, [])).toHaveLength(2);
  });
});
