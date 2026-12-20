"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { StickyNote } from "lucide-react";
import { addContactNote, deleteContactNote } from "@/app/actions/contacts";
import { Button } from "@/components/ui/button";
import {
  NOTES_PREVIEW,
  canDeleteNote,
  previewNotes,
  removeNote,
  sortNotes,
  upsertNote,
  type ContactNote,
} from "@/lib/contact-notes";
import { formatDateTime } from "@/lib/format";
import { subscribeWithAuth } from "@/lib/supabase/realtime";
import { cn } from "@/lib/utils";

// Catatan thread yang sedang dibuka, tetap terbarui: catatan orang lain masuk
// lewat realtime (RLS: hanya thread yang boleh dilihat), catatan sendiri
// langsung dari hasil aksi.
export function useContactNotes(contactId: string, initial: ContactNote[]) {
  const [notes, setNotes] = useState(() => sortNotes(initial));

  useEffect(
    () =>
      subscribeWithAuth(`notes:${contactId}`, (channel) =>
        channel
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "contact_notes", filter: `contact_id=eq.${contactId}` },
            (payload) => {
              const n = payload.new as ContactNote;
              setNotes((current) => upsertNote(current, { id: n.id, isi: n.isi, pada: n.pada, oleh_user: n.oleh_user }));
            },
          )
          // Event hapus tidak bisa difilter (hanya membawa id): abaikan id yang tidak ada.
          .on("postgres_changes", { event: "DELETE", schema: "public", table: "contact_notes" }, (payload) => {
            const id = (payload.old as { id?: string }).id;
            if (id) setNotes((current) => removeNote(current, id));
          }),
      ),
    [contactId],
  );

  return {
    notes,
    added: (note: ContactNote) => setNotes((current) => upsertNote(current, note)),
    removed: (id: string) => setNotes((current) => removeNote(current, id)),
  };
}

export function ConversationNotes({
  slug,
  contactId,
  notes,
  onAdded,
  onRemoved,
  people,
  currentUserId,
  isOwner,
  className,
}: {
  slug: string;
  contactId: string;
  notes: ContactNote[];
  onAdded: (note: ContactNote) => void;
  onRemoved: (id: string) => void;
  people: Record<string, string>;
  currentUserId: string;
  isOwner: boolean;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const headingId = useId();
  const inputId = useId();
  const shown = previewNotes(notes, expanded);

  function save() {
    const isi = draft.trim();
    if (!isi || pending) return;
    startTransition(async () => {
      const result = await addContactNote(slug, contactId, isi);
      setError(result.error);
      if (result.note) {
        onAdded(result.note);
        setDraft("");
      }
    });
  }

  return (
    <section
      aria-labelledby={headingId}
      data-testid="conversation-notes"
      className={cn("flex flex-col gap-2 rounded-xl border bg-card px-3.5 py-3 md:gap-1.5 md:py-2.5", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="flex items-center gap-1.5 text-[13px] font-bold">
          <StickyNote aria-hidden className="size-4 text-[#b54708]" />
          Catatan internal
          {notes.length > 0 && <span className="font-normal text-muted-foreground">({notes.length})</span>}
        </h3>
        {notes.length > NOTES_PREVIEW && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
            className="text-xs font-semibold text-primary hover:underline"
          >
            {expanded ? "Tampilkan lebih sedikit" : `Lihat semua (${notes.length})`}
          </button>
        )}
      </div>

      <form
        className="flex items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          Tambah catatan
        </label>
        <textarea
          id={inputId}
          rows={1}
          maxLength={2000}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Enter menyimpan, Shift+Enter baris baru.
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              save();
            }
          }}
          placeholder="Tambah catatan untuk tim"
          className="min-h-9 min-w-0 flex-1 resize-y rounded-lg border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <Button type="submit" disabled={pending || !draft.trim()} className="h-9">
          {pending ? "Menyimpan…" : "Simpan"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}

      <ul aria-label="Daftar catatan" className="flex max-h-64 flex-col gap-1.5 overflow-y-auto md:gap-1">
        {shown.map((n) => (
          <li
            key={n.id}
            data-testid="conversation-note"
            title={expanded ? undefined : n.isi}
            // Laptop: satu baris per catatan (isi · penulis · waktu) supaya header tetap pendek.
            className={cn("rounded-lg bg-muted/60 px-2.5 py-1.5", !expanded && "md:flex md:items-baseline md:gap-3 md:py-1")}
          >
            <p
              className={cn(
                "text-[13px] whitespace-pre-line",
                !expanded && "line-clamp-2 md:min-w-0 md:flex-1 md:truncate md:whitespace-nowrap",
              )}
            >
              {n.isi}
            </p>
            <div
              className={cn(
                "mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground",
                !expanded && "md:mt-0 md:shrink-0 md:justify-end",
              )}
            >
              <span suppressHydrationWarning>
                {(n.oleh_user && people[n.oleh_user]) || "Pengguna"} · {formatDateTime(n.pada)}
              </span>
              {canDeleteNote(n, currentUserId, isOwner) && (
                <button
                  type="button"
                  disabled={pending}
                  className="font-semibold text-destructive hover:underline"
                  onClick={() => {
                    if (!confirm("Hapus catatan ini?")) return;
                    startTransition(async () => {
                      const result = await deleteContactNote(slug, n.id);
                      setError(result.error);
                      if (!result.error) onRemoved(n.id);
                    });
                  }}
                >
                  Hapus
                </button>
              )}
            </div>
          </li>
        ))}
        {!notes.length && <li className="text-xs text-muted-foreground">Belum ada catatan untuk thread ini.</li>}
      </ul>
    </section>
  );
}
