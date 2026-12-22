import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChevronLeft, MessagesSquare } from "lucide-react";
import { AssignSelect, StageSelect } from "@/components/contacts/contact-controls";
import { ContactNotes } from "@/components/contacts/contact-notes";
import { CustomerBadge } from "@/components/deals/customer-badge";
import { DealButtons } from "@/components/deals/deal-dialog";
import { DealHistory } from "@/components/deals/deal-history";
import { CONTACT_COLUMNS } from "@/components/inbox/types";
import { DEAL_COLUMNS, DEAL_REVISION_COLUMNS } from "@/lib/deals";
import { SectionCard } from "@/components/section-card";
import { SettingsSkeleton } from "@/components/states";
import { buttonVariants } from "@/components/ui/button";
import { GroupedList, GroupedSection, ListRow } from "@/components/ui/grouped-list";
import { formatDateTime, formatPhone } from "@/lib/format";
import { adLabel } from "@/lib/inbox-filters";
import { requireWorkspace } from "@/lib/auth";
import { getInboxLookups } from "@/lib/inbox";
import { createClient } from "@/lib/supabase/server";
import { getMembers, getStages } from "@/lib/workspace-data";

export const metadata: Metadata = { title: "Detail kontak" };

export default function Page({ params }: PageProps<"/w/[slug]/kontak/[contactId]">) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <ContactDetail params={params} />
    </Suspense>
  );
}

