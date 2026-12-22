"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Ban, ChevronDown, ChevronLeft, ChevronRight, History, Smartphone, StickyNote, Users } from "lucide-react";
import { useNow } from "@/hooks/use-now";
import { noteCountLabel, type ContactNote } from "@/lib/contact-notes";
import { formatClock, formatDayLabel, formatPhone, initials, isSameDay } from "@/lib/format";
import { responseStatus, type Thresholds } from "@/lib/response-time";
import { createClient } from "@/lib/supabase/client";
import { subscribeWithAuth } from "@/lib/supabase/realtime";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GroupedList, GroupedSection, ListRow } from "@/components/ui/grouped-list";
import { AssignSelect, StageSelect, StageSteps } from "@/components/contacts/contact-controls";
import { CustomerBadge } from "@/components/deals/customer-badge";
import { DealButtons } from "@/components/deals/deal-dialog";
import type { Member, Stage } from "@/lib/workspace-data";
import type { WaNumberInfo } from "@/lib/wa-numbers";
import { ConversationNotes, useContactNotes } from "./conversation-notes";
import { NumberMonogram } from "./number-badge";
import { MEDIA_TYPES, MessageMedia } from "./message-media";
import { ResponseBadge } from "./response-badge";
import { MESSAGE_COLUMNS, MESSAGE_PAGE_SIZE, type InboxContact, type InboxMessage } from "./types";

// notes: jumlah catatan internal di thread itu.
export type OtherThread = {
  contactId: string;
  waNumberId: string | null;
  assignedTo: string | null;
  stageId: string | null;
  notes: number;
};

