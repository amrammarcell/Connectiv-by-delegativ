import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signOut } from "@/app/actions/auth";
import { LogoMark } from "@/components/brand";
import { AuthScreen } from "@/components/inset-field";
import { Button } from "@/components/ui/button";
import { GroupedList, GroupedSection, ListRow } from "@/components/ui/grouped-list";
import { listMyWorkspaces, requireUser } from "@/lib/auth";
import { PERAN_LABEL } from "@/lib/types";

export default function Home() {
  return (
    <AuthScreen>
      <LogoMark className="size-10 self-center" />
      <Suspense fallback={<p className="text-center text-sm text-muted-foreground">Memuat…</p>}>
        <WorkspaceRouter />
      </Suspense>
    </AuthScreen>
  );
}

async function WorkspaceRouter() {
  const user = await requireUser();
  const workspaces = await listMyWorkspaces();

  if (workspaces.length === 1) redirect(`/w/${workspaces[0].slug}/inbox`);
  if (workspaces.length === 0 && user.isSuperAdmin) redirect("/admin");

  return (
    <div className="flex flex-col gap-6">
      {workspaces.length === 0 ? (
        <div className="flex flex-col gap-2 text-center">
          <h1 className="type-title">Belum ada akses workspace</h1>
          <p className="text-[15px] leading-[21px] text-muted-foreground">
            Akun {user.email} belum terdaftar di workspace mana pun. Minta Owner workspace atau admin Delegativ untuk
            menambahkan Anda.
          </p>
        </div>
      ) : (
        <>
          <h1 className="type-large-title">Pilih workspace</h1>
          <GroupedSection label="Workspace Anda">
            <GroupedList>
              {workspaces.map((w) => (
                <ListRow
                  key={w.slug}
                  render={<Link href={`/w/${w.slug}/inbox`} />}
                  label={<span className="font-semibold">{w.nama}</span>}
                  value={<span className="text-sm">{PERAN_LABEL[w.peran]}</span>}
                  chevron
                />
              ))}
            </GroupedList>
          </GroupedSection>
          {user.isSuperAdmin && (
            <GroupedList>
              <ListRow render={<Link href="/admin" />} label="Buka halaman Admin" chevron />
            </GroupedList>
          )}
        </>
      )}
      <form action={signOut}>
        <Button type="submit" variant="secondary" size="lg" className="w-full">
          Keluar
        </Button>
      </form>
    </div>
  );
}
