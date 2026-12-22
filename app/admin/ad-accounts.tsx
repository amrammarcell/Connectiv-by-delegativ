"use client";

import { useActionState, useState, useTransition } from "react";
import type { FormState } from "@/app/actions/auth";
import { FormMessage } from "@/components/form-message";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addAdAccount, deleteAdAccount, setAdAccountActive, syncAdAccountNow } from "./actions";

export type AdAccountItem = {
  id: string;
  meta_ad_account_id: string;
  nama: string | null;
  aktif: boolean;
  status_sync: "belum" | "ok" | "gagal";
  terakhir_sync_pada: string | null;
  error_terakhir: string | null;
  workspace: string;
};

export function AddAdAccountForm({ workspaces }: { workspaces: { id: string; nama: string }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addAdAccount, {});
  return (
    <>
      <form action={action} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ad-workspace">Workspace</Label>
          <NativeSelect id="ad-workspace" name="workspaceId" required>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.nama}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="metaAdAccountId">ID ad account</Label>
          <Input id="metaAdAccountId" name="metaAdAccountId" required placeholder="act_1234567890" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ad-nama">Nama (opsional)</Label>
          <Input id="ad-nama" name="nama" maxLength={80} placeholder="Ads Sobatimport" />
        </div>
        <div className="flex items-end">
          <Button type="submit" disabled={pending}>
            {pending ? "Menyimpan…" : "Tambah ad account"}
          </Button>
        </div>
      </form>
      <FormMessage state={state} className="mt-3" />
    </>
  );
}

const STATUS_LABEL = { belum: "Belum sync", ok: "OK", gagal: "Gagal" } as const;

export function AdAccountRow({ account }: { account: AdAccountItem }) {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"sync" | "toggle" | "delete" | null>(null);
  const [state, setState] = useState<FormState>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const label = account.nama ?? account.meta_ad_account_id;

  function run(kind: "sync" | "toggle" | "delete", action: () => Promise<FormState>) {
    setBusy(kind);
    startTransition(async () => {
      const result = await action();
      setState(result);
      setBusy(null);
      if (kind === "delete" && !result.error) setConfirmDelete(false);
    });
  }

  return (
    <li className="flex flex-col gap-1.5 py-3.5 pr-4 not-last:hairline-b">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
            {label}
            <Badge
              variant={!account.aktif || account.status_sync === "belum" ? "neutral" : account.status_sync === "ok" ? "ok" : "attention"}
            >
              {account.aktif ? STATUS_LABEL[account.status_sync] : "Nonaktif, tidak disinkron"}
            </Badge>
          </span>
          <span className="text-[13px] break-words text-muted-foreground">
            {account.meta_ad_account_id} · {account.workspace}
            {account.terakhir_sync_pada
              ? ` · terakhir ${new Date(account.terakhir_sync_pada).toLocaleString("id-ID", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Asia/Jakarta",
                })}`
              : ""}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {account.aktif && (
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => run("sync", () => syncAdAccountNow(account.id))}
            >
              {busy === "sync" ? "Menyinkronkan…" : "Sync sekarang"}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() => run("toggle", () => setAdAccountActive(account.id, !account.aktif))}
          >
            {busy === "toggle" ? "Menyimpan…" : account.aktif ? "Nonaktifkan" : "Aktifkan lagi"}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => {
              setState({});
              setConfirmDelete(true);
            }}
          >
            Hapus
          </Button>
        </div>
      </div>
      {account.aktif && account.status_sync === "gagal" && account.error_terakhir && !state.success && (
        <p className="text-xs break-all text-attention-text">{account.error_terakhir}</p>
      )}
      {!confirmDelete && <FormMessage state={state} />}

      <Dialog open={confirmDelete} onOpenChange={(open) => !pending && setConfirmDelete(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus ad account?</DialogTitle>
            <DialogDescription>
              {label} ({account.meta_ad_account_id}) di workspace {account.workspace} akan dilepas dan tidak disinkron
              lagi. Data iklan dan spend yang sudah tersinkron tetap ada di dashboard, tetapi riwayat sync akun ini ikut
              terhapus. Jika hanya ingin menghentikan sync sementara, pilih Nonaktifkan.
            </DialogDescription>
          </DialogHeader>
          {state.error && <FormMessage state={state} />}
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setConfirmDelete(false)}>
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() => run("delete", () => deleteAdAccount(account.id))}
            >
              {busy === "delete" ? "Menghapus…" : "Hapus ad account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}
