"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/actions/auth";
import { FormMessage } from "@/components/form-message";
import { SectionCard } from "@/components/section-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateThresholds } from "./actions";

export function ThresholdsForm({ slug, kuning, merah }: { slug: string; kuning: number; merah: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateThresholds.bind(null, slug), {});

  return (
    <SectionCard
      id="h-batas"
      title="Waktu tanggapan"
      description="Kapan chat yang belum dibalas ditandai di Inbox dan Pipeline: menunggu (oranye muda), lalu terlambat (oranye penuh)."
      cardClassName="p-4 sm:p-5"
    >
      <form action={action} className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="kuning">Menunggu setelah (menit)</Label>
          <Input id="kuning" name="kuning" type="number" min={1} max={1440} defaultValue={kuning} required className="w-36" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="merah">Terlambat setelah (menit)</Label>
          <Input id="merah" name="merah" type="number" min={2} max={2880} defaultValue={merah} required className="w-36" />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Menyimpan…" : "Simpan"}
        </Button>
      </form>
      <FormMessage state={state} className="mt-3" />
    </SectionCard>
  );
}
