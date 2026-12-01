import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSuperAdmin, requireWorkspace } from "@/lib/auth";
import type { Database } from "@/lib/supabase/database";
import { createClient } from "@/lib/supabase/server";
import { withNumberColors, type WaNumberInfo } from "@/lib/wa-numbers";
import {
  cachedMembers,
  cachedStages,
  cachedWaNumbers,
  type CachedMember,
  type CachedStage,
} from "@/lib/workspace-cache";

// Satu tempat untuk lookup data workspace yang dipakai banyak halaman/aksi:
// stage, anggota, nomor WA, cek keanggotaan, dan daftar workspace (Super Admin).
// Data inbox lengkap (nama iklan, ambang waktu) ada di lib/inbox.ts dan memakai
// cache yang sama (lib/workspace-cache.ts).

export type Stage = CachedStage;
export type Member = CachedMember;

// Akses dicek dulu (requireWorkspace), baru data dibaca dari cache per workspace.
export const getStages = cache(async (slug: string): Promise<Stage[]> => {
  const access = await requireWorkspace(slug);
  return cachedStages(access.workspace.id);
});

// Anggota yang bisa dipilih untuk assign. Sama dengan RLS memberships: CS
// (bukan Super Admin) hanya melihat keanggotaannya sendiri, jadi daftar ini
// praktis hanya untuk Owner/Supervisor; untuk CS isinya dirinya sendiri.
export const getMembers = cache(async (slug: string): Promise<Member[]> => {
  const access = await requireWorkspace(slug);
  const members = await cachedMembers(access.workspace.id);
  if (access.peran === "cs" && !access.user.isSuperAdmin) {
    return members.filter((m) => m.id === access.user.id);
  }
  return members;
});

// Label nomor WA per id (untuk filter dan keterangan "via ...").
export const getWaNumberLabels = cache(async (slug: string): Promise<Record<string, string>> => {
  const access = await requireWorkspace(slug);
  const numbers = await cachedWaNumbers(access.workspace.id);
  return Object.fromEntries(numbers.map((n) => [n.id, n.label]));
});

// Nomor WA berurutan dengan warna tetap dan CS pemilik (tampilan multi-nomor).
export const getWaNumbers = cache(async (slug: string): Promise<WaNumberInfo[]> => {
  const access = await requireWorkspace(slug);
  return withNumberColors(await cachedWaNumbers(access.workspace.id));
});

// Cek keanggotaan sebelum menulis (assign, CS pemilik nomor). Sengaja tidak
// lewat cache: data keanggotaan harus terbaru saat menulis. Lewat client sesi
// supaya RLS ikut memeriksa.
export async function isWorkspaceMember(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  userId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("memberships")
    .select("user_id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  return Boolean(data);
}

// Semua workspace (untuk filter halaman Super Admin), urut nama.
export const getAllWorkspaces = cache(async () => {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from("workspaces").select("id, nama, slug").order("nama");
  return data ?? [];
});
