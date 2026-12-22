"use client";

import { useParams } from "next/navigation";
import { Eye } from "lucide-react";
import { cn } from "@/lib/utils";

// Kolom kiri Inbox: judul + daftar percakapan. Di HP kolom ini mengisi layar
// dan disembunyikan saat percakapan terbuka (percakapan punya tombol kembali).
export function InboxColumn({ children }: { children: React.ReactNode }) {
  const { contactId } = useParams<{ contactId?: string }>();
  return (
    <div
      className={cn(
        "min-h-0 min-w-0 flex-col md:flex md:w-[320px] md:flex-none lg:w-[340px] xl:w-[360px]",
        contactId ? "hidden" : "flex flex-1",
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 px-4 pt-2 pb-2 md:pt-4">
        <h1 className="type-large-title">Inbox</h1>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-fill px-2.5 py-1 text-xs font-medium text-label-secondary">
          <Eye aria-hidden className="size-3.5" />
          Mirroring · hanya baca
        </span>
      </header>
      {children}
    </div>
  );
}
