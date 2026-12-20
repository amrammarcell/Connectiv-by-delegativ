"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Ban, ChevronDown, History, Megaphone, Smartphone, StickyNote, Users } from "lucide-react";
import { useNow } from "@/hooks/use-now";
import { noteCountLabel, type ContactNote } from "@/lib/contact-notes";
import { formatClock, formatDayLabel, formatPhone, initials, isSameDay } from "@/lib/format";
import { responseStatus, type ResponseStatus, type Thresholds } from "@/lib/response-time";
import { createClient } from "@/lib/supabase/client";
import { subscribeWithAuth } from "@/lib/supabase/realtime";
import { cn } from "@/lib/utils";
import { AssignSelect, StageSelect } from "@/components/contacts/contact-controls";
import { CustomerBadge } from "@/components/deals/customer-badge";
import { DealButtons } from "@/components/deals/deal-dialog";
import type { Member, Stage } from "@/lib/workspace-data";
import type { WaNumberInfo } from "@/lib/wa-numbers";
import { ConversationNotes, useContactNotes } from "./conversation-notes";
import { NumberDot } from "./number-badge";
import { MEDIA_TYPES, MessageMedia } from "./message-media";
import { ResponseBadge } from "./response-badge";
import { MESSAGE_COLUMNS, MESSAGE_PAGE_SIZE, type InboxContact, type InboxMessage } from "./types";

