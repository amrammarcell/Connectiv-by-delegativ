import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PipelineBoard } from "@/components/pipeline/pipeline-board";
import { PipelineSkeleton } from "@/components/states";
import { getInboxLookups } from "@/lib/inbox";
import { DEFAULT_FILTERS, cursorsFromInitial } from "@/lib/pipeline";
import { closedContactIds, fetchCards, fetchCounts, fetchDeals } from "@/lib/pipeline-data";
import { createClient } from "@/lib/supabase/server";
import { getMembers, getStages } from "@/lib/workspace-data";

export const metadata: Metadata = { title: "Pipeline" };

export default function Page({ params }: PageProps<"/w/[slug]/pipeline">) {
  return (
    <>
      <PageHeader title="Pipeline" description="Perjalanan setiap kontak sampai Closing atau Lost" />
      <Suspense fallback={<PipelineSkeleton />}>
        <PipelineLoader params={params} />
      </Suspense>
    </>
  );
}

async function PipelineLoader({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { access, adNames, numberList } = await getInboxLookups(slug);
  const supabase = await createClient();
  const ws = access.workspace.id;
  // Setiap kolom memuat 50 kartu teratasnya sendiri; jumlah per stage terpisah.
  const [stages, members, counts, cards] = await Promise.all([
    getStages(slug),
    getMembers(slug),
    fetchCounts(supabase, ws, DEFAULT_FILTERS),
    fetchCards(supabase, ws, DEFAULT_FILTERS),
  ]);
  const closed = new Set(stages.filter((s) => s.tipe !== "normal").map((s) => s.id));
  const deals = await fetchDeals(supabase, closedContactIds(cards, closed));

  return (
    <PipelineBoard
      slug={slug}
      workspaceId={ws}
      stages={stages}
      members={members}
      initialContacts={cards}
      initialCounts={counts}
      initialCursors={cursorsFromInitial(stages.map((s) => s.id), cards)}
      initialDeals={deals}
      thresholds={{ kuning: access.workspace.batas_kuning_menit, merah: access.workspace.batas_merah_menit }}
      adNames={adNames}
      numbers={numberList}
      canFilterByCs={access.canManage || access.peran === "supervisor"}
    />
  );
}
