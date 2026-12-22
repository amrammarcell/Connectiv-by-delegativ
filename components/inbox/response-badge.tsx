import { Clock } from "lucide-react";
import { LEVEL_CLASS, type ResponseStatus } from "@/lib/response-time";
import { cn } from "@/lib/utils";

// Oranye solid = terlambat, oranye lembut = menunggu, abu-abu = sudah dibalas.
// Teksnya selalu menyebut statusnya, jadi tidak bergantung pada warna.
export function ResponseBadge({ status, long = false }: { status: ResponseStatus | null; long?: boolean }) {
  if (!status) return null;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums",
        LEVEL_CLASS[status.level],
      )}
    >
      <Clock aria-hidden className="size-3 shrink-0" strokeWidth={2.5} />
      {long ? status.long : status.label}
    </span>
  );
}

// Versi ringkas untuk baris Inbox dan kartu Pipeline: hanya lamanya ("18 mnt");
// arti lengkapnya ada di title dan teks pembaca layar.
export function WaitPill({ status }: { status: ResponseStatus | null }) {
  if (!status?.waiting) return null;
  const late = status.level === "merah";
  return (
    <span
      title={status.long}
      suppressHydrationWarning
      className={cn(
        "shrink-0 text-xs leading-4 font-bold whitespace-nowrap tabular-nums",
        status.level === "hijau" ? "text-attention-text" : cn("rounded-full px-2 py-0.5", LEVEL_CLASS[status.level]),
      )}
    >
      <span className="sr-only">{late ? "Terlambat, menunggu " : "Menunggu "}</span>
      {status.label.replace("Menunggu ", "")}
    </span>
  );
}

// label = nama iklan (lihat adLabel di lib/inbox-filters.ts); diabaikan untuk organik.
export function SourceBadge({ sumber, label, className }: { sumber: "ctwa" | "organik"; label: string; className?: string }) {
  return (
    <span
      title={sumber === "ctwa" ? label : undefined}
      className={cn("block max-w-[220px] truncate text-[13px] text-muted-foreground", className)}
    >
      {sumber === "ctwa" ? `Iklan · ${label}` : "Organik"}
    </span>
  );
}
