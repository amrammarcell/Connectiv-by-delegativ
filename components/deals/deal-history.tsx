"use client";

import { useState, useTransition } from "react";
import { cancelDeal, correctDeal } from "@/app/actions/contacts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AmountInput, ReasonList } from "@/components/deals/deal-fields";
import {
  ALASAN_LABEL,

  canCancelDeal,
  canCorrectDeal,
  describeRevision,
  formatRupiah,
  orderKinds,
  parseRupiah,
  type AlasanLost,
  type Deal,
  type DealActor,
  type DealRevision,
} from "@/lib/deals";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

// Riwayat deal di detail kontak: baru/ulang, dikoreksi (dengan riwayat
// koreksi), dibatalkan; tombol Edit/Batalkan hanya untuk yang berhak.
export function DealHistory({
  slug,
  deals,
  revisions,
  people,
  actor,
}: {
  slug: string;
  // Terbaru dulu.
  deals: Deal[];
  revisions: DealRevision[];
  people: Record<string, string>;
  actor: DealActor;
}) {
  const [now] = useState(() => Date.now());
  const [editing, setEditing] = useState<Deal | null>(null);
  const [cancelling, setCancelling] = useState<Deal | null>(null);
  const [message, setMessage] = useState<string>();
  const kinds = orderKinds(deals);
  const who = (id: string | null | undefined) => (id ? (people[id] ?? "Pengguna") : "Sistem");

  return (
    <section aria-labelledby="h-deal" className="flex flex-col gap-1.5">
      <h2 id="h-deal" className="type-section-label px-4">
        Riwayat deal
      </h2>
      {message && (
        <p role="status" className="px-4 text-[13px] font-medium text-label-secondary">
          {message}
        </p>
      )}
      <ul className="flex flex-col rounded-xl bg-card px-4">
        {deals.map((d) => {
          const cancelled = Boolean(d.dibatalkan_pada);
          const kind = kinds[d.id];
          const dealRevisions = revisions.filter((r) => r.deal_id === d.id);
          const canEdit = canCorrectDeal(d, actor, now);
          const canCancel = canCancelDeal(d, actor);
          return (
            <li key={d.id} data-testid="deal-item" className="flex flex-col gap-0.5 py-3 text-sm not-last:hairline-b">
              <span className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "text-[15px] font-semibold",
                    cancelled ? "text-muted-foreground line-through" : d.status === "lost" && "text-destructive",
                  )}
                >
                  {d.status === "closing" ? `Closing · ${formatRupiah(d.nilai ?? 0)}` : `Lost · ${ALASAN_LABEL[d.alasan_lost!]}`}
                </span>
                {kind && (
                  <Badge variant="neutral">{kind === "baru" ? "Order baru" : "Order ulang"}</Badge>
                )}
                {cancelled && (
                  <Badge variant="neutral">Dibatalkan</Badge>
                )}
                {d.dikoreksi_pada && <span className="text-xs text-muted-foreground">· dikoreksi</span>}
              </span>
              {d.catatan && <span className="text-muted-foreground">{d.catatan}</span>}
              <span className="text-xs text-muted-foreground" suppressHydrationWarning>
                {who(d.oleh_user)} · {formatDateTime(d.pada)}
              </span>
              {cancelled && (
                <span className="text-xs text-muted-foreground" suppressHydrationWarning>
                  Dibatalkan oleh {who(d.dibatalkan_oleh)} · {formatDateTime(d.dibatalkan_pada!)}
                  {d.alasan_batal ? ` · ${d.alasan_batal}` : ""}
                </span>
              )}
              {dealRevisions.length > 0 && (
                <details className="mt-1 text-xs">
                  <summary className="cursor-pointer rounded-sm py-1 font-semibold text-label-secondary">
                    Riwayat koreksi ({dealRevisions.length})
                  </summary>
                  <ol className="mt-1.5 flex flex-col gap-1.5 border-l-2 pl-3">
                    {dealRevisions.map((r) => (
                      <li key={r.id} className="flex flex-col">
                        <span className="font-medium text-foreground">{describeRevision(r).join(" · ") || "Tanpa perubahan nilai"}</span>
                        <span className="text-muted-foreground">Alasan: {r.alasan_koreksi}</span>
                        <span className="text-muted-foreground" suppressHydrationWarning>
                          {who(r.oleh_user)} · {formatDateTime(r.pada)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              {(canEdit || canCancel) && (
                <span className="mt-2 flex gap-2">
                  {canEdit && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => setEditing(d)}>
                      Edit
                    </Button>
                  )}
                  {canCancel && (
                    <Button type="button" variant="destructive" size="sm" onClick={() => setCancelling(d)}>
                      Batalkan
                    </Button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {editing && (
        <EditDealDialog
          key={editing.id}
          slug={slug}
          deal={editing}
          onClose={() => setEditing(null)}
          onDone={() => setMessage("Koreksi deal tersimpan.")}
        />
      )}
      {cancelling && (
        <CancelDealDialog
          key={cancelling.id}
          slug={slug}
          deal={cancelling}
          onClose={() => setCancelling(null)}
          onDone={() => setMessage("Deal dibatalkan.")}
        />
      )}
    </section>
  );
}

function EditDealDialog({ slug, deal, onClose, onDone }: { slug: string; deal: Deal; onClose: () => void; onDone: () => void }) {
  const [nilai, setNilai] = useState(deal.nilai ? String(deal.nilai) : "");
  const [alasan, setAlasan] = useState<AlasanLost | null>(deal.alasan_lost);
  const [catatan, setCatatan] = useState(deal.catatan ?? "");
  const [alasanKoreksi, setAlasanKoreksi] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const amount = parseRupiah(nilai);

  const changed =
    deal.status === "closing"
      ? amount !== deal.nilai || catatan.trim() !== (deal.catatan ?? "")
      : alasan !== deal.alasan_lost || catatan.trim() !== (deal.catatan ?? "");
  const valid =
    (deal.status === "closing" ? amount !== null : alasan !== null && (alasan !== "lainnya" || catatan.trim() !== "")) &&
    alasanKoreksi.trim() !== "";

  function submit() {
    startTransition(async () => {
      const result = await correctDeal(
        slug,
        deal.id,
        deal.status === "closing"
          ? { status: "closing", nilai: amount!, catatan: catatan || undefined, alasanKoreksi }
          : { status: "lost", alasan: alasan!, catatan: catatan || undefined, alasanKoreksi },
      );
      if (result.error) return setError(result.error);
      onDone();
      onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">Koreksi {deal.status === "closing" ? "Closing" : "Lost"}</DialogTitle>
          <DialogDescription>Status deal tidak bisa diubah. Setiap koreksi tercatat di riwayat.</DialogDescription>
        </DialogHeader>
        <form
          id="edit-deal-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {deal.status === "closing" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="koreksi-nilai">Nilai transaksi</Label>
              <AmountInput
                id="koreksi-nilai"
                value={amount ? amount.toLocaleString("id-ID") : nilai.replace(/\D/g, "")}
                onChange={(e) => {
                  setNilai(e.target.value);
                  setError(undefined);
                }}
              />
            </div>
          ) : (
            <ReasonList legend="Alasan Lost" name="koreksi-alasan" value={alasan} onChange={setAlasan} />
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="koreksi-catatan">Catatan deal (opsional)</Label>
            <Textarea
              id="koreksi-catatan"
              rows={2}
              maxLength={500}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}

            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="alasan-koreksi">Alasan koreksi (wajib)</Label>
            <Textarea
              id="alasan-koreksi"
              rows={2}
              maxLength={500}
              value={alasanKoreksi}
              onChange={(e) => {
                setAlasanKoreksi(e.target.value);
                setError(undefined);
              }}
              placeholder="Mis. salah ketik nominal"

            />
          </div>
          {error && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" form="edit-deal-form" disabled={pending || !valid || !changed}>
            {pending ? "Menyimpan…" : "Simpan koreksi"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CancelDealDialog({ slug, deal, onClose, onDone }: { slug: string; deal: Deal; onClose: () => void; onDone: () => void }) {
  const [alasan, setAlasan] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function submit() {
    startTransition(async () => {
      const result = await cancelDeal(slug, deal.id, alasan);
      if (result.error) return setError(result.error);
      onDone();
      onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">Batalkan deal</DialogTitle>
          <DialogDescription>
            {deal.status === "closing" ? `Closing · ${formatRupiah(deal.nilai ?? 0)}` : `Lost · ${ALASAN_LABEL[deal.alasan_lost!]}`}. Deal
            yang dibatalkan tidak dihitung di dashboard. Jika ini deal terakhir, kontak kembali ke stage sebelumnya.
          </DialogDescription>
        </DialogHeader>
        <form
          id="cancel-deal-form"
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Label htmlFor="alasan-batal">Alasan pembatalan (wajib)</Label>
          <Textarea
            id="alasan-batal"
            rows={3}
            maxLength={500}
            value={alasan}
            onChange={(e) => {
              setAlasan(e.target.value);
              setError(undefined);
            }}
            placeholder="Mis. pembeli membatalkan pesanan"

          />
          {error && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Kembali
          </Button>
          <Button
            type="submit"
            form="cancel-deal-form"
            disabled={pending || !alasan.trim()}
            variant="destructive"
          >
            {pending ? "Menyimpan…" : "Batalkan deal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
