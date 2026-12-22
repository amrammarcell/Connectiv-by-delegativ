"use client";

import Form from "next/form";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedItem } from "@/components/ui/segmented-control";
import { MAX_RANGE_DAYS, validateCustomRange } from "@/lib/dashboard";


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
      <SegmentedItem
        active={active}
        aria-expanded={open}
        aria-controls={panelId}
        // Sejajar dengan tautan rentang: halaman aktif, bukan tombol tekan.
        aria-pressed={undefined}
        aria-current={active ? "page" : undefined}
        onClick={() => {
          setOpen((v) => !v);
          setError(null);
        }}
        className="min-w-fit flex-auto"
      >
        Kustom
      </SegmentedItem>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Pilih rentang tanggal"
          className="absolute top-full left-0 z-30 mt-2 w-full max-w-sm rounded-2xl bg-popover p-4 shadow-float duration-150 animate-in fade-in-0 slide-in-from-top-1 xl:right-0 xl:left-auto"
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
              <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                Dari tanggal
                <Input
                  type="date"
                  name="dari"
                  required
                  value={start}
                  max={end && end < today ? end : today}
                  onChange={(e) => {
                    setStart(e.target.value);
                    setError(null);
                  }}
                  className="h-11 px-2.5"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                Sampai tanggal
                <Input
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
                  className="h-11 px-2.5"
                />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">Zona waktu WIB · maksimal {MAX_RANGE_DAYS} hari.</p>
            {error && (
              <p role="alert" className="rounded-[10px] bg-destructive-soft px-3 py-2 text-[13px] text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Terapkan</Button>
            </div>
          </Form>
        </div>
      )}
    </div>
  );
}
