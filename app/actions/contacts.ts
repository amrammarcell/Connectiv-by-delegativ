"use server";

import { refresh, updateTag } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { NOTE_COLUMNS, type ContactNote } from "@/lib/contact-notes";
import { ALASAN_LOST } from "@/lib/deals";
import { createClient } from "@/lib/supabase/server";
import { workspaceTags } from "@/lib/workspace-cache";
import { canAddStage, canDeleteStage, moveTargets, stageNameSchema, stageSqlError, validateStageName } from "@/lib/stages";
import { isWorkspaceMember } from "@/lib/workspace-data";

// Aksi kontak dan pipeline. Setiap aksi memeriksa akses sendiri, lalu menulis
// lewat client sesi user supaya RLS ikut menjaga (CS hanya kontak miliknya).

export type ActionResult = { error?: string };

const uuid = z.uuid();

export async function moveContactStage(slug: string, contactId: string, stageId: string): Promise<ActionResult> {
  if (!uuid.safeParse(contactId).success || !uuid.safeParse(stageId).success) return { error: "Data tidak valid." };
  const access = await requireWorkspace(slug);
  const supabase = await createClient();

  const { data: stage } = await supabase
    .from("stages")
    .select("id, tipe")
    .eq("id", stageId)
    .eq("workspace_id", access.workspace.id)
    .maybeSingle();
  if (!stage) return { error: "Stage tidak ditemukan." };
  // Closing wajib nilai transaksi dan Lost wajib alasan (PRD F7), jadi tidak
  // boleh dipindah langsung tanpa dialog.
  if (stage.tipe !== "normal") return { error: "Closing dan Lost dicatat lewat tombol Tandai Closing/Lost." };

  const { data, error } = await supabase
    .from("contacts")
    .update({ stage_id: stage.id })
    .eq("id", contactId)
    .eq("workspace_id", access.workspace.id)
    .select("id");
  if (error || !data?.length) return { error: "Gagal memindah kontak." };

  refresh();
  return {};
}

export async function assignContact(slug: string, contactId: string, userId: string | null): Promise<ActionResult> {
  if (!uuid.safeParse(contactId).success || (userId !== null && !uuid.safeParse(userId).success)) {
    return { error: "Data tidak valid." };
  }
  const access = await requireWorkspace(slug);
  if (!(access.canManage || access.peran === "supervisor")) return { error: "Hanya Owner atau Supervisor yang bisa assign." };
  const supabase = await createClient();

  if (userId && !(await isWorkspaceMember(supabase, access.workspace.id, userId))) {
    return { error: "User bukan anggota workspace ini." };
  }

  const { data, error } = await supabase
    .from("contacts")
    .update({ assigned_to: userId })
    .eq("id", contactId)
    .eq("workspace_id", access.workspace.id)
    .select("id");
  if (error || !data?.length) return { error: "Gagal mengubah assign." };

  refresh();
  return {};
}

const noteSchema = z.string().trim().min(1, "Catatan tidak boleh kosong.").max(2000, "Catatan maksimal 2000 karakter.");

// note: catatan yang tersimpan, supaya percakapan bisa langsung menampilkannya.
export async function addContactNote(
  slug: string,
  contactId: string,
  isi: string,
): Promise<ActionResult & { note?: ContactNote }> {
  const parsed = noteSchema.safeParse(isi);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  if (!uuid.safeParse(contactId).success) return { error: "Data tidak valid." };
  const access = await requireWorkspace(slug);
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("contact_notes")
    .insert({ workspace_id: access.workspace.id, contact_id: contactId, isi: parsed.data, oleh_user: access.user.id })
    .select(NOTE_COLUMNS)
    .single();
  if (error) return { error: "Gagal menyimpan catatan." };

  refresh();
  return { note: data };
}

export async function deleteContactNote(slug: string, noteId: string): Promise<ActionResult> {
  if (!uuid.safeParse(noteId).success) return { error: "Data tidak valid." };
  const access = await requireWorkspace(slug);
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("contact_notes")
    .delete()
    .eq("id", noteId)
    .eq("workspace_id", access.workspace.id)
    .select("id");
  if (error || !data?.length) return { error: "Gagal menghapus catatan." };

  refresh();
  return {};
}

// Stage terkini dari database (bukan cache) untuk validasi aksi stage.
async function loadStages(supabase: Awaited<ReturnType<typeof createClient>>, workspaceId: string) {
  const { data, error } = await supabase
    .from("stages")
    .select("id, nama, urutan, tipe")
    .eq("workspace_id", workspaceId)
    .order("urutan");
  return error ? null : data;
}

