import { z } from "zod";

// Aturan stage pipeline yang dipakai Server Action dan editor Pengaturan.
// Database menjaga aturan yang sama (fungsi add_stage/delete_stage dan trigger
// guard_stage_delete); di sini supaya pesan galat jelas sebelum ke server.

export const MAX_NORMAL_STAGES = 10;
export const STAGE_NAME_MAX = 40;

export type StageTipe = "normal" | "closing" | "lost";
export type StageLike = { id: string; nama: string; urutan: number; tipe: StageTipe };

export const stageNameSchema = z
  .string()
  .trim()
  .min(1, "Nama stage wajib diisi.")
  .max(STAGE_NAME_MAX, `Nama stage maksimal ${STAGE_NAME_MAX} karakter.`);

const normalize = (nama: string) => nama.trim().toLocaleLowerCase("id-ID");

export function normalStages<T extends StageLike>(stages: T[]): T[] {
  return stages.filter((s) => s.tipe === "normal").sort((a, b) => a.urutan - b.urutan);
}

// Stage masuk = stage normal pertama: chat baru dan kontak impor masuk ke sini.
export function entryStage<T extends StageLike>(stages: T[]): T | undefined {
  return normalStages(stages)[0];
}

// Validasi nama untuk stage baru (exceptId: stage yang sedang diganti namanya).
export function validateStageName(
  nama: string,
  stages: StageLike[],
  exceptId?: string,
): { ok: true; nama: string } | { ok: false; error: string } {
  const parsed = stageNameSchema.safeParse(nama);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Nama stage tidak valid." };
  const key = normalize(parsed.data);
  if (stages.some((s) => s.id !== exceptId && normalize(s.nama) === key)) {
    return { ok: false, error: `Nama "${parsed.data}" sudah dipakai stage lain.` };
  }
  return { ok: true, nama: parsed.data };
}

export function canAddStage(stages: StageLike[]): { ok: true } | { ok: false; error: string } {
  if (normalStages(stages).length >= MAX_NORMAL_STAGES) {
    return { ok: false, error: `Maksimal ${MAX_NORMAL_STAGES} stage sebelum Closing.` };
  }
  return { ok: true };
}

export function canDeleteStage(stage: StageLike, stages: StageLike[]): { ok: true } | { ok: false; error: string } {
  if (stage.tipe !== "normal") return { ok: false, error: "Stage Closing dan Lost tidak bisa dihapus." };
  if (normalStages(stages).length <= 1) return { ok: false, error: "Minimal harus ada satu stage sebelum Closing." };
  return { ok: true };
}

// Stage tujuan yang boleh dipilih saat menghapus: stage normal lain.
export function moveTargets<T extends StageLike>(stage: StageLike, stages: T[]): T[] {
  return normalStages(stages).filter((s) => s.id !== stage.id);
}

// Jika stage pertama dihapus, stage normal berikutnya menjadi stage masuk.
export function nextEntryStageAfterDelete<T extends StageLike>(stage: StageLike, stages: T[]): T | undefined {
  if (entryStage(stages)?.id !== stage.id) return undefined;
  return moveTargets(stage, stages)[0];
}

// Pesan galat dari fungsi SQL (awalan kode di pesan exception) ke bahasa UI.
const SQL_ERRORS: Record<string, string> = {
  nama_tidak_valid: `Nama stage 1–${STAGE_NAME_MAX} karakter.`,
  nama_dipakai: "Nama stage sudah dipakai stage lain.",
  batas_stage: `Maksimal ${MAX_NORMAL_STAGES} stage sebelum Closing.`,
  stage_tidak_ada: "Stage tidak ditemukan. Muat ulang halaman.",
  stage_akhir: "Stage Closing dan Lost tidak bisa dihapus.",
  stage_terakhir: "Minimal harus ada satu stage sebelum Closing.",
  stage_berisi: "Masih ada kontak di stage ini. Pilih stage tujuan.",
  tujuan_wajib: "Masih ada kontak di stage ini. Pilih stage tujuan.",
  tujuan_tidak_valid: "Stage tujuan tidak valid.",
};

export function stageSqlError(message: string | undefined, fallback: string): string {
  const code = message?.match(/^([a-z_]+):/)?.[1];
  return (code && SQL_ERRORS[code]) || fallback;
}
