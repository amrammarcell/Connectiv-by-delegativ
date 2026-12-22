"use client";

import { useRef, useState, useTransition } from "react";
import { addContactNote, deleteContactNote } from "@/app/actions/contacts";
import { SectionCard } from "@/components/section-card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/format";

export type Note = { id: string; isi: string; pada: string; oleh_user: string | null };

export function ContactNotes({
  slug,
  contactId,
  notes,
  people,
  currentUserId,
  isOwner,
}: {
  slug: string;
  contactId: string;
  notes: Note[];
  people: Record<string, string>;
  currentUserId: string;
  isOwner: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <SectionCard
      id="h-catatan"
      title="Catatan internal"
      description="Hanya terlihat oleh tim di Connectiv, tidak dikirim ke pelanggan."
    >
      <form
        ref={formRef}
        className="flex flex-col gap-3 p-4"
        action={(formData) =>
          startTransition(async () => {
            const result = await addContactNote(slug, contactId, String(formData.get("isi") ?? ""));
            setError(result.error);
            if (!result.error) formRef.current?.reset();
          })
        }
      >
        <label htmlFor="isi" className="sr-only">
          Catatan baru
        </label>
        <Textarea
          id="isi"
          name="isi"
          rows={3}
          maxLength={2000}
          required
          placeholder="Mis. minta dikirimi katalog warna, follow up Jumat"
          className="bg-muted"
        />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Menyimpan…" : "Simpan catatan"}
          </Button>
          {error && (
            <span role="alert" className="text-sm font-medium text-destructive">
              {error}
            </span>
          )}
        </div>
      </form>

      <ul className="flex flex-col pl-4 hairline-t">
        {notes.map((n) => (
          <li key={n.id} className="py-3 pr-4 not-last:hairline-b">
            <p className="text-[15px] leading-[21px] break-words whitespace-pre-line">{n.isi}</p>
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span suppressHydrationWarning>
                {(n.oleh_user && people[n.oleh_user]) ?? "Pengguna"} · {formatDateTime(n.pada)}
              </span>
              {(n.oleh_user === currentUserId || isOwner) && (
                <button
                  type="button"
                  disabled={pending}
                  className="-my-1 rounded-sm px-1 py-1 font-semibold text-destructive hover:underline pointer-coarse:-my-3 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                  onClick={() => {
                    if (confirm("Hapus catatan ini?")) {
                      startTransition(async () => setError((await deleteContactNote(slug, n.id)).error));
                    }
                  }}
                >
                  Hapus
                </button>
              )}
            </div>
          </li>
        ))}
        {!notes.length && <li className="py-3 pr-4 text-sm text-muted-foreground">Belum ada catatan.</li>}
      </ul>
    </SectionCard>
  );
}
