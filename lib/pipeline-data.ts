// Pemuatan data Pipeline lewat sesi user (server atau browser; RLS berlaku).

import type { SupabaseClient } from "@supabase/supabase-js";
import { DEAL_COLUMNS, type Deal } from "@/lib/deals";
import {
  chunk,
  filterArgs,
  PIPELINE_ID_BATCH,
  PIPELINE_PAGE_SIZE,
  toPipelineContact,
  toPipelineCounts,
  type Cursor,
  type PipelineContact,
  type PipelineCounts,
  type PipelineFilters,
} from "@/lib/pipeline";
import type { Database } from "@/lib/supabase/database";

type Client = SupabaseClient<Database>;

// Fungsi per pelanggan (migrasi 20261220100000) belum ada → pakai fungsi per
// thread yang lama (PostgREST PGRST202: fungsi tidak ditemukan).
const missingFunction = (error: { code?: string } | null) => error?.code === "PGRST202";

export async function fetchCounts(supabase: Client, ws: string, f: PipelineFilters): Promise<PipelineCounts> {
  const args = { ws, ...filterArgs(f) };
  let { data, error } = await supabase.rpc("pipeline_customer_counts", args);
  if (missingFunction(error)) ({ data, error } = await supabase.rpc("pipeline_counts", args));
  if (error) throw new Error(`pipeline_customer_counts: ${error.message}`);
  return toPipelineCounts(data ?? []);
}

type CardArgs = Database["public"]["Functions"]["pipeline_customers"]["Args"];

async function cards(supabase: Client, args: CardArgs): Promise<PipelineContact[]> {
  const result = await supabase.rpc("pipeline_customers", args);
  if (!missingFunction(result.error)) {
    if (result.error) throw new Error(`pipeline_customers: ${result.error.message}`);
    return (result.data ?? []).map(toPipelineContact);
  }
  const old = await supabase.rpc("pipeline_contacts", args);
  if (old.error) throw new Error(`pipeline_contacts: ${old.error.message}`);
  return (old.data ?? []).map(toPipelineContact);
}

// Muatan awal (stage null: PIPELINE_PAGE_SIZE teratas setiap stage) atau
// halaman berikutnya satu stage.
export async function fetchCards(
  supabase: Client,
  ws: string,
  f: PipelineFilters,
  page?: { stage: string; cursor: Cursor | null },
): Promise<PipelineContact[]> {
  return cards(supabase, {
    ws,
    ...filterArgs(f),
    p_stage: page?.stage ?? null,
    p_kursor_waktu: page?.cursor?.waktu ?? null,
    p_kursor_id: page?.cursor?.id ?? null,
    p_batas: PIPELINE_PAGE_SIZE,
  });
}

// Kontak tertentu yang lolos filter saat ini (pembaruan realtime). Kontak yang
// tidak dikembalikan berarti tidak (lagi) tampil.
export async function fetchCardsByIds(supabase: Client, ws: string, f: PipelineFilters, ids: string[]): Promise<PipelineContact[]> {
  const pages = await Promise.all(
    chunk(ids, PIPELINE_ID_BATCH).map(async (batch) => {
      return cards(supabase, { ws, ...filterArgs(f), p_ids: batch, p_batas: PIPELINE_ID_BATCH });
    }),
  );
  return pages.flat();
}

// Deal kontak Closing/Lost yang termuat (nilai dan alasan di kartu).
export async function fetchDeals(supabase: Client, contactIds: string[]): Promise<Deal[]> {
  if (contactIds.length === 0) return [];
  const pages = await Promise.all(
    chunk(contactIds, PIPELINE_ID_BATCH).map(async (batch) => {
      const { data, error } = await supabase
        .from("deals")
        .select(DEAL_COLUMNS)
        .in("contact_id", batch)
        // status/alasan_lost: enum; dipersempit ke tipe Deal.
        .overrideTypes<Deal[]>();
      if (error) throw new Error(`deals: ${error.message}`);
      return data ?? [];
    }),
  );
  return pages.flat();
}

export function closedContactIds(cards: PipelineContact[], closedStageIds: Set<string>): string[] {
  return cards.filter((c) => c.stage_id && closedStageIds.has(c.stage_id)).map((c) => c.id);
}
