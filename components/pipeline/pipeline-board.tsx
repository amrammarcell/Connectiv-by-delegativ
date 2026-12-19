"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import { moveContactStage } from "@/app/actions/contacts";
import { CustomerBadge } from "@/components/deals/customer-badge";
import { DealDialog } from "@/components/deals/deal-dialog";
import { NumberBadge, NumberDot } from "@/components/inbox/number-badge";
import { ResponseBadge, SourceBadge } from "@/components/inbox/response-badge";
import type { InboxContact, Lookup } from "@/components/inbox/types";
import { adLabel } from "@/lib/inbox-filters";
import { useNow } from "@/hooks/use-now";
import { ALASAN_LABEL, formatRupiah, latestDealByContact, type Deal, type DealStatus } from "@/lib/deals";
import { formatPhone, initials } from "@/lib/format";
import {
  applyThreadChange,
  cardForThread,
  cardsForStage,
  cursorFrom,
  cursorsFromInitial,
  DEFAULT_FILTERS,
  matchesFilters,
  mergeCards,
  shiftCount,
  sortKey,
  type Cursors,
  type PipelineContact,
  type PipelineCounts,
  type PipelineFilters,
  type PipelineThread,
} from "@/lib/pipeline";
import { closedContactIds, fetchCards, fetchCardsByIds, fetchCounts, fetchDeals } from "@/lib/pipeline-data";
import { responseStatus, type Thresholds } from "@/lib/response-time";
import { createClient } from "@/lib/supabase/client";
import { subscribeWithAuth } from "@/lib/supabase/realtime";
import { cn } from "@/lib/utils";
import type { WaNumberInfo } from "@/lib/wa-numbers";
import type { Member, Stage } from "@/lib/workspace-data";

const STAGE_DOT: Record<number, string> = { 0: "#98a2b3", 1: "#2e90fa", 2: "#7a5af8", 3: "#f79009" };
// Jeda sebelum pembaruan realtime digabung (impor riwayat bisa mengirim
// ribuan event berturut-turut).
const REALTIME_DEBOUNCE_MS = 800;

function dotColor(stage: Stage, index: number) {
  if (stage.tipe === "closing") return "#12b76a";
  if (stage.tipe === "lost") return "#f04438";
  return STAGE_DOT[index % 4];
}

type RealtimeContact = InboxContact & { dibuat_pada?: string | null };

