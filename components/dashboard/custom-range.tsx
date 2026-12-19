"use client";

import Form from "next/form";
import { useEffect, useId, useRef, useState } from "react";
import { CalendarRange } from "lucide-react";
import { MAX_RANGE_DAYS, validateCustomRange } from "@/lib/dashboard";
import { cn } from "@/lib/utils";

// Tombol "Kustom" + panel pilih tanggal (input date bawaan browser, ramah HP).
// Menerapkan lewat form GET (?dari=&sampai=) sehingga tautan bisa dibagikan
// dan tombol Back berfungsi; filter lain (nomor, CS, revenue) ikut sebagai
// input tersembunyi. Server tetap memvalidasi ulang (lib/dashboard.ts).
export function CustomRange({
  action,
  active,
  dari,
  sampai,
  today,
  keep,
}: {
  action: string;
  active: boolean;
  dari: string;
  sampai: string;
  // Hari ini menurut Asia/Jakarta (dari server, supaya tidak bergantung zona waktu perangkat).
  today: string;
  keep: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [start, setStart] = useState(dari);
  const [end, setEnd] = useState(sampai);
  const panelId = useId();
  const wrapper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (wrapper.current && !wrapper.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div ref={wrapper} className="contents">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-current={active ? "page" : undefined}
        onClick={() => {
          setOpen((v) => !v);
          setError(null);
        }}
        className={cn(
          "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold",
          active ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-secondary-foreground",
        )}
      >
        <CalendarRange aria-hidden className="size-3.5" />
        Kustom
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Pilih rentang tanggal"
          className="absolute top-full left-0 z-30 mt-2 w-full max-w-sm rounded-xl border bg-card p-4 shadow-lg"
        >
          <Form
            action={action}
            scroll={false}
            noValidate
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              const message = validateCustomRange(start, end, today);
              if (message) {
                e.preventDefault();
                setError(message);
                return;
              }
              setOpen(false);
            }}
          >
            {Object.entries(keep).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted-foreground">
                Dari tanggal
                <input
                  type="date"
                  name="dari"
                  required
                  value={start}
                  max={end && end < today ? end : today}
                  onChange={(e) => {
                    setStart(e.target.value);
                    setError(null);
                  }}
                  className="h-10 min-w-0 rounded-lg border border-input bg-background px-2 text-sm font-normal text-foreground"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted-foreground">
                Sampai tanggal
                <input
                  type="date"
                  name="sampai"
                  required
                  value={end}
                  min={start || undefined}
                  max={today}
                  onChange={(e) => {
                    setEnd(e.target.value);
                    setError(null);
                  }}
                  className="h-10 min-w-0 rounded-lg border border-input bg-background px-2 text-sm font-normal text-foreground"
                />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">Zona waktu WIB · maksimal {MAX_RANGE_DAYS} hari.</p>
            {error && (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-semibold text-secondary-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-[13px] font-semibold text-primary-foreground"
              >
                Terapkan
              </button>
            </div>
          </Form>
        </div>
      )}
    </div>
  );
}
