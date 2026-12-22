import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  ConversationView,
  type OtherThread,
} from "@/components/inbox/conversation-view";
import {
  CONTACT_COLUMNS,
  MESSAGE_COLUMNS,
  MESSAGE_PAGE_SIZE,
  type InboxContact,
  type InboxMessage,
} from "@/components/inbox/types";
import { ConversationSkeleton } from "@/components/states";
import { NOTE_COLUMNS } from "@/lib/contact-notes";
import { adLabel } from "@/lib/inbox-filters";
import { requireWorkspace } from "@/lib/auth";
import { getInboxLookups } from "@/lib/inbox";
import { createClient } from "@/lib/supabase/server";
import { getMembers, getStages } from "@/lib/workspace-data";

export const metadata: Metadata = { title: "Percakapan" };

export default function ConversationPage({
  params,
}: PageProps<"/w/[slug]/inbox/[contactId]">) {
  return (
    <Suspense fallback={<ConversationSkeleton />}>
      <Conversation params={params} />
    </Suspense>
  );
}

async function Conversation({
  params,
}: {
  params: Promise<{ slug: string; contactId: string }>;
}) {
  const { slug, contactId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(contactId)) notFound();
  const access = await requireWorkspace(slug);
  const supabase = await createClient();
  const canAssign = access.canManage || access.peran === "supervisor";

  // Semua query paralel setelah akses terbukti. RLS: kontak milik CS lain atau
  // workspace lain tidak terbaca → 404, dan pesannya juga tidak terbaca.
  const [
    { numberList, thresholds, adNames, people },
    stages,
    members,
    { data: contact, error },
    { data: latest, error: messagesError },
    { data: notes, error: notesError },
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
    // Catatan internal thread ini (RLS: hanya thread yang boleh dilihat).
    supabase
      .from("contact_notes")
      .select(NOTE_COLUMNS)
      .eq("contact_id", contactId)
      .eq("workspace_id", access.workspace.id)
      .order("pada", { ascending: false })
      .limit(200),
    canAssign
      ? loadOtherThreads(supabase, access.workspace.id, contactId)
      : Promise.resolve([]),
  ]);
  if (error) throw new Error(`contacts: ${error.message}`);
  if (!contact) notFound();
  if (messagesError) throw new Error(`messages: ${messagesError.message}`);
  if (notesError) throw new Error(`contact_notes: ${notesError.message}`);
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
      otherThreads={otherThreads}
      initialNotes={notes ?? []}
      people={people}
      isOwner={access.canManage}
      adName={
        contact.sumber === "ctwa"
          ? adLabel(contact.ad_id, contact.referral_headline, adNames)
          : null
      }
      thresholds={thresholds}
    />
  );
}

// Thread lain dengan nomor HP yang sama ("Juga chat dengan: ...") beserta
// jumlah catatannya. Hanya Owner/Supervisor; fungsi SQL juga menolak CS.
// Fungsi bisa belum ada (migrasi belum diterapkan): cukup kosong.
async function loadOtherThreads(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ws: string,
  contactId: string,
): Promise<OtherThread[]> {
  const { data: threads } = await supabase.rpc("contact_other_threads", {
    ws,
    p_contact: contactId,
  });
  if (!threads?.length) return [];
  const { data: notes } = await supabase
    .from("contact_notes")
    .select("contact_id")
    .eq("workspace_id", ws)
    .in(
      "contact_id",
      threads.map((t) => t.contact_id),
    );
  const counts = new Map<string, number>();
  for (const n of notes ?? [])
    counts.set(n.contact_id, (counts.get(n.contact_id) ?? 0) + 1);
  return threads.map((t) => ({
    contactId: t.contact_id,
    waNumberId: t.wa_number_id,
    assignedTo: t.assigned_to,
    stageId: t.stage_id,
    notes: counts.get(t.contact_id) ?? 0,
  }));
}
