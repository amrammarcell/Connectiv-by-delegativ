"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Lock, Plus, Trash2 } from "lucide-react";
import { addStage, countStageContacts, deleteStage, renameStage, reorderStages } from "@/app/actions/contacts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MAX_NORMAL_STAGES,
  STAGE_NAME_MAX,
  canAddStage,
  canDeleteStage,
  moveTargets,
  nextEntryStageAfterDelete,
  normalStages,
  validateStageName,
} from "@/lib/stages";
import type { Stage } from "@/lib/workspace-data";

type Message = { tone: "ok" | "error"; text: string };

export function StagesEditor({ slug, stages }: { slug: string; stages: Stage[] }) {
  const initialOrder = () => normalStages(stages).map((s) => s.id);
  const initialNames = () => Object.fromEntries(stages.map((s) => [s.id, s.nama]));
  const [order, setOrder] = useState(initialOrder);
  const [names, setNames] = useState(initialNames);
  // Stage dari server berubah setelah tambah/hapus/ganti nama (refresh()):
  // samakan state lokal dengan data terbaru.
  const [synced, setSynced] = useState(stages);
  if (synced !== stages) {
    setSynced(stages);
    setOrder(initialOrder());
    setNames(initialNames());
  }

  const [newName, setNewName] = useState("");
  const [deleting, setDeleting] = useState<Stage | null>(null);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<Message>();
  const byId = Object.fromEntries(stages.map((s) => [s.id, s]));
  const terminal = stages.filter((s) => s.tipe !== "normal").sort((a, b) => (a.tipe === "closing" ? -1 : b.tipe === "closing" ? 1 : 0));
  const closing = stages.find((s) => s.tipe === "closing");
  const room = canAddStage(stages);

  function move(index: number, delta: number) {
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item!);
    setOrder(next);
    startTransition(async () => {
      const result = await reorderStages(slug, next);
      setMessage(result.error ? { tone: "error", text: result.error } : { tone: "ok", text: "Urutan stage tersimpan." });
      if (result.error) setOrder(order);
    });
  }

  function save(stage: Stage) {
    const nama = names[stage.id]?.trim() ?? "";
    if (nama === stage.nama) return;
    const valid = validateStageName(nama, stages, stage.id);
    if (!valid.ok) {
      setMessage({ tone: "error", text: valid.error });
      setNames((n) => ({ ...n, [stage.id]: stage.nama }));
      return;
    }
    startTransition(async () => {
      const result = await renameStage(slug, stage.id, nama);
      setMessage(result.error ? { tone: "error", text: result.error } : { tone: "ok", text: `Stage diganti menjadi "${nama}".` });
      if (result.error) setNames((n) => ({ ...n, [stage.id]: stage.nama }));
    });
  }

  function add() {
    const valid = validateStageName(newName, stages);
    if (!valid.ok) return setMessage({ tone: "error", text: valid.error });
    if (!room.ok) return setMessage({ tone: "error", text: room.error });
    startTransition(async () => {
      const result = await addStage(slug, valid.nama);
      if (result.error) return setMessage({ tone: "error", text: result.error });
      setNewName("");
      setMessage({ tone: "ok", text: `Stage "${valid.nama}" ditambahkan sebelum ${closing?.nama ?? "Closing"}.` });
    });
  }

  const nameInput = (stage: Stage) => (
    <>
      <label className="sr-only" htmlFor={`stage-${stage.id}`}>
        Ganti nama stage {stage.nama}
      </label>
      <Input
        id={`stage-${stage.id}`}
        value={names[stage.id] ?? ""}
        maxLength={STAGE_NAME_MAX}
        onChange={(e) => setNames((n) => ({ ...n, [stage.id]: e.target.value }))}
        onBlur={() => save(stage)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="h-9 max-w-xs"
      />
    </>
  );

  const normalRow = (stage: Stage, index: number) => {
    const deletable = canDeleteStage(stage, stages);
    return (
      <li key={stage.id} className="flex flex-wrap items-center gap-2" data-testid="stage-normal">
        <span className="w-6 text-right text-xs text-muted-foreground">{index + 1}</span>
        {nameInput(stage)}
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Naikkan ${stage.nama}`}
          disabled={pending || index === 0}
          onClick={() => move(index, -1)}
        >
          <ArrowUp aria-hidden />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Turunkan ${stage.nama}`}
          disabled={pending || index === order.length - 1}
          onClick={() => move(index, 1)}
        >
          <ArrowDown aria-hidden />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Hapus ${stage.nama}`}
          title={deletable.ok ? undefined : deletable.error}
          disabled={pending || !deletable.ok}
          onClick={() => setDeleting(stage)}
          className="text-destructive hover:text-destructive"
        >
          <Trash2 aria-hidden />
        </Button>
        {index === 0 && (
          <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
            Stage masuk: chat baru masuk ke sini
          </span>
        )}
      </li>
    );
  };

  const terminalRow = (stage: Stage) => (
    <li key={stage.id} className="flex flex-col gap-1" data-testid={`stage-${stage.tipe}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex w-6 justify-end text-muted-foreground">
          <Lock aria-hidden className="size-3.5" />
        </span>
        {nameInput(stage)}
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {stage.tipe === "closing" ? "Tahap akhir: berhasil" : "Tahap akhir: batal"}
        </span>
      </div>
      <p className="ml-8 text-xs text-muted-foreground">
        {stage.tipe === "closing"
          ? "Tujuan tombol Tandai Closing. Kontak di sini dihitung sebagai penjualan di dashboard."
          : "Tujuan tombol Tandai Lost. Kontak di sini dihitung sebagai batal di dashboard."}
      </p>
    </li>
  );

  return (
    <section aria-labelledby="h-stage" className="rounded-xl border bg-card p-5">
      <h2 id="h-stage" className="text-base font-bold">
        Stage pipeline
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Tambah, hapus, ganti nama, atau urutkan stage sebelum Closing (maksimal {MAX_NORMAL_STAGES}). Closing dan Lost
        selalu di akhir supaya dashboard tetap bisa menghitung.
      </p>

      <ol className="mt-4 flex flex-col gap-2" aria-label="Stage sebelum Closing">
        {order.map((id, i) => byId[id] && normalRow(byId[id]!, i))}
      </ol>

      <form
        className="mt-3 flex flex-wrap items-center gap-2 pl-8"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label className="sr-only" htmlFor="stage-baru">
          Nama stage baru
        </label>
        <Input
          id="stage-baru"
          value={newName}
          maxLength={STAGE_NAME_MAX}
          placeholder={room.ok ? "Nama stage baru, mis. Test Drive" : "Batas stage tercapai"}
          disabled={!room.ok}
          onChange={(e) => setNewName(e.target.value)}
          className="h-9 max-w-xs"
        />
        <Button type="submit" variant="outline" disabled={pending || !room.ok || newName.trim() === ""}>
          <Plus aria-hidden />
          Tambah stage
        </Button>
        <span className="text-xs text-muted-foreground">
          {order.length}/{MAX_NORMAL_STAGES}
        </span>
      </form>

      <div className="mt-4 border-t pt-3">
        <h3 className="text-sm font-semibold">Tahap akhir</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Bisa diganti nama, tetapi tidak bisa dihapus atau dipindah. Jangan ganti Closing menjadi langkah lain (mis.
          &quot;Test Drive&quot;); tambahkan langkah itu sebagai stage baru di atas.
        </p>
        <ul className="mt-2 flex flex-col gap-3">{terminal.map(terminalRow)}</ul>
      </div>

      {message && (
        <p role="status" className={message.tone === "error" ? "mt-3 text-sm font-medium text-destructive" : "mt-3 text-sm font-medium text-primary"}>
          {message.text}
        </p>
      )}

      <DeleteStageDialog
        key={deleting?.id ?? "tutup"}
        slug={slug}
        stage={deleting}
        stages={stages}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        onDone={(text) => setMessage({ tone: "ok", text })}
      />
    </section>
  );
}

