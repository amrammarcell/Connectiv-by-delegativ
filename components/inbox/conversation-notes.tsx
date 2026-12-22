"use client";

import { useEffect, useId, useState, useTransition } from "react";

import { addContactNote, deleteContactNote } from "@/app/actions/contacts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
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
      className={cn("flex flex-col gap-1.5", className)}
    >
      <div className="flex items-center justify-between gap-2 px-4">
        <h2 id={headingId} className="type-section-label">
          Catatan internal{notes.length > 0 && ` (${notes.length})`}
        </h2>
        {notes.length > NOTES_PREVIEW && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
            className="relative text-xs font-semibold text-attention-text after:absolute after:-inset-2 hover:underline"
          >
            {expanded ? "Tampilkan lebih sedikit" : `Lihat semua (${notes.length})`}
          </button>
        )}
      </div>

      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          Tambah catatan
        </label>
        <Textarea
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
          placeholder="Tambah catatan…"
          className="max-h-40 min-h-11 flex-1 resize-none rounded-xl bg-card px-4"
        />
        <Button type="submit" size="lg" disabled={pending || !draft.trim()} className="px-4 text-sm">
          {pending ? "Menyimpan…" : "Simpan"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="px-4 text-xs font-medium text-destructive">
          {error}
        </p>
      )}

      <ul aria-label="Daftar catatan" className="flex flex-col overflow-hidden rounded-xl bg-card">
        {shown.map((n) => (
          <li
            key={n.id}
            data-testid="conversation-note"
            title={expanded ? undefined : n.isi}
            className="group/row pl-4"
          >
            <div className="flex flex-col gap-0.5 py-2.5 pr-4 group-not-last/row:hairline-b">
              <p className={cn("text-sm leading-5 [overflow-wrap:anywhere] whitespace-pre-line", !expanded && "line-clamp-3")}>{n.isi}</p>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span suppressHydrationWarning>
                  {(n.oleh_user && people[n.oleh_user]) || "Pengguna"} · {formatDateTime(n.pada)}
                </span>
                {canDeleteNote(n, currentUserId, isOwner) && (
                  <button
                    type="button"
                    disabled={pending}
                    className="relative font-semibold text-destructive after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline"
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
            </div>
          </li>
        ))}
        {!notes.length && <li className="px-4 py-3 text-[13px] text-muted-foreground">Belum ada catatan untuk thread ini.</li>}
      </ul>
    </section>
  );
}