export function PipelineBoard({
  slug,
  workspaceId,
  stages,
  members,
  initialContacts,
  initialCounts,
  initialCursors,
  initialDeals,
  thresholds,
  adNames,
  numbers = [],
  canFilterByCs,
}: {
  slug: string;
  workspaceId: string;
  stages: Stage[];
  members: Member[];
  initialContacts: PipelineContact[];
  initialCounts: PipelineCounts;
  initialCursors: Cursors;
  initialDeals: Deal[];
  thresholds: Thresholds;
  adNames: Lookup;
  // Nomor WA (warna tetap); badge dan filter nomor hanya tampil jika lebih dari satu.
  numbers?: WaNumberInfo[];
  canFilterByCs: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const multiNumber = numbers.length > 1;
  const numberById = Object.fromEntries((multiNumber ? numbers : []).map((n) => [n.id, n]));
  const [contacts, setContacts] = useState(initialContacts);
  const [counts, setCounts] = useState(initialCounts);
  const [cursors, setCursors] = useState(initialCursors);
  const [deals, setDeals] = useState(initialDeals);
  const [filters, setFilters] = useState<PipelineFilters>(DEFAULT_FILTERS);
  const [loadingStage, setLoadingStage] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [dealTarget, setDealTarget] = useState<{ contact: PipelineContact; kind: DealStatus } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [, startTransition] = useTransition();
  const now = useNow();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const memberName = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m.nama])), [members]);
  const stageById = useMemo(() => Object.fromEntries(stages.map((s) => [s.id, s])), [stages]);
  const closedStages = useMemo(() => new Set(stages.filter((s) => s.tipe !== "normal").map((s) => s.id)), [stages]);
  const dealByContact = useMemo(() => latestDealByContact(deals), [deals]);
  const normalStages = stages.filter((s) => s.tipe === "normal");
  const firstStageId = normalStages[0]?.id;
  const activeContact = activeId ? contacts.find((c) => c.id === activeId) : undefined;
  const threadLabel = (t: Pick<PipelineThread, "wa_number_id" | "assigned_to">) =>
    (t.wa_number_id ? numberById[t.wa_number_id]?.label : undefined) ??
    (t.assigned_to ? memberName[t.assigned_to] : undefined) ??
    "Nomor lain";

  // Nilai terbaru untuk callback realtime (langganan dibuat sekali per workspace).
  const live = useRef({ filters, contacts, closedStages, dealByContact });
  useEffect(() => {
    live.current = { filters, contacts, closedStages, dealByContact };
  });

  // Nomor permintaan muat ulang: hasil permintaan lama (filter sudah berganti) diabaikan.
  const generation = useRef(0);

  const addDeals = useCallback(
    async (cards: PipelineContact[]) => {
      const ids = closedContactIds(cards, live.current.closedStages);
      if (ids.length === 0) return;
      const rows = await fetchDeals(supabase, ids);
      setDeals((current) => {
        const known = new Set(current.map((d) => d.id));
        return [...current, ...rows.filter((d) => !known.has(d.id))];
      });
    },
    [supabase],
  );

  // Pembaruan realtime digabung: kontak yang belum termuat diperiksa lewat
  // filter yang sama di SQL (termasuk "hanya riwayat"), lalu jumlah dimuat ulang.
  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async () => {
    timer.current = null;
    const gen = generation.current;
    const f = live.current.filters;
    const ids = [...pending.current];
    pending.current.clear();
    try {
      const [rows, fresh] = await Promise.all([
        ids.length ? fetchCardsByIds(supabase, workspaceId, f, ids) : Promise.resolve([]),
        fetchCounts(supabase, workspaceId, f),
      ]);
      if (gen !== generation.current) return;
      setContacts((current) => mergeCards(current, rows));
      setCounts(fresh);
      await addDeals(rows);
    } catch {
      // Pembaruan berikutnya (atau muat ulang halaman) memperbaiki tampilan.
    }
  }, [supabase, workspaceId, addDeals]);
  const schedule = useCallback(
    (id?: string) => {
      if (id) pending.current.add(id);
      if (!timer.current) timer.current = setTimeout(flush, REALTIME_DEBOUNCE_MS);
    },
    [flush],
  );
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Perpindahan stage, chat baru, dan Closing/Lost oleh user lain langsung terlihat.
  useEffect(
    () =>
      subscribeWithAuth(`pipeline:${workspaceId}`, (channel) =>
        channel
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "contacts", filter: `workspace_id=eq.${workspaceId}` },
            (payload) => {
              if (payload.eventType === "DELETE") {
                const id = (payload.old as { id: string }).id;
                const card = cardForThread(live.current.contacts, id);
                setContacts((current) =>
                  current
                    .filter((c) => c.id !== id)
                    .map((c) => (c.threads.some((t) => t.id === id) ? { ...c, threads: c.threads.filter((t) => t.id !== id) } : c)),
                );
                // Thread lain pelanggan itu mungkin menjadi kartu sendiri.
                schedule(card && card.id !== id ? card.id : undefined);
                for (const t of card?.threads ?? []) if (t.id !== id) pending.current.add(t.id);
                return;
              }
              const row = payload.new as RealtimeContact;
              const { filters: f, contacts: loaded, closedStages: closed, dealByContact: latest } = live.current;
              const card = cardForThread(loaded, row.id);
              if (!card) {
                // Belum termuat: chat baru, kontak dipindah ke sini, atau impor riwayat.
                schedule(row.id);
                return;
              }
              if (card.threads.length > 1) {
                // Kartu pelanggan dengan beberapa thread: chip langsung diperbarui,
                // lalu kartunya dimuat ulang (thread utama dan kolom bisa berganti).
                setContacts((current) =>
                  current.map((c) =>
                    c.id === card.id
                      ? {
                          ...applyThreadChange(c, row.id, { stage_id: row.stage_id, assigned_to: row.assigned_to }),
                          ...(row.id === c.id
                            ? {
                                pesan_terakhir_pada: row.pesan_terakhir_pada,
                                pesan_terakhir_cuplikan: row.pesan_terakhir_cuplikan,
                                arah_pesan_terakhir: row.arah_pesan_terakhir,
                                menunggu_balasan_sejak: row.menunggu_balasan_sejak,
                              }
                            : {}),
                        }
                      : c,
                  ),
                );
                schedule(row.id);
                return;
              }
              setContacts((current) =>
                matchesFilters(row, f)
                  ? current.map((c) =>
                      c.id === row.id
                        ? { ...c, ...row, urut: sortKey(row, closed.has(row.stage_id ?? ""), latest[row.id]?.pada) }
                        : c,
                    )
                  : current.filter((c) => c.id !== row.id),
              );
              schedule();
            },
          )
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "deals", filter: `workspace_id=eq.${workspaceId}` },
            (payload) => {
              const deal = payload.new as Deal;
              setDeals((current) => [...current, deal]);
              setContacts((current) =>
                current.map((c) => (c.id === deal.contact_id && Date.parse(deal.pada) > Date.parse(c.urut) ? { ...c, urut: deal.pada } : c)),
              );
              schedule();
            },
          )
          // Koreksi dan pembatalan deal.
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "deals", filter: `workspace_id=eq.${workspaceId}` },
            (payload) => {
              const row = payload.new as Deal;
              setDeals((current) => current.map((d) => (d.id === row.id ? row : d)));
              schedule();
            },
          ),
      ),
    [workspaceId, schedule],
  );

  // Filter berubah → semua kolom dan jumlah dimuat ulang dari awal.
  async function applyFilters(next: PipelineFilters) {
    setFilters(next);
    const gen = ++generation.current;
    setReloading(true);
    try {
      const [fresh, cards] = await Promise.all([
        fetchCounts(supabase, workspaceId, next),
        fetchCards(supabase, workspaceId, next),
      ]);
      if (gen !== generation.current) return;
      setContacts(cards);
      setCounts(fresh);
      setCursors(cursorsFromInitial(stages.map((s) => s.id), cards));
      await addDeals(cards);
    } catch (error) {
      if (gen === generation.current) setMessage({ tone: "error", text: `Gagal memuat pipeline: ${(error as Error).message}` });
    } finally {
      if (gen === generation.current) setReloading(false);
    }
  }

  async function loadMore(stageId: string) {
    const cursor = cursors[stageId];
    if (!cursor || loadingStage) return;
    const gen = generation.current;
    setLoadingStage(stageId);
    try {
      const rows = await fetchCards(supabase, workspaceId, filters, { stage: stageId, cursor });
      if (gen !== generation.current) return;
      setContacts((current) => mergeCards(current, rows));
      setCursors((current) => ({ ...current, [stageId]: cursorFrom(rows) }));
      await addDeals(rows);
    } catch (error) {
      setMessage({ tone: "error", text: `Gagal memuat kartu: ${(error as Error).message}` });
    } finally {
      setLoadingStage(null);
    }
  }

  function move(contact: PipelineContact, stageId: string) {
    const target = stageById[stageId];
    if (!target || contact.stage_id === stageId) return;
    // Closing wajib nilai dan Lost wajib alasan, jadi lewat dialog.
    if (target.tipe !== "normal") {
      setDealTarget({ contact, kind: target.tipe });
      return;
    }
    const previous = contact.stage_id;
    const name = contact.nama ?? formatPhone(contact.nomor_hp);
    const multi = contact.threads.length > 1;
    const urut = sortKey(contact, false);
    // Hanya thread utama kartu yang dipindah.
    setContacts((current) =>
      current.map((c) => (c.id === contact.id ? { ...applyThreadChange(c, contact.id, { stage_id: stageId }), urut } : c)),
    );
    setCounts((current) => shiftCount(current, previous, stageId));
    startTransition(async () => {
      const result = await moveContactStage(slug, contact.id, stageId);
      if (result.error) {
        setContacts((current) => current.map((c) => (c.id === contact.id ? { ...contact } : c)));
        setCounts((current) => (previous ? shiftCount(current, stageId, previous) : current));
        setMessage({ tone: "error", text: result.error });
      } else {
        setMessage({
          tone: "ok",
          text: multi
            ? `Thread ${threadLabel(contact.threads[0]!)} untuk ${name} dipindah ke ${target.nama}.`
            : `${name} dipindah ke ${target.nama}.`,
        });
        // Kartu pelanggan: thread utama dan kolom dihitung ulang di server.
        if (multi) schedule(contact.id);
      }
    });
  }

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function onDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const contact = contacts.find((c) => c.id === event.active.id);
    if (contact && event.over) move(contact, String(event.over.id));
  }

  const activeCount = normalStages.reduce((sum, s) => sum + (counts[s.id]?.total ?? 0), 0);
  const closingTotal = stages.reduce((sum, s) => sum + (s.tipe === "closing" ? (counts[s.id]?.nilai ?? 0) : 0), 0);
  const riwayatCount = firstStageId ? (counts[firstStageId]?.riwayat ?? 0) : 0;

  const chip = (active: boolean) =>
    cn(
      "flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold",
      active ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-secondary-foreground",
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 pt-3 sm:px-7 sm:pt-4">
        <p className="text-[13px] text-muted-foreground" data-testid="pipeline-summary">
          {activeCount.toLocaleString("id-ID")} kontak aktif · {formatRupiah(closingTotal)} closing · seret kartu atau pakai tombol di kartu
        </p>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
          {canFilterByCs && members.length > 0 && (
            <div role="group" aria-label="Filter CS" className="-mx-3 flex w-[calc(100%+1.5rem)] gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:flex-wrap sm:px-0 [&>*]:shrink-0">
              {[{ id: "", nama: "Semua" }, ...members].map((m) => (
                <button
                  key={m.id || "semua"}
                  type="button"
                  aria-pressed={filters.cs === m.id}
                  onClick={() => applyFilters({ ...filters, cs: m.id })}
                  className={chip(filters.cs === m.id)}
                >
                  {m.nama}
                </button>
              ))}
            </div>
          )}
          {multiNumber && (
            <div role="group" aria-label="Filter nomor WhatsApp" className="-mx-3 flex w-[calc(100%+1.5rem)] gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:flex-wrap sm:px-0 [&>*]:shrink-0">
              {[{ id: "", label: "Semua nomor", color: null as number | null }, ...numbers].map((n) => (
                <button
                  key={n.id || "semua"}
                  type="button"
                  aria-pressed={filters.nomor === n.id}
                  onClick={() => applyFilters({ ...filters, nomor: n.id })}
                  className={chip(filters.nomor === n.id)}
                >
                  {n.color !== null && <NumberDot color={n.color} />}
                  {n.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <p
        role="status"
        aria-live="polite"
        className={cn(
          "mx-4 mt-3 min-h-0 text-[13px] font-semibold sm:mx-7",
          message?.tone === "error" ? "text-destructive" : "text-primary",
        )}
      >
        {message?.text}
      </p>

      {/* id tetap supaya atribut aksesibilitas sama di server dan browser (hindari hydration mismatch). */}
      <DndContext
        id={`pipeline-${workspaceId}`}
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        {/* HP: kolom digeser horizontal satu per satu (snap). Laptop: semua kolom berdampingan. */}
        <div
          aria-busy={reloading}
          className={cn(
            "min-h-0 flex-1 snap-x snap-mandatory scroll-px-3 overflow-x-auto px-3 pt-3 pb-6 transition-opacity sm:snap-none sm:px-7",
            reloading && "opacity-60",
          )}
        >
          <div className="grid auto-cols-[82vw] grid-flow-col gap-3 sm:auto-cols-[minmax(210px,1fr)] sm:gap-3.5 lg:min-w-[1320px]">
            {stages.map((stage, index) => {
              const cards = cardsForStage(contacts, stage.id).filter((c) => matchesFilters(c, filters));
              const position = normalStages.findIndex((s) => s.id === stage.id);
              const total = counts[stage.id]?.total ?? cards.length;
              const hasMore = Boolean(cursors[stage.id]) && cards.length < total;
              return (
                <StageColumn
                  key={stage.id}
                  stage={stage}
                  color={dotColor(stage, index)}
                  count={total}
                  empty={cards.length === 0}
                  total={stage.tipe === "closing" ? counts[stage.id]?.nilai : undefined}
                  notice={
                    stage.id === firstStageId && riwayatCount > 0 ? (
                      <button
                        type="button"
                        aria-pressed={filters.riwayat}
                        data-testid="riwayat-toggle"
                        onClick={() => applyFilters({ ...filters, riwayat: !filters.riwayat })}
                        title="Kontak dari impor riwayat chat yang belum pernah chat lagi sejak nomor tersambung"
                        className="mx-1 w-fit text-left text-xs font-semibold text-primary hover:underline"
                      >
                        {filters.riwayat
                          ? `Sembunyikan ${riwayatCount.toLocaleString("id-ID")} dari riwayat chat`
                          : `+${riwayatCount.toLocaleString("id-ID")} dari riwayat chat`}
                      </button>
                    ) : null
                  }
                >
                  {cards.map((c) => (
                    <ContactCard
                      key={c.id}
                      slug={slug}
                      contact={c}
                      stage={stage}
                      deal={dealByContact[c.id]}
                      assignee={c.assigned_to ? memberName[c.assigned_to] : undefined}
                      adName={adLabel(c.ad_id, c.referral_headline, adNames)}
                      number={c.wa_number_id_terakhir ? numberById[c.wa_number_id_terakhir] : undefined}
                      threads={c.threads.map((t) => ({
                        id: t.id,
                        label: threadLabel(t),
                        color: t.wa_number_id ? numberById[t.wa_number_id]?.color : undefined,
                        stage: t.stage_id ? stageById[t.stage_id]?.nama : undefined,
                      }))}
                      status={stage.tipe === "normal" ? responseStatus(c, now, thresholds) : null}
                      nextStage={position >= 0 ? normalStages[position + 1] : undefined}
                      onMove={(stageId) => move(c, stageId)}
                      onDeal={(kind) => setDealTarget({ contact: c, kind })}
                    />
                  ))}
                  {hasMore && (
                    <button
                      type="button"
                      onClick={() => loadMore(stage.id)}
                      disabled={loadingStage === stage.id}
                      className="min-h-9 rounded-lg border border-input bg-card px-3 text-xs font-semibold text-secondary-foreground hover:bg-muted disabled:opacity-60"
                    >
                      {loadingStage === stage.id ? "Memuat…" : `Muat lebih (${(total - cards.length).toLocaleString("id-ID")} lagi)`}
                    </button>
                  )}
                </StageColumn>
              );
            })}
          </div>
        </div>
        <DragOverlay>
          {activeContact ? (
            <div className="rotate-2 rounded-xl border bg-card p-3 text-sm font-semibold shadow-lg">
              {activeContact.nama ?? formatPhone(activeContact.nomor_hp)}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <DealDialog
        slug={slug}
        contactId={dealTarget?.contact.id ?? ""}
        contactName={
          dealTarget
            ? `${dealTarget.contact.nama ?? formatPhone(dealTarget.contact.nomor_hp)}${
                dealTarget.contact.threads.length > 1 ? ` · thread ${threadLabel(dealTarget.contact.threads[0]!)}` : ""
              }`
            : ""
        }
        kind={dealTarget?.kind ?? null}
        repeat={(dealTarget?.contact.jumlah_closing ?? 0) > 0}
        onOpenChange={(open) => !open && setDealTarget(null)}
        onDone={(text) => setMessage({ tone: "ok", text })}
      />
    </div>
  );
}

function StageColumn({
  stage,
  color,
  count,
  empty,
  total,
  notice,
  children,
}: {
  stage: Stage;
  color: string;
  count: number;
  empty: boolean;
  total?: number;
  notice?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  return (
    <section
      ref={setNodeRef}
      aria-label={stage.nama}
      className={cn(
        "flex min-h-[420px] snap-start flex-col gap-2.5 rounded-2xl p-2.5 transition-colors sm:min-h-[520px]",
        stage.tipe === "normal" ? "bg-[#eef1f4]" : "bg-[#f0f2f5]",
        isOver && "bg-accent ring-2 ring-primary/40",
      )}
    >
      <div className="flex items-center gap-2 px-1 pt-1">
        <span aria-hidden className="size-2.5 rounded-full" style={{ background: color }} />
        <h2 className="text-sm font-bold">{stage.nama}</h2>
        <span data-testid="stage-count" className="rounded-full border bg-card px-2 text-xs text-muted-foreground">
          {count.toLocaleString("id-ID")}
        </span>
        {total ? <span className="ml-auto text-xs font-semibold text-[#05603a]">{formatRupiah(total)}</span> : null}
      </div>
      {notice}
      {children}
      {empty && <p className="px-2 py-4 text-center text-[13px] text-muted-foreground">Belum ada kontak</p>}
    </section>
  );
}

function ContactCard({
  slug,
  contact,
  stage,
  deal,
  assignee,
  adName,
  number,
  threads,
  status,
  nextStage,
  onMove,
  onDeal,
}: {
  slug: string;
  contact: InboxContact;
  stage: Stage;
  deal: Deal | undefined;
  assignee: string | undefined;
  adName: string;
  number: WaNumberInfo | undefined;
  // Semua thread pelanggan; yang pertama = thread utama (yang dipindah).
  threads: { id: string; label: string; color: number | undefined; stage: string | undefined }[];
  status: ReturnType<typeof responseStatus>;
  nextStage: Stage | undefined;
  onMove: (stageId: string) => void;
  onDeal: (kind: DealStatus) => void;
}) {
  const active = stage.tipe === "normal";
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: contact.id, disabled: !active });
  const name = contact.nama ?? formatPhone(contact.nomor_hp);
  const multi = threads.length > 1;
  const primary = threads[0];
  return (
    <article
      data-testid="pipeline-card"
      data-threads={threads.length}
      ref={setNodeRef}
      className={cn(
        "flex flex-col gap-2 rounded-xl border bg-card p-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        isDragging && "opacity-40",
      )}
    >
      <div className="flex items-start gap-2">
        {active && (
          <button
            type="button"
            aria-label={multi && primary ? `Seret thread ${primary.label} (${name})` : `Seret ${name}`}
            className="-ml-1 flex size-7 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"
            {...attributes}
            {...listeners}
          >
            <GripVertical aria-hidden className="size-4" />
          </button>
        )}
        <Link href={`/w/${slug}/inbox/${contact.id}`} className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground hover:underline">
          {name}
        </Link>
        <span
          title={assignee ? `Di-assign ke ${assignee}` : "Belum di-assign"}
          className={cn(
            "flex size-6.5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
            assignee ? "bg-[#dcebfe] text-[#1d4b8f]" : "border border-dashed text-muted-foreground",
          )}
        >
          {assignee ? initials(assignee) : "?"}
        </span>
      </div>
      <SourceBadge sumber={contact.sumber} label={adName} />
      <CustomerBadge jumlah={contact.jumlah_closing} total={contact.total_closing} />
      {multi ? (
        <ul aria-label="Sales yang menangani" className="flex flex-col gap-1">
          {threads.map((t, i) => (
            <li key={t.id} data-testid="thread-chip" className="flex min-w-0 items-center gap-1.5 text-xs">
              {t.color !== undefined ? <NumberDot color={t.color} /> : <span aria-hidden className="size-2 shrink-0 rounded-full bg-border" />}
              <Link href={`/w/${slug}/inbox/${t.id}`} className={cn("min-w-0 truncate hover:underline", i === 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
                {t.label} · {t.stage ?? "—"}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        number && <NumberBadge number={number} className="w-fit" />
      )}
      {status?.waiting && (
        <span suppressHydrationWarning>
          <ResponseBadge status={status} />
        </span>
      )}
      {stage.tipe === "closing" && deal?.nilai ? (
        <span className="text-[13px] font-bold text-[#05603a]">{formatRupiah(deal.nilai)}</span>
      ) : null}
      {stage.tipe === "lost" && deal?.alasan_lost ? (
        <span className="text-[13px] font-bold text-[#b42318]">{ALASAN_LABEL[deal.alasan_lost]}</span>
      ) : null}
      {active && (
        <div className="flex flex-wrap gap-1.5 border-t pt-2">
          {multi && primary && (
            <span data-testid="primary-thread-note" className="w-full text-[11px] text-muted-foreground">
              Pindahkan thread {primary.label}
            </span>
          )}
          {nextStage && (
            <button
              type="button"
              onClick={() => onMove(nextStage.id)}
              className="min-h-9 flex-auto rounded-lg border border-input bg-card px-2 text-xs font-semibold text-secondary-foreground hover:bg-muted"
            >
              Ke {nextStage.nama}
            </button>
          )}
          <button
            type="button"
            onClick={() => onDeal("closing")}
            className="min-h-9 flex-auto rounded-lg bg-primary px-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {contact.jumlah_closing > 0 ? "Order ulang" : "Closing"}
          </button>
          <button
            type="button"
            onClick={() => onDeal("lost")}
            className="min-h-9 flex-auto rounded-lg border border-input bg-card px-2 text-xs font-semibold text-destructive hover:bg-[#fef3f2]"
          >
            Lost
          </button>
        </div>
      )}
    </article>
  );
}
