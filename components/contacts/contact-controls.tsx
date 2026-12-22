"use client";

import { useState, useTransition } from "react";
import { assignContact, moveContactStage } from "@/app/actions/contacts";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { SegmentedControl, SegmentedItem } from "@/components/ui/segmented-control";
import { PERAN_LABEL } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { Member, Stage } from "@/lib/workspace-data";


function useAction() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const run = (fn: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      setError((await fn()).error);
    });
  return { pending, error, run };
}

export function AssignSelect({
  slug,
  contactId,
  value,
  members,
  canAssign,
  className,
}: {
  slug: string;
  contactId: string;
  value: string | null;
  members: Member[];
  canAssign: boolean;
  className?: string;
}) {
  const { pending, error, run } = useAction();
  const current = members.find((m) => m.id === value);

  if (!canAssign) {
    return <span className={cn("text-sm", className)}>{current?.nama ?? "Belum di-assign"}</span>;
  }
  return (
    <span className={cn("flex flex-col gap-1", className)}>
      <NativeSelect
        aria-label="Assign ke CS"
        value={value ?? ""}
        disabled={pending}
        onChange={(e) => run(() => assignContact(slug, contactId, e.target.value || null))}
        className="w-full"
      >
        <option value="">Belum di-assign</option>
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.nama} · {PERAN_LABEL[m.peran]}
          </option>
        ))}
      </NativeSelect>
      {error && (
        <span role="alert" className="text-xs font-medium text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}

// Stage sebagai langkah bersegmen (laptop, header percakapan). Aksinya sama
// dengan StageSelect; tombol Closing/Lost tetap lewat dialog deal.
export function StageSteps({
  slug,
  contactId,
  value,
  stages,
  className,
}: {
  slug: string;
  contactId: string;
  value: string | null;
  stages: Stage[];
  className?: string;
}) {
  const { pending, error, run } = useAction();
  const current = stages.find((s) => s.id === value);
  if (current && current.tipe !== "normal") return null;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <SegmentedControl aria-label="Pindah stage" aria-busy={pending} className="bg-muted">
        {stages
          .filter((s) => s.tipe === "normal")
          .map((s) => (
            <SegmentedItem
              key={s.id}
              active={s.id === value}
              disabled={pending}
              onClick={() => s.id !== value && run(() => moveContactStage(slug, contactId, s.id))}
              className="min-h-7 min-w-fit flex-auto px-2.5 text-xs data-active:bg-primary data-active:text-primary-foreground data-active:shadow-none"
            >
              {s.nama}
            </SegmentedItem>
          ))}
      </SegmentedControl>
      {error && (
        <span role="alert" className="text-xs font-medium text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}

export function StageSelect({
  slug,
  contactId,
  value,
  stages,
  className,
}: {
  slug: string;
  contactId: string;
  value: string | null;
  stages: Stage[];
  className?: string;
}) {
  const { pending, error, run } = useAction();
  const current = stages.find((s) => s.id === value);

  // Kontak yang sudah Closing/Lost tidak dipindah dari sini.
  if (current && current.tipe !== "normal") {
    return (
      <Badge variant={current.tipe === "closing" ? "default" : "destructive"} className={className}>
        {current.nama}
      </Badge>
    );
  }
  return (
    <span className={cn("flex flex-col gap-1", className)}>
      <NativeSelect
        aria-label="Stage"
        value={value ?? ""}
        disabled={pending}
        onChange={(e) => run(() => moveContactStage(slug, contactId, e.target.value))}
        className="w-full"
      >
        {stages
          .filter((s) => s.tipe === "normal")
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.nama}
            </option>
          ))}
      </NativeSelect>
      {error && (
        <span role="alert" className="text-xs font-medium text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
