"use client";

import { useActionState, useState, useTransition } from "react";
import { TriangleAlert } from "lucide-react";
import type { FormState } from "@/app/actions/auth";
import { FormMessage } from "@/components/form-message";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { NumberWarning } from "@/lib/wa-health";
import { SUMBER_LABEL, type SyncSummary } from "@/lib/whatsapp/number-status";
import { retryNumberSync, updateWaNumber } from "./actions";

export type NumberRowView = {
  id: string;
  label: string;
  nomorTampil: string | null;
  csPemilik: string | null;
  status: string;
  sumber: string;
  pesanTerakhir: string | null;
  warnings: NumberWarning[];
  sync: SyncSummary;
};

export type MemberOption = { userId: string; nama: string };

export function NumbersTable({
  slug,
  numbers,
  members,
}: {
  slug: string;
  numbers: NumberRowView[];
  members: MemberOption[];
}) {
  if (!numbers.length) {
    return (
      <p className="px-5 py-8 text-center text-sm text-muted-foreground">
        Belum ada nomor WhatsApp di workspace ini.
      </p>
    );
  }
  return (
    <ul className="flex flex-col pl-4">
      {numbers.map((n) => (
        <NumberRow key={n.id} slug={slug} n={n} members={members} />
      ))}
    </ul>
  );
}

function NumberRow({ slug, n, members }: { slug: string; n: NumberRowView; members: MemberOption[] }) {
  const [state, action, saving] = useActionState<FormState, FormData>(updateWaNumber.bind(null, slug, n.id), {});
  const [syncState, setSyncState] = useState<FormState>({});
  const [retrying, startRetry] = useTransition();

  return (
    <li className="flex flex-col gap-3 py-4 pr-4 not-last:hairline-b">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[15px] font-semibold">{n.nomorTampil ?? n.label}</span>
        <Badge variant={n.status === "aktif" ? "ok" : "attention"}>{n.status === "aktif" ? "Aktif" : "Terputus"}</Badge>
        <Badge variant="neutral">{SUMBER_LABEL[n.sumber] ?? n.sumber}</Badge>
        <span className="text-[13px] text-muted-foreground">Pesan terakhir {n.pesanTerakhir ?? "belum ada"}</span>
      </div>

      {n.warnings.map((w) => (
        <p
          key={w.text}
          className={cn(
            "flex items-start gap-1.5 text-[13px] leading-[18px]",
            w.level === "merah" ? "font-bold text-attention-text" : "text-label-secondary",
          )}
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {w.text}
        </p>
      ))}

      {n.sync.level !== "netral" && (
        <div className="flex flex-wrap items-center gap-3">
          <p
            className={cn(
              "text-[13px]",
              n.sync.level === "ok" && "text-ok",
              n.sync.level === "proses" && "text-muted-foreground",
              n.sync.level === "gagal" && "font-semibold text-attention-text",
            )}
          >
            Sinkronisasi: {n.sync.text}
          </p>
          {n.sync.canRetry && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={retrying}
              onClick={() => startRetry(async () => setSyncState(await retryNumberSync(slug, n.id)))}
            >
              {retrying ? "Meminta…" : "Coba lagi"}
            </Button>
          )}
          <FormMessage state={syncState} className="text-xs" />
        </div>
      )}

      <form action={action} className="grid gap-3 sm:grid-cols-[1.2fr_1fr_auto] sm:items-end">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Label
          <Input name="label" defaultValue={n.label} required maxLength={60} className="bg-muted" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          CS pemilik
          <NativeSelect name="csPemilik" defaultValue={n.csPemilik ?? ""} className="w-full bg-muted">
            <option value="">Tidak ada</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.nama}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit" variant="secondary" disabled={saving}>
          {saving ? "Menyimpan…" : "Simpan"}
        </Button>
      </form>
      <FormMessage state={state} />
    </li>
  );
}
