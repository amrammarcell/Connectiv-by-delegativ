import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Notice, SectionCard } from "@/components/section-card";
import { SettingsSkeleton } from "@/components/states";
import { requireWorkspace } from "@/lib/auth";
import { techProviderEnv } from "@/lib/env.server";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { numberWarnings } from "@/lib/wa-health";
import { syncSummary } from "@/lib/whatsapp/number-status";
import { getMembers } from "@/lib/workspace-data";
import { EmbeddedSignupButton } from "./embedded-signup-button";
import { NumbersTable, type NumberRowView } from "./numbers-table";

export const metadata: Metadata = { title: "Nomor WhatsApp" };

export default function Page({ params }: PageProps<"/w/[slug]/pengaturan/nomor-whatsapp">) {
  return (
    <>
      <PageHeader title="Nomor WhatsApp" description="Nomor sales yang tersambung, CS pemilik, dan statusnya" />
      <Suspense fallback={<SettingsSkeleton />}>
        <NumbersSection params={params} />
      </Suspense>
    </>
  );
}

async function NumbersSection({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireWorkspace(slug);

  if (!access.canManage) {
    return (
      <Notice className="mx-4 max-w-xl p-5 text-[15px] sm:mx-7">Hanya Owner workspace yang bisa mengelola nomor WhatsApp.</Notice>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("wa_numbers")
    .select(
      "id, label, nomor_tampil, cs_pemilik, status, status_alasan, terakhir_terima_pesan, tersambung_pada, sumber, sync_kontak_status, sync_riwayat_status, sync_batas, sync_error",
    )
    .eq("workspace_id", access.workspace.id)
    .order("dibuat_pada");
  const numbers = data ?? [];

  // Balasan CS terakhir dari aplikasi per nomor (peringatan 14 hari Coexistence).
  const lastReplies = await Promise.all(
    numbers.map(async (n) => {
      const { data: m } = await supabase
        .from("messages")
        .select("dikirim_pada")
        .eq("wa_number_id", n.id)
        .eq("arah", "keluar")
        .eq("dari_history", false)
        .order("dikirim_pada", { ascending: false })
        .limit(1)
        .maybeSingle();
      return m?.dikirim_pada ?? null;
    }),
  );

  const rows: NumberRowView[] = numbers.map((n, i) => ({
    id: n.id,
    label: n.label,
    nomorTampil: n.nomor_tampil,
    csPemilik: n.cs_pemilik,
    status: n.status,
    sumber: n.sumber,
    pesanTerakhir: n.terakhir_terima_pesan ? formatDateTime(n.terakhir_terima_pesan) : null,
    warnings: numberWarnings({ ...n, terakhir_balasan_cs: lastReplies[i] ?? null }),
    sync: syncSummary(n),
  }));

  const members = (await getMembers(slug)).map((m) => ({ userId: m.id, nama: m.nama }));
  const env = techProviderEnv();

  return (
    <div className="flex max-w-4xl flex-col gap-5 px-4 pt-1 pb-8 sm:px-7">
      <Link
        href={`/w/${slug}/pengaturan`}
        aria-label="Kembali ke Pengaturan"
        className="-ml-2 inline-flex min-h-9 w-fit items-center rounded-[10px] pr-2 text-[15px] font-medium text-attention-text pointer-coarse:min-h-11"
      >
        <ChevronLeft aria-hidden className="size-5" />
        Pengaturan
      </Link>

      <SectionCard
        id="h-nomor"
        title={`Nomor tersambung (${rows.length})`}
        description="CS tetap membalas dari aplikasi WhatsApp Business di HP. Chat baru dari nomor ini otomatis diberikan ke CS pemiliknya."
        aside={
          env ? (
            <EmbeddedSignupButton
              slug={slug}
              appId={env.META_APP_ID}
              configId={env.META_EMBEDDED_SIGNUP_CONFIG_ID}
              graphVersion={env.META_GRAPH_VERSION}
            />
          ) : (
            <p className="max-w-xs text-[13px] leading-[18px] text-muted-foreground sm:text-right">
              Penyambungan nomor sendiri belum aktif. Hubungi Delegativ untuk menambah nomor.
            </p>
          )
        }
      >
        <NumbersTable slug={slug} numbers={rows} members={members} />
      </SectionCard>
    </div>
  );
}
