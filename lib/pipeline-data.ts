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

export async function fetchCounts(supabase: Client, ws: string, f: PipelineFilters): Promise<PipelineCounts> {
  const { data, error } = await supabase.rpc("pipeline_counts", { ws, ...filterArgs(f) });
  if (error) throw new Error(`pipeline_counts: ${error.message}`);
  return toPipelineCounts(data ?? []);
}

// Muatan awal (stage null: PIPELINE_PAGE_SIZE teratas setiap stage) atau
// halaman berikutnya satu stage.
export async function fetchCards(
  supabase: Client,
  ws: string,
  f: PipelineFilters,
  page?: { stage: string; cursor: Cursor | null },
): Promise<PipelineContact[]> {
  const { data, error } = await supabase.rpc("pipeline_contacts", {
    ws,
    ...filterArgs(f),
    p_stage: page?.stage ?? null,
    p_kursor_waktu: page?.cursor?.waktu ?? null,
    p_kursor_id: page?.cursor?.id ?? null,
    p_batas: PIPELINE_PAGE_SIZE,
  });
  if (error) throw new Error(`pipeline_contacts: ${error.message}`);
  return (data ?? []).map(toPipelineContact);
}

// Kontak tertentu yang lolos filter saat ini (pembaruan realtime). Kontak yang
// tidak dikembalikan berarti tidak (lagi) tampil.
export async function fetchCardsByIds(supabase: Client, ws: string, f: PipelineFilters, ids: string[]): Promise<PipelineContact[]> {
  const pages = await Promise.all(
    chunk(ids, PIPELINE_ID_BATCH).map(async (batch) => {
      const { data, error } = await supabase.rpc("pipeline_contacts", {
        ws,
        ...filterArgs(f),
        p_ids: batch,
        p_batas: PIPELINE_ID_BATCH,
      });
      if (error) throw new Error(`pipeline_contacts: ${error.message}`);
      return (data ?? []).map(toPipelineContact);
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
