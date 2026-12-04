import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConversationView } from "@/components/inbox/conversation-view";
import { CONTACT_COLUMNS, MESSAGE_COLUMNS, MESSAGE_PAGE_SIZE, type InboxContact, type InboxMessage } from "@/components/inbox/types";
import { ConversationSkeleton } from "@/components/states";
import { adLabel } from "@/lib/inbox-filters";
import { requireWorkspace } from "@/lib/auth";
import { getInboxLookups } from "@/lib/inbox";
import { createClient } from "@/lib/supabase/server";
import { getMembers, getStages } from "@/lib/workspace-data";

export const metadata: Metadata = { title: "Percakapan" };

export default function ConversationPage({ params }: PageProps<"/w/[slug]/inbox/[contactId]">) {
  return (
    <Suspense fallback={<ConversationSkeleton />}>
      <Conversation params={params} />
    </Suspense>
  );
}

async function Conversation({ params }: { params: Promise<{ slug: string; contactId: string }> }) {
  const { slug, contactId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(contactId)) notFound();
  const access = await requireWorkspace(slug);
  const supabase = await createClient();
  const canAssign = access.canManage || access.peran === "supervisor";

  // Semua query paralel setelah akses terbukti. RLS: kontak milik CS lain atau
  // workspace lain tidak terbaca → 404, dan pesannya juga tidak terbaca.
  const [
    { numberList, thresholds, adNames },
    stages,
    members,
    { data: contact, error },
    { data: latest, error: messagesError },
    otherThreads,
  ] = await Promise.all([
    getInboxLookups(slug),
    getStages(slug),
    getMembers(slug),
    supabase
      .from("contacts")
      .select(CONTACT_COLUMNS)
      .eq("id", contactId)
      .eq("workspace_id", access.workspace.id)
      .maybeSingle()
      .overrideTypes<Pick<InboxContact, "sumber">>(),
    // Halaman pesan terbaru; pesan lama dimuat dari klien ("Muat pesan lama").
    // Satu baris ekstra untuk tahu apakah masih ada pesan lebih lama.
    supabase
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("contact_id", contactId)
      .eq("workspace_id", access.workspace.id)
      .order("dikirim_pada", { ascending: false })
      .order("id", { ascending: false })
      .limit(MESSAGE_PAGE_SIZE + 1)
      // media_status: kolom text dengan check constraint (generator tidak tahu nilainya).
      .overrideTypes<Pick<InboxMessage, "media_status">[]>(),
    // Thread lain dengan nomor HP yang sama ("Juga chat dengan: ..."). Hanya
    // Owner/Supervisor; fungsi SQL juga menolak CS.
    canAssign
      ? supabase.rpc("contact_other_threads", { ws: access.workspace.id, p_contact: contactId })
      : Promise.resolve({ data: [] as { contact_id: string; wa_number_id: string | null; assigned_to: string | null }[] }),
  ]);
  if (error) throw new Error(`contacts: ${error.message}`);
  if (!contact) notFound();
  if (messagesError) throw new Error(`messages: ${messagesError.message}`);
  const rows = latest ?? [];

  return (
    <ConversationView
      key={contact.id}
      slug={slug}
      userId={access.user.id}
      initialContact={contact}
      initialMessages={rows.slice(0, MESSAGE_PAGE_SIZE).reverse()}
      initialHasOlder={rows.length > MESSAGE_PAGE_SIZE}
      stages={stages}
      members={members}
      canAssign={canAssign}
      numbers={numberList}
      // Fungsi bisa belum ada (migrasi belum diterapkan): cukup kosong.
      otherThreads={(otherThreads.data ?? []).map((t) => ({
        contactId: t.contact_id,
        waNumberId: t.wa_number_id,
        assignedTo: t.assigned_to,
      }))}
      adName={contact.sumber === "ctwa" ? adLabel(contact.ad_id, contact.referral_headline, adNames) : null}
      thresholds={thresholds}
    />
  );
}
