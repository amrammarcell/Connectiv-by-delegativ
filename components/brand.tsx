import { cn } from "@/lib/utils";

// Warna logo Connectiv (Konsep 2): "C" hitam dan titik oranye.
export const LOGO_INK = "#0a0a0a";
export const LOGO_ORANGE = "#ff6b00";

// Logo: busur "C" dengan ujung membulat dan titik oranye di celahnya.
// tone "light" = di atas latar terang (busur hitam), "dark" = latar gelap (busur putih).
export function LogoMark({ className, tone = "light" }: { className?: string; tone?: "dark" | "light" }) {
  return (
    <svg viewBox="0 0 92 100" aria-hidden className={cn("size-8 shrink-0", className)}>
      <path
        d="M61.2 28.8 A30 30 0 1 0 61.2 71.2"
        fill="none"
        stroke={tone === "dark" ? "#ffffff" : LOGO_INK}
        strokeWidth="18"
        strokeLinecap="round"
      />
      <circle cx="78" cy="50" r="10" fill={LOGO_ORANGE} />
    </svg>
  );
}

export function Brand({ className, tone = "light" }: { className?: string; tone?: "dark" | "light" }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <LogoMark tone={tone} className="size-7" />
      <span
        className={cn(
          "text-[17px] font-bold tracking-[-0.02em]",
          tone === "dark" ? "text-white" : "text-foreground",
        )}
      >
        Connectiv
      </span>
    </div>
  );
}