async function ContactDetail({ params }: { params: Promise<{ slug: string; contactId: string }> }) {
  const { slug, contactId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(contactId)) notFound();
  const access = await requireWorkspace(slug);
  const supabase = await createClient();
  const ws = access.workspace.id;

  // Semua query paralel setelah akses terbukti. Catatan, riwayat, dan deal
  // memakai RLS "kontak yang terlihat", jadi kosong jika kontaknya tidak
  // terbaca; halaman tetap 404 di bawah.
  const [
    { stages: stageNames, people, numbers, adNames },
    stages,
    members,
    { data: contact, error },
    { data: notes },
    { data: history },
    { data: deals },
    { data: revisions },
  ] = await Promise.all([
    getInboxLookups(slug),
    getStages(slug),
    getMembers(slug),
    supabase
      .from("contacts")
      .select(`${CONTACT_COLUMNS}, ctwa_clid, referral_source_url, referral_pada, dibuat_pada`)
      .eq("id", contactId)
      .eq("workspace_id", ws)
      .maybeSingle(),
    supabase
      .from("contact_notes")
      .select("id, isi, pada, oleh_user")
      .eq("contact_id", contactId)
      .eq("workspace_id", ws)
      .order("pada", { ascending: false }),
    supabase
      .from("stage_history")
      .select("id, dari_stage, ke_stage, oleh_user, pada")
      .eq("contact_id", contactId)
      .eq("workspace_id", ws)
      .order("pada", { ascending: false })
      .limit(50),
    supabase
      .from("deals")
      .select(DEAL_COLUMNS)
      .eq("contact_id", contactId)
      .eq("workspace_id", ws)
      .order("pada", { ascending: false }),
    // RLS: revisi hanya terbaca jika deal-nya terbaca.
    supabase
      .from("deal_revisions")
      .select(`${DEAL_REVISION_COLUMNS}, deals!inner(contact_id)`)
      .eq("deals.contact_id", contactId)
      .eq("workspace_id", ws)
      .order("pada", { ascending: true }),
  ]);
  if (error) throw new Error(`contacts: ${error.message}`);
  if (!contact) notFound();

  const canAssign = access.canManage || access.peran === "supervisor";
  const name = contact.nama ?? formatPhone(contact.nomor_hp);
  const currentStage = stages.find((s) => s.id === contact.stage_id);

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 px-4 pt-2 pb-4 sm:px-7">
        <Link
          href={`/w/${slug}/kontak`}
          aria-label="Kembali ke daftar kontak"
          className="-ml-2 inline-flex min-h-9 w-fit items-center rounded-[10px] pr-2 text-[15px] font-medium text-attention-text pointer-coarse:min-h-11"
        >
          <ChevronLeft aria-hidden className="size-5" />
          Kontak
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col items-start gap-1">
            <h1 className="type-large-title max-w-full break-words">{name}</h1>
            <p className="text-[13px] text-muted-foreground">
              {formatPhone(contact.nomor_hp)}
              {contact.wa_number_id_terakhir && numbers[contact.wa_number_id_terakhir]
                ? ` · via ${numbers[contact.wa_number_id_terakhir]}`
                : ""}
            </p>
            <CustomerBadge jumlah={contact.jumlah_closing} total={contact.total_closing} className="bg-card" />
          </div>
          <Link href={`/w/${slug}/inbox/${contact.id}`} className={buttonVariants({ variant: "secondary" })}>
            <MessagesSquare aria-hidden className="size-4" />
            Buka percakapan
          </Link>
        </div>
      </header>

      <div className="grid items-start gap-6 px-4 pb-8 sm:px-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <GroupedSection
            label="Status"
            footer={<span suppressHydrationWarning>Kontak dibuat {formatDateTime(contact.dibuat_pada)}</span>}
          >
            <GroupedList>
              <ListRow>
                <span className="w-24 shrink-0">Stage</span>
                <span className="flex min-w-0 flex-1 justify-end">
                  <StageSelect
                    slug={slug}
                    contactId={contact.id}
                    value={contact.stage_id}
                    stages={stages}
                    className={currentStage?.tipe === "normal" ? "w-full max-w-64" : undefined}
                  />
                </span>
              </ListRow>
              <ListRow>
                <span className="w-24 shrink-0">Di-assign ke</span>
                <span className="flex min-w-0 flex-1 justify-end">
                  <AssignSelect
                    slug={slug}
                    contactId={contact.id}
                    value={contact.assigned_to}
                    members={members}
                    canAssign={canAssign}
                    className={canAssign ? "w-full max-w-64" : undefined}
                  />
                </span>
              </ListRow>
            </GroupedList>
            {currentStage?.tipe === "normal" && (
              <DealButtons
                slug={slug}
                contactId={contact.id}
                contactName={name}
                repeat={contact.jumlah_closing > 0}
                className="pt-1.5"
              />
            )}
          </GroupedSection>

          {!!deals?.length && (
            <DealHistory
              slug={slug}
              deals={deals}
              revisions={revisions ?? []}
              people={people}
              actor={{ userId: access.user.id, peran: access.peran, isSuperAdmin: access.user.isSuperAdmin }}
            />
          )}

          <SectionCard id="h-atribusi" title="Atribusi (first-touch)">
            <div className="flex min-w-0 flex-col gap-0.5 px-4 py-3">
              {contact.sumber === "ctwa" ? (
                <>
                  <span className="text-[15px] font-semibold">{adLabel(contact.ad_id, contact.referral_headline, adNames)}</span>
                  <span className="text-xs break-all text-muted-foreground">
                    ID iklan {contact.ad_id}
                    {contact.ctwa_clid ? " · ctwa_clid tercatat" : ""}
                  </span>
                </>
              ) : (
                <span className="text-[15px] font-semibold">Organik / Tidak diketahui</span>
              )}
            </div>
          </SectionCard>

          <SectionCard id="h-riwayat" title="Riwayat stage">
            <ol className="flex flex-col pl-4">
              {(history ?? []).map((h) => (
                <li key={h.id} className="flex flex-col gap-0.5 py-2.5 pr-4 text-[15px] not-last:hairline-b">
                  <span>
                    {h.dari_stage ? `${stageNames[h.dari_stage] ?? "?"} → ` : "Masuk ke "}
                    <span className="font-semibold">{h.ke_stage ? (stageNames[h.ke_stage] ?? "?") : "—"}</span>
                  </span>
                  <span className="text-xs text-muted-foreground" suppressHydrationWarning>
                    {h.oleh_user ? (people[h.oleh_user] ?? "Pengguna") : "Sistem"} · {formatDateTime(h.pada)}
                  </span>
                </li>
              ))}
              {!history?.length && <li className="py-3 text-sm text-muted-foreground">Belum ada perpindahan stage.</li>}
            </ol>
          </SectionCard>
        </div>

        <ContactNotes
          slug={slug}
          contactId={contact.id}
          notes={notes ?? []}
          people={people}
          currentUserId={access.user.id}
          isOwner={access.canManage}
        />
      </div>
    </div>
  );
}
