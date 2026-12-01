import { Repeat } from "lucide-react";
import { customerBadgeLabel } from "@/lib/deals";
import { cn } from "@/lib/utils";

// "Pelanggan lama · 2x order · Rp 1.250.000" dari agregat kontak.
export function CustomerBadge({
  jumlah,
  total,
  className,
}: {
  jumlah: number | null | undefined;
  total: number | null | undefined;
  className?: string;
}) {
  const label = customerBadgeLabel(jumlah, total);
  if (!label) return null;
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full items-center gap-1 truncate rounded-full bg-[#ecfdf3] px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-[#05603a]",
        className,
      )}
    >
      <Repeat aria-hidden className="size-3 shrink-0" strokeWidth={2.5} />
      {label}
    </span>
  );
}
