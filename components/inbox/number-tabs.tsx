"use client";

import { useEffect, useMemo, useState } from "react";
import { SegmentedControl, SegmentedCount, SegmentedItem } from "@/components/ui/segmented-control";
import { createClient } from "@/lib/supabase/client";
import { toNumberCounts, type NumberCounts, type WaNumberInfo } from "@/lib/wa-numbers";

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

  const tabs = [{ id: "", label: "Semua" }, ...numbers.map((n) => ({ id: n.id, label: n.label }))];

  return (
    <SegmentedControl aria-label="Nomor WhatsApp" data-testid="number-tabs">
      {tabs.map((t) => {
        const unread = counts?.[t.id] ?? 0;
        return (
          <SegmentedItem
            key={t.id || "semua"}
            active={selected === t.id}
            onClick={() => onSelect(t.id)}
            title={unread ? `${unread.toLocaleString("id-ID")} belum dibaca` : undefined}
            className="min-w-fit flex-auto"
          >
            <span>
              {t.label}
              {!t.id && <span className="sr-only"> nomor</span>}
            </span>
            {unread > 0 && (
              <SegmentedCount attention>
                {unread > 999 ? "999+" : unread.toLocaleString("id-ID")}
                <span className="sr-only"> belum dibaca</span>
              </SegmentedCount>
            )}
          </SegmentedItem>
        );
      })}
    </SegmentedControl>
  );
}