function DeleteStageDialog({
  slug,
  stage,
  stages,
  onOpenChange,
  onDone,
}: {
  slug: string;
  stage: Stage | null;
  stages: Stage[];
  onOpenChange: (open: boolean) => void;
  onDone: (message: string) => void;
}) {
  // null = sedang menghitung kontak di stage.
  const [total, setTotal] = useState<number | null>(null);
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  // Dialog dipasang ulang per stage (key), jadi state di atas selalu baru.
  useEffect(() => {
    if (!stage) return;
    let cancelled = false;
    countStageContacts(slug, stage.id).then((result) => {
      if (cancelled) return;
      if (result.error) setError(result.error);
      setTotal(result.total ?? 0);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, stage]);

  const targets = stage ? moveTargets(stage, stages) : [];
  const nextEntry = stage ? nextEntryStageAfterDelete(stage, stages) : undefined;
  const needsTarget = (total ?? 0) > 0;
  const ready = total !== null && (!needsTarget || target !== "");

  function submit() {
    if (!stage || !ready) return;
    startTransition(async () => {
      const result = await deleteStage(slug, stage.id, needsTarget ? target : null);
      if (result.error) return setError(result.error);
      const tujuan = stages.find((s) => s.id === target)?.nama;
      onDone(
        result.moved
          ? `Stage "${stage.nama}" dihapus. ${result.moved.toLocaleString("id-ID")} kontak dipindah ke ${tujuan}.`
          : `Stage "${stage.nama}" dihapus.`,
      );
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={stage !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">Hapus stage {stage?.nama}</DialogTitle>
          <DialogDescription>Stage yang dihapus tidak bisa dikembalikan.</DialogDescription>
        </DialogHeader>

        <form
          id="delete-stage-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {total === null ? (
            <p className="text-sm text-muted-foreground">Menghitung kontak di stage ini…</p>
          ) : needsTarget ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-sm">
                Ada <strong>{total.toLocaleString("id-ID")} kontak</strong> di stage ini. Pilih stage tujuan; semua
                kontak dipindah lalu stage dihapus sekaligus.
              </p>
              <Label htmlFor="stage-tujuan">Pindahkan kontak ke</Label>
              <select
                id="stage-tujuan"
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value);
                  setError(undefined);
                }}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <option value="">Pilih stage…</option>
                {targets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nama}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="text-sm">Tidak ada kontak di stage ini.</p>
          )}

          {nextEntry && (
            <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Ini stage masuk. Setelah dihapus, chat baru akan masuk ke <strong>{nextEntry.nama}</strong>.
            </p>
          )}

          {error && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
        </form>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button
            type="submit"
            form="delete-stage-form"
            disabled={pending || !ready}
            className="bg-destructive text-white hover:bg-destructive/90"
          >
            {pending ? "Menghapus…" : "Hapus stage"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
