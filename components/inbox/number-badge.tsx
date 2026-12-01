import { numberColor, type WaNumberInfo } from "@/lib/wa-numbers";
import { cn } from "@/lib/utils";

// Titik warna nomor WA (warna tetap per nomor, lihat lib/wa-numbers.ts).
export function NumberDot({ color, className }: { color: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-full", className)}
      style={{ backgroundColor: numberColor(color).dot }}
    />
  );
}

// Badge kecil "● Label" untuk baris Inbox dan kartu Pipeline.
export function NumberBadge({ number, className }: { number: Pick<WaNumberInfo, "label" | "color">; className?: string }) {
  const c = numberColor(number.color);
  return (
    <span
      data-testid="number-badge"
      title={`Nomor WhatsApp: ${number.label}`}
      className={cn("inline-flex max-w-[160px] items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", className)}
      style={{ backgroundColor: c.bg, color: c.text }}
    >
      <NumberDot color={number.color} />
      <span className="truncate">{number.label}</span>
    </span>
  );
}
