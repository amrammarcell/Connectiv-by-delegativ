"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { closeContact } from "@/app/actions/contacts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AmountInput, ReasonList } from "@/components/deals/deal-fields";
import { ALASAN_LABEL, formatRupiah, parseRupiah, type AlasanLost, type DealStatus } from "@/lib/deals";
import { cn } from "@/lib/utils";

export function DealDialog({
  slug,
  contactId,
  contactName,
  kind,
  repeat = false,
  onOpenChange,
  onDone,
}: {
  slug: string;
  contactId: string;
  contactName: string;
  // null = dialog tertutup.
  kind: DealStatus | null;
  // Kontak sudah punya closing yang tidak dibatalkan: closing ini order ulang.
  repeat?: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: (message: string) => void;
}) {
  const [nilai, setNilai] = useState("");
  const [alasan, setAlasan] = useState<AlasanLost | null>(null);
  const [catatan, setCatatan] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const amountRef = useRef<HTMLInputElement>(null);

  // Dialog dibuka lewat state (bukan Dialog.Trigger), jadi kolom nilai difokuskan
  // manual setelah popup tampil.
  useEffect(() => {
    if (kind !== "closing") return;
    const id = setTimeout(() => amountRef.current?.focus(), 50);
    return () => clearTimeout(id);
  }, [kind]);

  const amount = parseRupiah(nilai);
  const ready = kind === "closing" ? amount !== null : alasan !== null && (alasan !== "lainnya" || catatan.trim() !== "");

  function reset() {
    setNilai("");
    setAlasan(null);
    setCatatan("");
    setError(undefined);
  }

  function submit() {
    if (!kind) return;
    if (kind === "closing" && amount === null) return setError("Nilai transaksi wajib diisi.");
    if (kind === "lost" && !alasan) return setError("Pilih salah satu alasan.");
    startTransition(async () => {
      const result = await closeContact(
        slug,
        contactId,
        kind === "closing"
          ? { status: "closing", nilai: amount!, catatan: catatan || undefined }
          : { status: "lost", alasan: alasan!, catatan: catatan || undefined },
      );
      if (result.error) return setError(result.error);
      onDone?.(kind === "closing" ? `${contactName} ditandai ${repeat ? "Order ulang" : "Closing"} · ${formatRupiah(amount!)}` : `${contactName} ditandai Lost · ${ALASAN_LABEL[alasan!]}`);
      reset();
      onOpenChange(false);
    });
  }

  return (
    <Dialog
      open={kind !== null}
      onOpenChange={(open) => {
        if (!open) reset();
        onOpenChange(open);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{kind === "lost" ? "Tandai Lost" : repeat ? "Order ulang" : "Tandai Closing"}</DialogTitle>
          <DialogDescription>{contactName}</DialogDescription>
        </DialogHeader>

        <form
          id="deal-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {kind === "closing" && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nilai">Nilai transaksi (wajib)</Label>
              <AmountInput
                ref={amountRef}
                id="nilai"
                placeholder="0"
                value={amount ? amount.toLocaleString("id-ID") : nilai.replace(/\D/g, "")}
                onChange={(e) => {
                  setNilai(e.target.value);
                  setError(undefined);
                }}
              />
            </div>
          )}

          {kind === "lost" && (
            <ReasonList
              legend="Alasan Lost (wajib)"
              name="alasan"
              value={alasan}
              onChange={(a) => {
                setAlasan(a);
                setError(undefined);
              }}
            />
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="catatan">
              Catatan {kind === "lost" && alasan === "lainnya" ? "(wajib)" : "(opsional)"}
            </Label>
            <Textarea
              id="catatan"
              rows={2}
              maxLength={500}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
            />
          </div>

          {error && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
        </form>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button
            type="submit"
            form="deal-form"
            disabled={pending || !ready}
            variant={kind === "lost" ? "destructive" : "default"}
          >
            {pending ? "Menyimpan…" : kind === "lost" ? "Simpan sebagai Lost" : repeat ? "Simpan order ulang" : "Simpan Closing"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Tombol Tandai Closing / Lost untuk header percakapan dan detail kontak.
export function DealButtons({
  slug,
  contactId,
  contactName,
  repeat = false,
  className,
}: {
  slug: string;
  contactId: string;
  contactName: string;
  repeat?: boolean;
  className?: string;
}) {
  const [kind, setKind] = useState<DealStatus | null>(null);
  const [message, setMessage] = useState<string>();
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Button type="button" className="flex-1" onClick={() => setKind("closing")}>
        {repeat ? "Order ulang" : "Tandai Closing"}
      </Button>
      <Button type="button" variant="outline" className="flex-1 text-destructive" onClick={() => setKind("lost")}>
        Tandai Lost
      </Button>
      {message && (
        <span role="status" className="basis-full text-[13px] font-medium text-label-secondary">
          {message}
        </span>
      )}
      <DealDialog
        slug={slug}
        contactId={contactId}
        contactName={contactName}
        kind={kind}
        repeat={repeat}
        onOpenChange={(open) => !open && setKind(null)}
        onDone={setMessage}
      />
    </div>
  );
}
