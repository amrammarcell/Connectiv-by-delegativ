"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { numberColor, toNumberCounts, type NumberCounts, type WaNumberInfo } from "@/lib/wa-numbers";
import { NumberDot } from "./number-badge";

// Tab nomor WhatsApp di atas daftar Inbox. Hanya tampil jika workspace punya
// lebih dari satu nomor. Pilihan menulis filter `nomor` di URL (sama dengan
// pilihan "Nomor WhatsApp" di menu Filter).
export function NumberTabs({
  workspaceId,
  numbers,
  selected,
  onSelect,
  initialCounts,
  refreshKey,
}: {
  workspaceId: string;
  numbers: WaNumberInfo[];
  selected: string;
  onSelect: (id: string) => void;
  initialCounts: NumberCounts | null;
  // Berubah setiap ringkasan Inbox dimuat ulang → jumlah per nomor ikut dimuat ulang.
  refreshKey: unknown;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [counts, setCounts] = useState<NumberCounts | null>(initialCounts);
  const [firstKey] = useState(refreshKey);

  useEffect(() => {
    if (refreshKey === firstKey) return;
    let cancelled = false;
    supabase.rpc("inbox_number_summary", { ws: workspaceId }).then(({ data, error }) => {
      if (!cancelled && !error && data) setCounts(toNumberCounts(data));
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, workspaceId, refreshKey, firstKey]);

  if (numbers.length <= 1) return null;

  const tabs = [{ id: "", label: "Semua nomor", color: null as number | null }, ...numbers.map((n) => ({ id: n.id, label: n.label, color: n.color }))];

  return (
    <div
      role="group"
      aria-label="Nomor WhatsApp"
      data-testid="number-tabs"
      className="-mx-3 flex gap-1.5 overflow-x-auto border-b px-3 pb-2.5 [scrollbar-width:none] sm:-mx-4 sm:px-4"
    >
      {tabs.map((t) => {
        const active = selected === t.id;
        const unread = counts?.[t.id] ?? 0;
        const c = t.color === null ? null : numberColor(t.color);
        return (
          <button
            key={t.id || "semua"}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(t.id)}
            title={unread ? `${unread.toLocaleString("id-ID")} belum dibaca` : undefined}
            className={cn(
              "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-semibold whitespace-nowrap",
              active ? "border-foreground/70 bg-foreground/[0.04] text-foreground" : "border-transparent text-secondary-foreground hover:bg-muted",
            )}
            style={active && c ? { borderColor: c.dot, backgroundColor: c.bg, color: c.text } : undefined}
          >
            {t.color !== null && <NumberDot color={t.color} />}
            {t.label}
            {unread > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-[11px] leading-[18px] text-primary-foreground">
                {unread.toLocaleString("id-ID")}
                <span className="sr-only"> belum dibaca</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
