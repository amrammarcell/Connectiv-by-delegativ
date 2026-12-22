"use client";

import { ALASAN_LABEL, ALASAN_LOST, type AlasanLost } from "@/lib/deals";
import { cn } from "@/lib/utils";

// Isian nominal "Rp" dan daftar alasan Lost, dipakai dialog tandai dan koreksi.
export function AmountInput({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <div
      className={cn(
        "flex h-12 items-center gap-2 rounded-[10px] bg-fill px-3.5 transition-ios focus-within:bg-card focus-within:ring-2 focus-within:ring-ring",
        className,
      )}
    >
      <span className="font-semibold text-muted-foreground">Rp</span>
      <input
        inputMode="numeric"
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-lg font-semibold tabular-nums outline-none placeholder:text-muted-foreground"
        {...props}
      />
    </div>
  );
}

export function ReasonList({
  legend,
  name,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  value: AlasanLost | null;
  onChange: (value: AlasanLost) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="flex flex-col overflow-hidden rounded-xl bg-muted">
        {ALASAN_LOST.map((a) => (
          <label
            key={a}
            className="group/reason flex cursor-pointer items-center gap-3 pl-3.5 text-[15px] transition-ios has-checked:font-semibold has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset"
          >
            <input
              type="radio"
              name={name}
              value={a}
              checked={value === a}
              onChange={() => onChange(a)}
              className="size-4 shrink-0 accent-primary outline-none"
            />
            <span className="flex min-h-11 flex-1 items-center pr-3.5 group-not-last/reason:hairline-b">{ALASAN_LABEL[a]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