export async function renameStage(slug: string, stageId: string, nama: string): Promise<ActionResult> {
  const parsed = stageNameSchema.safeParse(nama);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  if (!uuid.safeParse(stageId).success) return { error: "Data tidak valid." };
  const access = await requireWorkspace(slug);
  if (!access.canManage) return { error: "Hanya Owner yang bisa mengubah stage." };
  const supabase = await createClient();

  const stages = await loadStages(supabase, access.workspace.id);
  if (!stages) return { error: "Gagal mengubah nama stage." };
  const valid = validateStageName(parsed.data, stages, stageId);
  if (!valid.ok) return { error: valid.error };

  const { data, error } = await supabase
    .from("stages")
    .update({ nama: valid.nama })
    .eq("id", stageId)
    .eq("workspace_id", access.workspace.id)
    .select("id");
  if (error || !data?.length) return { error: "Gagal mengubah nama stage." };

  updateTag(workspaceTags.stages(access.workspace.id));
  refresh();
  return {};
}

export async function addStage(slug: string, nama: string): Promise<ActionResult & { id?: string }> {
  const parsed = stageNameSchema.safeParse(nama);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const access = await requireWorkspace(slug);
  if (!access.canManage) return { error: "Hanya Owner yang bisa menambah stage." };
  const supabase = await createClient();

  const stages = await loadStages(supabase, access.workspace.id);
  if (!stages) return { error: "Gagal menambah stage." };
  const room = canAddStage(stages);
  if (!room.ok) return { error: room.error };
  const valid = validateStageName(parsed.data, stages);
  if (!valid.ok) return { error: valid.error };

  const { data, error } = await supabase.rpc("add_stage", { ws: access.workspace.id, p_nama: valid.nama });
  if (error) return { error: stageSqlError(error.message, "Gagal menambah stage.") };

  updateTag(workspaceTags.stages(access.workspace.id));
  refresh();
  return { id: data };
}

// Jumlah semua kontak di stage (termasuk kontak "hanya riwayat" yang
// disembunyikan di Pipeline), untuk dialog hapus stage.
export async function countStageContacts(slug: string, stageId: string): Promise<ActionResult & { total?: number }> {
  if (!uuid.safeParse(stageId).success) return { error: "Data tidak valid." };
  const access = await requireWorkspace(slug);
  if (!access.canManage) return { error: "Hanya Owner yang bisa menghapus stage." };
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("contacts")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", access.workspace.id)
    .eq("stage_id", stageId);
  if (error) return { error: "Gagal menghitung kontak di stage." };
  return { total: count ?? 0 };
}

export async function deleteStage(
  slug: string,
  stageId: string,
  targetId: string | null,
): Promise<ActionResult & { moved?: number }> {
  if (!uuid.safeParse(stageId).success || (targetId !== null && !uuid.safeParse(targetId).success)) {
    return { error: "Data tidak valid." };
  }
  const access = await requireWorkspace(slug);
  if (!access.canManage) return { error: "Hanya Owner yang bisa menghapus stage." };
  const supabase = await createClient();

  const stages = await loadStages(supabase, access.workspace.id);
  const stage = stages?.find((s) => s.id === stageId);
  if (!stages || !stage) return { error: "Stage tidak ditemukan. Muat ulang halaman." };
  const allowed = canDeleteStage(stage, stages);
  if (!allowed.ok) return { error: allowed.error };
  if (targetId !== null && !moveTargets(stage, stages).some((s) => s.id === targetId)) {
    return { error: "Stage tujuan tidak valid." };
  }

  const { data, error } = await supabase.rpc("delete_stage", {
    ws: access.workspace.id,
    p_stage: stageId,
    p_target: targetId,
  });
  if (error) return { error: stageSqlError(error.message, "Gagal menghapus stage.") };

  updateTag(workspaceTags.stages(access.workspace.id));
  refresh();
  return { moved: data };
}

export async function reorderStages(slug: string, stageIds: string[]): Promise<ActionResult> {
  if (!stageIds.every((id) => uuid.safeParse(id).success)) return { error: "Data tidak valid." };
  const access = await requireWorkspace(slug);
  if (!access.canManage) return { error: "Hanya Owner yang bisa mengurutkan stage." };
  const supabase = await createClient();

  const { error } = await supabase.rpc("reorder_stages", { ws: access.workspace.id, stage_ids: stageIds });
  if (error) return { error: "Gagal mengurutkan stage." };

  updateTag(workspaceTags.stages(access.workspace.id));
  refresh();
  return {};
}

const dealSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("closing"),
    nilai: z.number().int().positive("Nilai transaksi wajib diisi.").max(1_000_000_000_000),
    catatan: z.string().trim().max(500).optional(),
  }),
  z.object({
    status: z.literal("lost"),
    alasan: z.enum(ALASAN_LOST, { error: "Pilih salah satu alasan." }),
    catatan: z.string().trim().max(500).optional(),
  }),
]);

export type DealInput = z.input<typeof dealSchema>;

export async function closeContact(slug: string, contactId: string, input: DealInput): Promise<ActionResult> {
  if (!uuid.safeParse(contactId).success) return { error: "Data tidak valid." };
  const parsed = dealSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  const deal = parsed.data;
  if (deal.status === "lost" && deal.alasan === "lainnya" && !deal.catatan) {
    return { error: 'Catatan wajib diisi untuk alasan "Lainnya".' };
  }

  await requireWorkspace(slug);
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_contact", {
    p_contact_id: contactId,
    p_status: deal.status,
    p_nilai: deal.status === "closing" ? deal.nilai : null,
    p_alasan: deal.status === "lost" ? deal.alasan : null,
    p_catatan: deal.catatan ?? null,
  });
  if (error) return { error: "Gagal menyimpan. Pastikan kontak ini milik Anda." };

  refresh();
  return {};
}

// Koreksi deal: status tidak berubah. Hak akses (Owner/Supervisor/Super Admin,
// atau CS pencatat dalam 24 jam) diperiksa di correct_deal.
const correctionSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("closing"),
    nilai: z.number().int().positive("Nilai transaksi wajib diisi.").max(1_000_000_000_000),
    catatan: z.string().trim().max(500).optional(),
    alasanKoreksi: z.string().trim().min(1, "Alasan koreksi wajib diisi.").max(500, "Alasan koreksi maksimal 500 karakter."),
  }),
  z.object({
    status: z.literal("lost"),
    alasan: z.enum(ALASAN_LOST, { error: "Pilih salah satu alasan." }),
    catatan: z.string().trim().max(500).optional(),
    alasanKoreksi: z.string().trim().min(1, "Alasan koreksi wajib diisi.").max(500, "Alasan koreksi maksimal 500 karakter."),
  }),
]);

export type DealCorrectionInput = z.input<typeof correctionSchema>;

export async function correctDeal(slug: string, dealId: string, input: DealCorrectionInput): Promise<ActionResult> {
  if (!uuid.safeParse(dealId).success) return { error: "Data tidak valid." };
  const parsed = correctionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  const c = parsed.data;
  if (c.status === "lost" && c.alasan === "lainnya" && !c.catatan) {
    return { error: 'Catatan wajib diisi untuk alasan "Lainnya".' };
  }

  await requireWorkspace(slug);
  const supabase = await createClient();
  const { error } = await supabase.rpc("correct_deal", {
    p_deal: dealId,
    p_nilai: c.status === "closing" ? c.nilai : null,
    p_alasan_lost: c.status === "lost" ? c.alasan : null,
    p_catatan: c.catatan ?? null,
    p_alasan_koreksi: c.alasanKoreksi,
  });
  if (error) return { error: dealRpcError(error, "Gagal menyimpan koreksi.") };

  refresh();
  return {};
}

const cancelSchema = z
  .string()
  .trim()
  .min(1, "Alasan pembatalan wajib diisi.")
  .max(500, "Alasan pembatalan maksimal 500 karakter.");

export async function cancelDeal(slug: string, dealId: string, alasan: string): Promise<ActionResult> {
  if (!uuid.safeParse(dealId).success) return { error: "Data tidak valid." };
  const parsed = cancelSchema.safeParse(alasan);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const access = await requireWorkspace(slug);
  if (!(access.canManage || access.peran === "supervisor")) return { error: "Hanya Owner atau Supervisor yang bisa membatalkan deal." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_deal", { p_deal: dealId, p_alasan: parsed.data });
  if (error) return { error: dealRpcError(error, "Gagal membatalkan deal.") };

  refresh();
  return {};
}

// Pesan dari fungsi SQL (raise exception) sudah berbahasa Indonesia; hanya
// pesan untuk pelanggaran aturan (42501, 22023) yang diteruskan ke user.
function dealRpcError(error: { code?: string; message: string }, fallback: string): string {
  if (error.code === "42501" || error.code === "22023") return `${error.message}.`;
  return fallback;
}
