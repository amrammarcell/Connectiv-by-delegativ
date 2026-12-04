import { describe, expect, it } from "vitest";
import {
  MAX_NORMAL_STAGES,
  canAddStage,
  canDeleteStage,
  entryStage,
  moveTargets,
  nextEntryStageAfterDelete,
  stageSqlError,
  validateStageName,
  type StageLike,
} from "@/lib/stages";

const defaults: StageLike[] = [
  { id: "lost", nama: "Lost", urutan: 6, tipe: "lost" },
  { id: "baru", nama: "Baru", urutan: 1, tipe: "normal" },
  { id: "dihubungi", nama: "Dihubungi", urutan: 2, tipe: "normal" },
  { id: "tertarik", nama: "Tertarik", urutan: 3, tipe: "normal" },
  { id: "negosiasi", nama: "Negosiasi", urutan: 4, tipe: "normal" },
  { id: "closing", nama: "Closing", urutan: 5, tipe: "closing" },
];
const byId = (id: string) => defaults.find((s) => s.id === id)!;

describe("validateStageName", () => {
  it("memangkas spasi dan menerima nama baru", () => {
    expect(validateStageName("  Test Drive ", defaults)).toEqual({ ok: true, nama: "Test Drive" });
  });

  it("menolak nama kosong dan terlalu panjang", () => {
    expect(validateStageName("   ", defaults)).toMatchObject({ ok: false, error: "Nama stage wajib diisi." });
    expect(validateStageName("x".repeat(41), defaults)).toMatchObject({ ok: false });
    expect(validateStageName("x".repeat(40), defaults)).toMatchObject({ ok: true });
  });

  it("menolak nama yang sudah dipakai tanpa memandang huruf besar, termasuk Closing/Lost", () => {
    expect(validateStageName("baru", defaults)).toMatchObject({ ok: false });
    expect(validateStageName(" CLOSING ", defaults)).toMatchObject({ ok: false });
  });

  it("boleh menyimpan nama sendiri saat ganti nama", () => {
    expect(validateStageName("baru", defaults, "baru")).toEqual({ ok: true, nama: "baru" });
    expect(validateStageName("Lost", defaults, "baru")).toMatchObject({ ok: false });
  });
});

describe("canAddStage", () => {
  it(`membatasi ${MAX_NORMAL_STAGES} stage normal`, () => {
    expect(canAddStage(defaults).ok).toBe(true);
    const full = Array.from({ length: MAX_NORMAL_STAGES }, (_, i) => ({
      id: `s${i}`,
      nama: `S${i}`,
      urutan: i + 1,
      tipe: "normal" as const,
    }));
    expect(canAddStage(full).ok).toBe(false);
    expect(canAddStage(full.slice(1)).ok).toBe(true);
  });
});

describe("canDeleteStage", () => {
  it("menolak Closing dan Lost", () => {
    expect(canDeleteStage(byId("closing"), defaults).ok).toBe(false);
    expect(canDeleteStage(byId("lost"), defaults).ok).toBe(false);
  });

  it("menolak stage normal terakhir", () => {
    const one = defaults.filter((s) => s.tipe !== "normal" || s.id === "baru");
    expect(canDeleteStage(byId("baru"), one).ok).toBe(false);
    expect(canDeleteStage(byId("tertarik"), defaults).ok).toBe(true);
  });
});

describe("stage tujuan dan stage masuk", () => {
  it("tujuan pindah hanya stage normal lain, urut", () => {
    expect(moveTargets(byId("dihubungi"), defaults).map((s) => s.id)).toEqual(["baru", "tertarik", "negosiasi"]);
  });

  it("stage masuk = stage normal dengan urutan terkecil", () => {
    expect(entryStage(defaults)?.id).toBe("baru");
  });

  it("menghapus stage pertama membuat stage berikutnya menjadi stage masuk", () => {
    expect(nextEntryStageAfterDelete(byId("baru"), defaults)?.id).toBe("dihubungi");
    expect(nextEntryStageAfterDelete(byId("tertarik"), defaults)).toBeUndefined();
  });
});

describe("stageSqlError", () => {
  it("menerjemahkan kode di awal pesan exception SQL", () => {
    expect(stageSqlError("stage_akhir: Stage Closing dan Lost tidak bisa dihapus", "x")).toBe(
      "Stage Closing dan Lost tidak bisa dihapus.",
    );
    expect(stageSqlError("tujuan_wajib: Pilih stage tujuan", "x")).toMatch(/Pilih stage tujuan/);
  });

  it("memakai pesan cadangan untuk galat lain", () => {
    expect(stageSqlError("permission denied for table stages", "Gagal.")).toBe("Gagal.");
    expect(stageSqlError(undefined, "Gagal.")).toBe("Gagal.");
  });
});
