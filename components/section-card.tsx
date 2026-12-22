import Link from "next/link";
import { cn } from "@/lib/utils";

// Bagian halaman gaya grouped iOS: label kapital kecil di atas kartu putih,
// keterangan di bawah label, tindakan (opsional) di kanan.
export function SectionCard({
  id,
  title,
  description,
  aside,
  footer,
  heading: Heading = "h2",
  className,
  cardClassName,
  children,
}: {
  id: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  aside?: React.ReactNode;
  footer?: React.ReactNode;
  heading?: "h1" | "h2";
  className?: string;
  cardClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex flex-col gap-2 px-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Heading id={id} className="type-section-label">
            {title}
          </Heading>
          {description && <p className="max-w-3xl text-[13px] leading-[18px] text-muted-foreground">{description}</p>}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      <div className={cn("flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-card", cardClassName)}>{children}</div>
      {footer && <p className="px-4 text-[13px] leading-[18px] text-muted-foreground">{footer}</p>}
    </section>
  );
}

// Pil filter berupa tautan (halaman Admin).
export function FilterPill({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex min-h-8 items-center rounded-full px-3 text-[13px] font-semibold transition-ios pointer-coarse:min-h-11",
        active ? "bg-primary text-primary-foreground" : "bg-fill text-label-secondary hover:bg-[#d8d8dd]",
      )}
    >
      {children}
    </Link>
  );
}

// Pesan informasi di dalam halaman. tone "attention" = perlu dilihat.
export function Notice({
  tone = "neutral",
  className,
  ...props
}: React.ComponentProps<"div"> & { tone?: "neutral" | "attention" | "destructive" }) {
  return (
    <div
      className={cn(
        "rounded-xl px-4 py-3 text-[13px] leading-[18px]",
        tone === "neutral" && "bg-card text-label-secondary",
        tone === "attention" && "bg-attention-soft text-foreground",
        tone === "destructive" && "bg-destructive-soft text-destructive",
        className,
      )}
      {...props}
    />
  );
}