export function ConversationView({
  slug,
  userId,
  initialContact,
  initialMessages,
  initialHasOlder,
  stages,
  members,
  canAssign,
  numbers,
  otherThreads,
  initialNotes,
  people,
  isOwner,
  adName,
  thresholds,
}: {
  slug: string;
  userId: string;
  initialContact: InboxContact;
  initialMessages: InboxMessage[];
  initialHasOlder: boolean;
  stages: Stage[];
  members: Member[];
  canAssign: boolean;
  // Nomor WA workspace (urutan + warna tetap).
  numbers: WaNumberInfo[];
  // Thread lain pelanggan yang sama (nomor HP sama, nomor sales lain).
  // Hanya untuk Owner/Supervisor; kosong untuk CS.
  otherThreads: OtherThread[];
  // Catatan internal thread ini (terbaru dulu) dan nama penulisnya.
  initialNotes: ContactNote[];
  people: Record<string, string>;
  // Owner boleh menghapus catatan siapa pun.
  isOwner: boolean;
  // Nama iklan (Meta → headline referral → id); null untuk organik.
  adName: string | null;
  thresholds: Thresholds;
}) {
  const [contact, setContact] = useState(initialContact);
  const [messages, setMessages] = useState(initialMessages);
  const [hasOlder, setHasOlder] = useState(initialHasOlder);
  const [olderState, setOlderState] = useState<"idle" | "loading" | "error">("idle");
  // HP dan layar sedang: panel info & tindakan (stage, CS, deal, atribusi)
  // tertutup secara default. Laptop lebar (xl): panel selalu tampil di kanan.
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  const now = useNow();
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Tinggi isi sebelum pesan lama disisipkan, untuk menjaga posisi gulir.
  const prependFrom = useRef<number | null>(null);
  const searchParams = useSearchParams();
  const listQuery = searchParams.size ? `?${searchParams.toString()}` : "";
  const supabase = useMemo(() => createClient(), []);
  const { notes, added: noteAdded, removed: noteRemoved } = useContactNotes(initialContact.id, initialNotes);
  const notesLabel = noteCountLabel(notes.length);

  // Catat "sudah dibaca" saat percakapan dibuka, saat pesan masuk baru
  // diterima sementara tab terlihat, dan saat tab kembali terlihat.
  const lastIncoming = [...messages].reverse().find((m) => m.arah === "masuk")?.dikirim_pada ?? null;
  useEffect(() => {
    const markRead = () => {
      if (document.visibilityState !== "visible") return;
      // Query builder Supabase baru dikirim saat di-then/await.
      supabase
        .from("contact_reads")
        .upsert({ user_id: userId, contact_id: initialContact.id, workspace_id: initialContact.workspace_id, dibaca_pada: new Date().toISOString() })
        .then(({ error }) => {
          if (error) console.error("contact_reads", error.message);
        });
    };
    markRead();
    document.addEventListener("visibilitychange", markRead);
    return () => document.removeEventListener("visibilitychange", markRead);
  }, [supabase, userId, initialContact.id, initialContact.workspace_id, lastIncoming]);

  async function loadOlder() {
    const first = messages[0];
    if (!first || olderState === "loading") return;
    setOlderState("loading");
    const { data, error } = await supabase
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("contact_id", initialContact.id)
      // Kursor (waktu, id): pesan riwayat bisa punya waktu kirim yang sama.
      .or(`dikirim_pada.lt."${first.dikirim_pada}",and(dikirim_pada.eq."${first.dikirim_pada}",id.lt.${first.id})`)
      .order("dikirim_pada", { ascending: false })
      .order("id", { ascending: false })
      .limit(MESSAGE_PAGE_SIZE + 1)
      .overrideTypes<Pick<InboxMessage, "media_status">[]>();
    if (error) {
      setOlderState("error");
      return;
    }
    const rows = data ?? [];
    prependFrom.current = scrollRef.current?.scrollHeight ?? null;
    setHasOlder(rows.length > MESSAGE_PAGE_SIZE);
    setMessages((current) => {
      const seen = new Set(current.map((m) => m.id));
      return [...rows.slice(0, MESSAGE_PAGE_SIZE).reverse().filter((m) => !seen.has(m.id)), ...current];
    });
    setOlderState("idle");
  }

  // Setelah pesan lama disisipkan di atas, pertahankan pesan yang sedang dilihat.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && prependFrom.current !== null) {
      el.scrollTop += el.scrollHeight - prependFrom.current;
      prependFrom.current = null;
    }
  }, [messages]);

  useEffect(
    () =>
      subscribeWithAuth(`conversation:${initialContact.id}`, (channel, supabase) =>
        channel
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "messages", filter: `contact_id=eq.${initialContact.id}` },
            async (payload) => {
              const { data } = await supabase
                .from("messages")
                .select(MESSAGE_COLUMNS)
                .eq("id", (payload.new as { id: string }).id)
                .single()
                .overrideTypes<Pick<InboxMessage, "media_status">>();
              if (!data) return;
              setMessages((current) =>
                current.some((m) => m.id === data.id)
                  ? current
                  : [...current, data].sort((a, b) => a.dikirim_pada.localeCompare(b.dikirim_pada)),
              );
            },
          )
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "messages", filter: `contact_id=eq.${initialContact.id}` },
            (payload) => {
              // Pesan diedit atau ditarik pengirimnya, atau medianya selesai diunduh.
              const updated = payload.new as InboxMessage;
              setMessages((current) =>
                current.map((m) =>
                  m.id === updated.id
                    ? {
                        ...m,
                        tipe: updated.tipe,
                        isi: updated.isi,
                        diedit_pada: updated.diedit_pada,
                        dihapus_pada: updated.dihapus_pada,
                        media_mime: updated.media_mime,
                        nama_file: updated.nama_file,
                        media_status: updated.media_status,
                        media_size: updated.media_size,
                      }
                    : m,
                ),
              );
            },
          )
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "contacts", filter: `id=eq.${initialContact.id}` },
            (payload) => setContact(payload.new as InboxContact),
          ),
      ),
    [initialContact.id],
  );

  // Gulir ke bawah saat dibuka dan saat pesan terbaru bertambah (bukan saat
  // pesan lama dimuat).
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [lastId]);

  const name = contact.nama ?? formatPhone(contact.nomor_hp);
  const numberById = useMemo(() => Object.fromEntries(numbers.map((n) => [n.id, n])), [numbers]);
  const viaNumber = contact.wa_number_id_terakhir ? numberById[contact.wa_number_id_terakhir] : undefined;
  // Satu thread = satu nomor sales. Pelanggan yang sama di nomor lain punya
  // thread sendiri; Owner/Supervisor melihat tautannya.
  const others = canAssign ? otherThreads : [];
  const memberName = (id: string | null) => members.find((m) => m.id === id)?.nama ?? null;

  const currentStage = stages.find((s) => s.id === contact.stage_id);
  const status = responseStatus(contact, now, thresholds);

  return (
    // Satu markup untuk semua layar: HP bertumpuk (ringkasan → panel → pesan);
    // xl jadi grid dua kolom, panel info pindah ke kanan sehingga tidak ada
    // apa pun di atas pesan selain header.
    <section
      aria-label="Percakapan"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card md:my-3 md:mr-3 md:rounded-2xl xl:grid xl:grid-cols-[minmax(0,1fr)_300px] xl:grid-rows-[auto_minmax(0,1fr)_auto] xl:gap-x-3 xl:rounded-none xl:bg-transparent"
    >
      <div aria-hidden className="hidden rounded-2xl bg-card xl:col-start-1 xl:row-start-1 xl:row-end-4 xl:block" />

      <div className="flex shrink-0 flex-col gap-0.5 px-2 pt-1 pb-1.5 hairline-b md:gap-1.5 md:px-4 md:pt-3 md:pb-2.5 xl:col-start-1 xl:row-start-1 xl:flex-row xl:flex-wrap xl:items-center xl:justify-between xl:gap-x-4 xl:gap-y-2 xl:px-5 xl:pb-3">
        <div className="grid min-w-0 grid-cols-[68px_minmax(0,1fr)_68px] items-center md:flex md:gap-3">
          <Link
            href={`/w/${slug}/inbox${listQuery}`}
            aria-label="Kembali ke daftar"
            className="flex h-10 items-center rounded-full text-base font-medium text-attention-text pointer-coarse:h-11 md:hidden"
          >
            <ChevronLeft aria-hidden className="size-6 shrink-0" />
            Inbox
          </Link>
          <span
            aria-hidden
            className="hidden size-[38px] shrink-0 items-center justify-center rounded-full bg-muted text-[13px] font-semibold md:flex"
          >
            {initials(name)}
          </span>
          <div className="flex min-w-0 flex-col items-center text-center md:items-start md:text-left">
            <h2 className="max-w-full truncate text-base leading-tight font-bold">{name}</h2>
            <span className="max-w-full truncate text-xs leading-4 text-muted-foreground">
              {formatPhone(contact.nomor_hp)}
              {viaNumber && ` · via ${viaNumber.label}`}
            </span>
          </div>
        </div>
        <StageSteps
          slug={slug}
          contactId={contact.id}
          value={contact.stage_id}
          stages={stages}
          className="hidden max-w-full xl:flex"
        />
        {currentStage && currentStage.tipe !== "normal" && (
          <Badge variant={currentStage.tipe === "closing" ? "default" : "destructive"} className="hidden xl:inline-flex">
            {currentStage.nama}
          </Badge>
        )}
        {/* HP: ringkasan satu baris; ketuk untuk membuka info & tindakan. */}
        <button
          type="button"
          aria-expanded={infoOpen}
          aria-controls={infoId}
          aria-label={infoOpen ? "Tutup info & tindakan" : "Buka info & tindakan"}
          data-testid="conversation-info-toggle"
          onClick={() => setInfoOpen((open) => !open)}
          className="flex min-h-8 min-w-0 items-center gap-1.5 rounded-lg px-1 text-left pointer-coarse:min-h-11 xl:hidden"
        >
          {currentStage && (
            <Badge variant={currentStage.tipe === "closing" ? "default" : currentStage.tipe === "lost" ? "destructive" : "neutral"}>
              {currentStage.nama}
            </Badge>
          )}
          <span suppressHydrationWarning className="flex shrink-0 items-center [&_svg]:hidden">
            <ResponseBadge status={status} />
          </span>
          <span className="min-w-[50px] truncate rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-label-secondary">
            {contact.sumber === "ctwa" ? `Iklan · ${adName ?? contact.ad_id ?? "—"}` : "Organik"}
          </span>
          {others.length > 0 && (
            <Badge variant="neutral">
              <Users aria-hidden />+{others.length}
              <span className="sr-only"> thread lain</span>
            </Badge>
          )}
          {notesLabel && (
            <Badge variant="neutral" data-testid="notes-count" title={notesLabel}>
              <StickyNote aria-hidden />
              {/* Ringkas di HP: angka saja, teks lengkap untuk pembaca layar. */}
              <span>
                {notes.length}
                <span className="sr-only"> catatan</span>
              </span>
            </Badge>
          )}
          <ChevronDown
            aria-hidden
            className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-ios", infoOpen && "rotate-180")}
          />
        </button>
      </div>

      <div
        id={infoId}
        className={cn(
          "max-h-[60dvh] shrink-0 flex-col gap-4 overflow-y-auto bg-background px-4 py-4 xl:col-start-2 xl:row-start-1 xl:row-end-4 xl:flex xl:max-h-none xl:min-h-0 xl:bg-transparent xl:px-0 xl:py-0",
          infoOpen ? "flex" : "hidden",
        )}
      >
        {currentStage?.tipe === "normal" && (
          <DealButtons slug={slug} contactId={contact.id} contactName={name} repeat={contact.jumlah_closing > 0} />
        )}

        <GroupedSection
          label="Status"
          footer={`Batas: menunggu ${thresholds.kuning} mnt · terlambat ${thresholds.merah} mnt`}
        >
          <GroupedList>
            <ListRow
              label="Tanggapan"
              value={
                <span suppressHydrationWarning>
                  {status ? <ResponseBadge status={status} /> : "—"}
                </span>
              }
            />
            <ListRow className={cn(currentStage?.tipe === "normal" && "xl:hidden")}>
              <span className="shrink-0">Stage</span>
              <span className="flex min-w-0 flex-1 justify-end">
                <StageSelect slug={slug} contactId={contact.id} value={contact.stage_id} stages={stages} />
              </span>
            </ListRow>
            <ListRow>
              <span className="shrink-0">CS</span>
              <span className="flex min-w-0 flex-1 justify-end">
                <AssignSelect
                  slug={slug}
                  contactId={contact.id}
                  value={contact.assigned_to}
                  members={members}
                  canAssign={canAssign}
                  className="min-w-0"
                />
              </span>
            </ListRow>
            {contact.jumlah_closing > 0 && (
              <ListRow>
                <CustomerBadge jumlah={contact.jumlah_closing} total={contact.total_closing} />
              </ListRow>
            )}
            <ListRow label="Detail & catatan" chevron render={<Link href={`/w/${slug}/kontak/${contact.id}`} />} />
          </GroupedList>
        </GroupedSection>

        <GroupedSection label="Iklan">
          <GroupedList className="gap-0.5 px-4 py-3">
            <span className="text-xs text-muted-foreground">Atribusi (first-touch)</span>
            <span className="text-[15px] leading-5 font-semibold [overflow-wrap:anywhere]">{adName ?? "Organik / Tidak diketahui"}</span>
            <span className="text-[13px] leading-[18px] break-words text-muted-foreground">
              {contact.sumber === "ctwa" ? `ID iklan ${contact.ad_id ?? "—"}` : "Chat ini tidak membawa data referral iklan."}
            </span>
          </GroupedList>
        </GroupedSection>

        {others.length > 0 && (
          <nav aria-label="Thread lain pelanggan ini" data-testid="other-threads" className="flex flex-col gap-1.5">
            <span className="type-section-label px-4">
              Juga chat dengan<span className="sr-only">:</span>
            </span>
            <GroupedList>
              {others.map((t) => {
                const n = t.waNumberId ? numberById[t.waNumberId] : undefined;
                const label = n?.label ?? "Nomor lain";
                const cs = memberName(t.assignedTo);
                const stage = stages.find((s) => s.id === t.stageId)?.nama;
                return (
                  <div key={t.contactId} className="group/row flex items-center pl-4">
                    <NumberMonogram label={label} className="mr-3 size-6 text-[11px]" />
                    <span className="flex min-h-11 min-w-0 flex-1 items-center gap-2 pr-3 group-not-last/row:hairline-b">
                      <Link
                        href={`/w/${slug}/inbox/${t.contactId}${listQuery}`}
                        title={cs ? `CS ${cs}` : undefined}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg text-[15px] transition-ios hover:opacity-70"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {label}
                          {stage && <span className="text-muted-foreground"> · {stage}</span>}
                        </span>
                        <span className="inline-flex shrink-0 items-center text-[13px] font-semibold text-attention-text">
                          Buka
                          <ChevronRight aria-hidden className="size-3.5" />
                        </span>
                      </Link>
                      {t.notes > 0 && (
                        <Link
                          href={`/w/${slug}/kontak/${t.contactId}`}
                          data-testid="other-thread-notes"
                          aria-label={`Catatan di thread ${label}: ${t.notes}`}
                          className="relative inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-muted px-2 text-xs font-semibold text-label-secondary transition-ios after:absolute after:-inset-2 hover:bg-fill"
                        >
                          <StickyNote aria-hidden className="size-3" />
                          {t.notes}
                        </Link>
                      )}
                    </span>
                  </div>
                );
              })}
            </GroupedList>
          </nav>
        )}

        <ConversationNotes
          slug={slug}
          contactId={contact.id}
          notes={notes}
          onAdded={noteAdded}
          onRemoved={noteRemoved}
          people={people}
          currentUserId={userId}
          isOwner={isOwner}
        />
      </div>

      {/* overflow-wrap diwariskan ke gelembung: URL/kata panjang dipatahkan, tidak membuat gulir horizontal. */}
      <div
        ref={scrollRef}
        data-testid="message-list"
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto px-4 py-3 [overflow-wrap:anywhere] md:px-5 md:py-4 xl:col-start-1 xl:row-start-2"
      >
        {hasOlder && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadOlder()}
            disabled={olderState === "loading"}
            className="self-center"
          >
            <History aria-hidden />
            {olderState === "loading" ? "Memuat…" : olderState === "error" ? "Gagal memuat, coba lagi" : "Muat pesan lama"}
          </Button>
        )}
        {!hasOlder && messages.length > 0 && (
          <p className="self-center text-xs text-muted-foreground">Awal percakapan yang tersimpan</p>
        )}
        {!messages.length && (
          <p className="m-auto max-w-xs text-center text-sm text-muted-foreground">
            Belum ada pesan tersimpan untuk kontak ini. Pesan baru akan muncul di sini.
          </p>
        )}
        {messages.map((m, i) => {
          const out = m.arah === "keluar";
          const showDay = i === 0 || !isSameDay(messages[i - 1]!.dikirim_pada, m.dikirim_pada);
          const isMedia = MEDIA_TYPES.has(m.tipe);
          const bubble = cn(
            "rounded-2xl px-3.5 py-[9px] text-base leading-[21px] whitespace-pre-line md:text-[15px]",
            out ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
          );
          return (
            <Fragment key={m.id}>
              {showDay && (
                <div className="self-center pt-2 pb-1 text-xs font-semibold text-muted-foreground" suppressHydrationWarning>
                  {formatDayLabel(m.dikirim_pada, new Date(now))}
                </div>
              )}
              <div
                className={cn(
                  "flex max-w-[78%] min-w-0 flex-col gap-1 md:max-w-[68%]",
                  out ? "items-end self-end" : "items-start self-start",
                )}
              >
                {m.dihapus_pada ? (
                  <span className="flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-sm text-muted-foreground italic ring-1 ring-separator ring-inset">
                    <Ban aria-hidden className="size-4 shrink-0" />
                    Pesan dihapus
                  </span>
                ) : (
                  <>
                    {isMedia && <MessageMedia message={m} />}
                    {m.isi && <span className={bubble}>{m.isi}</span>}
                    {!m.isi && !isMedia && <span className={cn(bubble, "italic")}>Pesan {m.tipe}</span>}
                  </>
                )}
                <span className="px-1 text-[11px] leading-[14px] text-muted-foreground">
                  {out ? "CS · dari HP · " : ""}
                  {formatClock(m.dikirim_pada)}
                  {m.diedit_pada && !m.dihapus_pada ? " · diedit" : ""}
                  {m.dari_history ? " · riwayat" : ""}
                </span>
              </div>
            </Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div className="mx-3 mb-2 flex shrink-0 items-center gap-2 rounded-xl bg-muted px-3 py-1.5 text-xs text-muted-foreground md:mx-4 md:mb-4 md:px-3.5 md:py-2.5 md:text-[13px] xl:col-start-1 xl:row-start-3">
        <Smartphone aria-hidden className="size-4 shrink-0" />
        <span className="truncate">Dibalas dari WhatsApp Business di HP · muncul di sini otomatis</span>
      </div>
    </section>
  );
}