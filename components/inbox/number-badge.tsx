import type { WaNumberInfo } from "@/lib/wa-numbers";
import { cn } from "@/lib/utils";

// Penanda sales/nomor: lingkaran hitam berisi inisial. Sales dibedakan lewat
// nama (selalu tertulis di sebelahnya), bukan warna. Inisial digambar lewat
// CSS supaya tidak ikut terbaca/tersalin sebagai teks label.
export function NumberMonogram({ label, className }: { label: string; className?: string }) {
  return (
    <span
      aria-hidden
      data-initial={(label.trim()[0] ?? "?").toUpperCase()}
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-primary text-[9px] leading-none font-bold text-primary-foreground before:content-[attr(data-initial)]",
        className,
      )}
    />
  );
}

// Chip netral "(R) Rizal" untuk kartu Pipeline.
export function NumberBadge({ number, className }: { number: Pick<WaNumberInfo, "label">; className?: string }) {
  return (
    <span
      data-testid="number-badge"
      title={`Nomor WhatsApp: ${number.label}`}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted py-0.5 pr-2.5 pl-1 text-xs font-medium text-label-secondary",
        className,
      )}
    >
      <NumberMonogram label={number.label} />
      <span className="truncate">{number.label}</span>
    </span>
  );
}