// notes: jumlah catatan internal di thread itu.
export type OtherThread = { contactId: string; waNumberId: string | null; assignedTo: string | null; notes: number };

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
  // HP: panel info & tindakan (stage, CS, deal, atribusi) tertutup secara default.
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
    <section aria-label="Percakapan" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div className="flex flex-col gap-1.5 border-b bg-card px-2 pt-1.5 pb-2 sm:px-6 md:gap-2.5 md:py-3.5 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link
            href={`/w/${slug}/inbox${listQuery}`}
            aria-label="Kembali ke daftar"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted md:hidden"
          >
            <ArrowLeft aria-hidden className="size-5" />
          </Link>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#e0f2f1] text-[13px] font-bold text-primary md:size-11 md:text-[15px]">
            {initials(name)}
          </span>
          <div className="flex min-w-0 flex-col">
            <h2 className="truncate text-[15px] leading-tight font-bold md:text-[17px] md:leading-normal">{name}</h2>
            <span className="flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground md:text-[13px]">
              {formatPhone(contact.nomor_hp)}
              {viaNumber && (
                <>
                  {" · via "}
                  {numbers.length > 1 && <NumberDot color={viaNumber.color} />}
                  <span className="truncate">{viaNumber.label}</span>
                </>
              )}
            </span>
            <CustomerBadge jumlah={contact.jumlah_closing} total={contact.total_closing} className="mt-0.5 hidden md:inline-flex" />
          </div>
        </div>
        {/* HP: ringkasan satu baris; ketuk untuk membuka info & tindakan. */}
        <button
          type="button"
          aria-expanded={infoOpen}
          aria-controls={infoId}
          aria-label={infoOpen ? "Tutup info & tindakan" : "Buka info & tindakan"}
          data-testid="conversation-info-toggle"
          onClick={() => setInfoOpen((open) => !open)}
          className="flex min-h-8 min-w-0 items-center gap-1.5 rounded-lg px-1 text-left md:hidden"
        >
          {currentStage && (
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
                currentStage.tipe === "closing"
                  ? "bg-[#ecfdf3] text-[#05603a]"
                  : currentStage.tipe === "lost"
                    ? "bg-[#fef3f2] text-[#b42318]"
                    : "bg-muted text-secondary-foreground",
              )}
            >
              {currentStage.nama}
            </span>
          )}
          <span suppressHydrationWarning className="shrink-0">
            <ResponseBadge status={status} />
          </span>
          <span
            className={cn(
              "min-w-0 truncate rounded-full px-2 py-0.5 text-xs",
              contact.sumber === "ctwa" ? "bg-[#eef4ff] text-[#1d4b8f]" : "bg-muted text-muted-foreground",
            )}
          >
            {contact.sumber === "ctwa" ? `Iklan · ${adName ?? contact.ad_id ?? "—"}` : "Organik"}
          </span>
          {others.length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-secondary-foreground">
              <Users aria-hidden className="size-3" />+{others.length}
            </span>
          )}
          {notesLabel && (
            <span
              data-testid="notes-count"
              title={notesLabel}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#fffaeb] px-2 py-0.5 text-xs font-semibold text-[#93370d]"
            >
              <StickyNote aria-hidden className="size-3" />
              {/* Ringkas di HP: angka saja, teks lengkap untuk pembaca layar. */}
              {notes.length}
              <span className="sr-only"> catatan</span>
            </span>
          )}
          <ChevronDown
            aria-hidden
            className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform", infoOpen && "rotate-180")}
          />
        </button>
        {/* HP: hanya tampil saat dibuka. Laptop: md:contents → anak-anaknya ikut tata letak header seperti biasa. */}
        <div id={infoId} className={cn("max-h-[60dvh] flex-col gap-2.5 overflow-y-auto md:contents", infoOpen ? "flex" : "hidden")}>
          <CustomerBadge jumlah={contact.jumlah_closing} total={contact.total_closing} className="md:hidden" />
          <div className="flex flex-wrap items-start gap-2">
            <StageSelect slug={slug} contactId={contact.id} value={contact.stage_id} stages={stages} />
            <AssignSelect
              slug={slug}
              contactId={contact.id}
              value={contact.assigned_to}
              members={members}
              canAssign={canAssign}
              className="self-center"
            />
            <Link
              href={`/w/${slug}/kontak/${contact.id}`}
              className="inline-flex h-9 items-center rounded-lg border px-3 text-[13px] font-semibold whitespace-nowrap text-secondary-foreground hover:bg-muted"
            >
              Detail & catatan
            </Link>
            {currentStage?.tipe === "normal" && (
              <DealButtons slug={slug} contactId={contact.id} contactName={name} repeat={contact.jumlah_closing > 0} />
            )}
          </div>
          {others.length > 0 && (
            <nav
              aria-label="Thread lain pelanggan ini"
              data-testid="other-threads"
              className="flex w-full flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted-foreground lg:basis-full"
            >
              <Users aria-hidden className="size-3.5 shrink-0" />
              <span>Juga chat dengan:</span>
              {others.map((t, i) => {
                const n = t.waNumberId ? numberById[t.waNumberId] : undefined;
                const cs = memberName(t.assignedTo);
                return (
                  <Fragment key={t.contactId}>
                    {i > 0 && <span aria-hidden>·</span>}
                    <Link
                      href={`/w/${slug}/inbox/${t.contactId}${listQuery}`}
                      title={cs ? `CS ${cs}` : undefined}
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    >
                      {n && <NumberDot color={n.color} />}
                      {n?.label ?? "Nomor lain"}
                      {cs && <span className="font-normal text-muted-foreground">({cs})</span>}
                    </Link>
                    {t.notes > 0 && (
                      <Link
                        href={`/w/${slug}/kontak/${t.contactId}`}
                        data-testid="other-thread-notes"
                        aria-label={`Catatan di thread ${n?.label ?? "nomor lain"}: ${t.notes}`}
                        className="inline-flex items-center gap-0.5 rounded-full bg-[#fffaeb] px-1.5 text-xs font-semibold text-[#93370d] hover:underline"
                      >
                        <StickyNote aria-hidden className="size-3" />
                        {t.notes}
                      </Link>
                    )}
                  </Fragment>
                );
              })}
            </nav>
          )}
          {/* Catatan internal thread ini: HP di dalam panel, laptop sebaris penuh di header. */}
          <ConversationNotes
            className="w-full lg:basis-full"
            slug={slug}
            contactId={contact.id}
            notes={notes}
            onAdded={noteAdded}
            onRemoved={noteRemoved}
            people={people}
            currentUserId={userId}
            isOwner={isOwner}
          />
          {/* Kartu atribusi & waktu tanggapan (HP: di dalam panel; laptop: di bawah header). */}
          <InfoCards className="md:hidden" contact={contact} adName={adName} status={status} thresholds={thresholds} />
        </div>
      </div>

      <InfoCards className="hidden px-6 pt-4 md:grid" contact={contact} adName={adName} status={status} thresholds={thresholds} />

      {/* overflow-wrap diwariskan ke gelembung: URL/kata panjang dipatahkan, tidak membuat gulir horizontal. */}
      <div
        ref={scrollRef}
        data-testid="message-list"
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-x-hidden overflow-y-auto px-3 py-3 [overflow-wrap:anywhere] sm:px-6 md:py-5"
      >
        {hasOlder && (
          <button
            type="button"
            onClick={() => void loadOlder()}
            disabled={olderState === "loading"}
            className="inline-flex min-h-9 items-center gap-1.5 self-center rounded-full border bg-card px-3.5 text-[13px] font-semibold text-secondary-foreground hover:bg-muted disabled:opacity-60"
          >
            <History aria-hidden className="size-4" />
            {olderState === "loading" ? "Memuat…" : olderState === "error" ? "Gagal memuat, coba lagi" : "Muat pesan lama"}
          </button>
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
          return (
            <Fragment key={m.id}>
              {showDay && (
                <div className="self-center rounded-full bg-border px-3 py-1 text-xs text-secondary-foreground" suppressHydrationWarning>
                  {formatDayLabel(m.dikirim_pada, new Date(now))}
                </div>
              )}
              <div className={cn("flex", out ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "flex max-w-[78%] flex-col gap-1.5 rounded-2xl border px-3 py-2.5 text-sm leading-relaxed",
                    out ? "rounded-br-sm border-[#bfe3dc] bg-[#d9f0ec]" : "rounded-bl-sm bg-card",
                  )}
                >
                  {m.dihapus_pada ? (
                    <span className="flex items-center gap-1.5 text-muted-foreground italic">
                      <Ban aria-hidden className="size-4" />
                      Pesan dihapus
                    </span>
                  ) : (
                    <>
                  {MEDIA_TYPES.has(m.tipe) && <MessageMedia message={m} />}
                  {m.isi && <span className="whitespace-pre-line">{m.isi}</span>}
                  {!m.isi && !MEDIA_TYPES.has(m.tipe) && <span className="text-muted-foreground italic">Pesan {m.tipe}</span>}
                    </>
                  )}
                  <span className={cn("text-[11px] text-muted-foreground", out ? "self-end" : "self-start")}>
                    {out ? "CS · dari HP · " : ""}
                    {formatClock(m.dikirim_pada)}
                    {m.diedit_pada && !m.dihapus_pada ? " · diedit" : ""}
                    {m.dari_history ? " · riwayat" : ""}
                  </span>
                </div>
              </div>
            </Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-dashed border-[#98a2b3] bg-card px-3 py-1 text-xs text-secondary-foreground sm:mx-6 md:mb-5 md:gap-3 md:rounded-xl md:px-4 md:py-3 md:text-[13px]">
        <Smartphone aria-hidden className="size-4 shrink-0 md:size-5" />
        <span className="truncate md:hidden">Balas dari WhatsApp Business di HP · otomatis tampil di sini</span>
        <span className="hidden md:inline">CS membalas dari aplikasi WhatsApp Business di HP. Balasannya otomatis muncul di sini.</span>
      </div>
    </section>
  );
}

// Atribusi first-touch + waktu tanggapan. Laptop: dua kartu di bawah header.
// HP: bertumpuk di dalam panel info.
function InfoCards({
  contact,
  adName,
  status,
  thresholds,
  className,
}: {
  contact: InboxContact;
  adName: string | null;
  status: ResponseStatus | null;
  thresholds: Thresholds;
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] md:gap-3", className)}>
      <div className="flex items-start gap-3 rounded-xl border bg-card px-3.5 py-3">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-[10px]",
            contact.sumber === "ctwa" ? "bg-[#eef4ff] text-[#1d4b8f]" : "bg-muted text-muted-foreground",
          )}
        >
          <Megaphone aria-hidden className="size-[18px]" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">Atribusi (first-touch)</span>
          <span className="text-sm font-semibold">{adName ?? "Organik / Tidak diketahui"}</span>
          <span className="text-xs break-all text-muted-foreground">
            {contact.sumber === "ctwa" ? `ID iklan ${contact.ad_id ?? "—"}` : "Chat ini tidak membawa data referral iklan."}
          </span>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card px-3.5 py-3">
        <span className="text-xs text-muted-foreground">Waktu tanggapan</span>
        <span suppressHydrationWarning className="min-w-0 [&>span]:whitespace-normal">
          <ResponseBadge status={status} long />
        </span>
        <span className="text-xs text-muted-foreground">
          Batas: kuning {thresholds.kuning} mnt · merah {thresholds.merah} mnt
        </span>
      </div>
    </div>
  );
}
