import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Smartphone } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Notice } from "@/components/section-card";
import { SettingsSkeleton } from "@/components/states";
import { GroupedList, ListRow } from "@/components/ui/grouped-list";
import { requireWorkspace } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MembersManager, type Member } from "./members-manager";
import { getStages } from "@/lib/workspace-data";
import { StagesEditor } from "./stages-editor";
import { ThresholdsForm } from "./thresholds-form";

export const metadata: Metadata = { title: "Pengaturan" };

export default function Page({ params }: PageProps<"/w/[slug]/pengaturan">) {
  return (
    <>
      <PageHeader title="Pengaturan" description="Waktu tanggapan, stage pipeline, user, dan peran" />
      <Suspense fallback={<SettingsSkeleton />}>
        <MembersSection params={params} />
      </Suspense>
    </>
  );
}

async function MembersSection({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireWorkspace(slug);

  if (!access.canManage) {
    return (
      <Notice className="mx-4 max-w-xl p-5 text-[15px] sm:mx-7">Hanya Owner workspace yang bisa mengelola user dan peran.</Notice>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("memberships")
    .select("user_id, peran, dibuat_pada, profiles(email, nama)")
    .eq("workspace_id", access.workspace.id)
    .order("dibuat_pada");

  const stages = await getStages(slug);
  const members: Member[] = (data ?? []).map((m) => ({
    userId: m.user_id,
    peran: m.peran,
    email: m.profiles.email,
    nama: m.profiles.nama,
  }));

  return (
    <div className="flex max-w-4xl flex-col gap-7 px-4 pt-1 pb-8 sm:px-7">
        <GroupedList className="rounded-2xl">
          <ListRow
            render={<Link href={`/w/${slug}/pengaturan/nomor-whatsapp`} />}
            icon={<Smartphone aria-hidden />}
            label={<span className="font-semibold">Nomor WhatsApp</span>}
            description="Label nomor, CS pemilik, status, dan tambah nomor"
            chevron
          />
        </GroupedList>
        <ThresholdsForm
          slug={slug}
          kuning={access.workspace.batas_kuning_menit}
          merah={access.workspace.batas_merah_menit}
        />
        <StagesEditor slug={slug} stages={stages} />
      <MembersManager slug={slug} members={members} currentUserId={access.user.id} />
    </div>
  );
}
