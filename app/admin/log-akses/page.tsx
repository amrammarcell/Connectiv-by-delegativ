import type { Metadata } from "next";

import { Suspense } from "react";
import { FilterPill, SectionCard } from "@/components/section-card";
import { Skeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireSuperAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import { getAllWorkspaces } from "@/lib/workspace-data";
import { AdminHeader } from "../admin-header";

export const metadata: Metadata = { title: "Log akses Super Admin" };

const LIMIT = 200;

export default function Page({ searchParams }: PageProps<"/admin/log-akses">) {
  return (
    <div className="flex flex-1 flex-col">
      <AdminHeader active="/admin/log-akses" />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-7 px-4 py-6 sm:px-7">
        <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
          <LogContent searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

async function LogContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSuperAdmin();
  const query = await searchParams;
  const [supabase, workspaces] = await Promise.all([createClient(), getAllWorkspaces()]);
  const selected = workspaces.find((w) => w.slug === query.ws);

  // RLS: hanya Super Admin yang bisa membaca; tidak ada yang bisa mengubah.
  let logQuery = supabase
    .from("admin_access_log")
    .select("id, user_email, workspace_id, workspace_slug, path, aksi, pada")
    .order("pada", { ascending: false })
    .limit(LIMIT);
  if (selected) logQuery = logQuery.eq("workspace_id", selected.id);
  const { data: rows, error } = await logQuery;
  const names = new Map(workspaces.map((w) => [w.id, w.nama]));

  return (
    <SectionCard
      id="h-log"
      heading="h1"
      title="Log akses Super Admin"
      description={`Setiap kali Super Admin membuka atau mengubah data workspace klien yang bukan workspace-nya sendiri. Membuka halaman yang sama dalam 1 menit dicatat sekali. Log tidak bisa diubah atau dihapus dari aplikasi. Menampilkan ${LIMIT} entri terbaru.`}
    >
        <div className="flex flex-wrap gap-1.5 p-4 hairline-b" role="group" aria-label="Filter workspace">
          <FilterPill href="/admin/log-akses" active={!selected}>
            Semua
          </FilterPill>
          {workspaces.map((w) => (
            <FilterPill key={w.id} href={`/admin/log-akses?ws=${encodeURIComponent(w.slug)}`} active={w.id === selected?.id}>
              {w.nama}
            </FilterPill>
          ))}
        </div>
      {error ? (
        <p role="alert" className="px-5 py-4 text-sm text-destructive">
          Log gagal dimuat: {error.message}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Waktu</TableHead>
                <TableHead>Super Admin</TableHead>
                <TableHead>Workspace</TableHead>
                <TableHead>Halaman</TableHead>
                <TableHead>Jenis</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rows ?? []).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">
                    {new Date(r.pada).toLocaleString("id-ID", {
                      dateStyle: "medium",
                      timeStyle: "medium",
                      timeZone: "Asia/Jakarta",
                    })}
                  </TableCell>
                  <TableCell>{r.user_email}</TableCell>
                  <TableCell>
                    {(r.workspace_id && names.get(r.workspace_id)) ?? (
                      <span className="text-muted-foreground">{r.workspace_slug} (dihapus)</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-[280px] font-mono text-xs break-all">{r.path}</TableCell>
                  <TableCell>
                    <Badge variant={r.aksi === "aksi" ? "attention-soft" : "neutral"}>
                      {r.aksi === "aksi" ? "Mengubah data" : "Melihat"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {!rows?.length && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Belum ada akses tercatat.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </SectionCard>
  );
}