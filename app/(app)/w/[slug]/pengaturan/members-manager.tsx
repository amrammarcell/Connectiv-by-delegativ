"use client";

import { useActionState, useState, useTransition } from "react";
import { FormMessage } from "@/components/form-message";
import { NativeSelect } from "@/components/native-select";
import { SectionCard } from "@/components/section-card";
import { TempPasswordNotice } from "@/components/temp-password-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PERAN, PERAN_LABEL, type Peran } from "@/lib/types";
import { addMember, removeMember, updateMemberRole, type AddMemberState } from "./actions";

export type Member = { userId: string; peran: Peran; email: string; nama: string | null };

export function MembersManager({
  slug,
  members,
  currentUserId,
}: {
  slug: string;
  members: Member[];
  currentUserId: string;
}) {
  const [state, action, pending] = useActionState<AddMemberState, FormData>(addMember.bind(null, slug), {});

  return (
    <div className="flex flex-col gap-7">
      <SectionCard
        id="h-tambah"
        title="Tambah user"
        description="Akun baru mendapat password sementara. Sampaikan ke user secara langsung, lalu minta dia menggantinya lewat menu Ganti password."
        cardClassName="p-4 sm:p-5"
      >
        <form action={action} className="grid gap-3 sm:grid-cols-[1.4fr_1fr_auto_auto] sm:items-end">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nama">Nama (opsional)</Label>
            <Input id="nama" name="nama" maxLength={80} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="peran">Peran</Label>
            <NativeSelect id="peran" name="peran" defaultValue="cs">
              {PERAN.map((p) => (
                <option key={p} value={p}>
                  {PERAN_LABEL[p]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? "Menambah…" : "Tambah"}
          </Button>
        </form>
        <FormMessage state={state} className="mt-3" />
        {state.added && (
          <TempPasswordNotice email={state.added.email} tempPassword={state.added.tempPassword} className="mt-3" />
        )}
      </SectionCard>

      <SectionCard id="h-anggota" title={`Anggota (${members.length})`}>
        <ul className="flex flex-col pl-4">
          {members.map((m) => (
            <MemberRow key={m.userId} slug={slug} member={m} isSelf={m.userId === currentUserId} />
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}

function MemberRow({ slug, member, isSelf }: { slug: string; member: Member; isSelf: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  const run = (fn: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      setError((await fn()).error);
    });

  return (
    // HP: nama di baris pertama, peran dan Hapus di baris kedua. Laptop: satu baris.
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 pr-4 not-last:hairline-b">
      <div className="flex min-w-0 flex-col max-sm:w-full sm:flex-1">
        <span className="truncate text-[15px] font-semibold">
          {member.nama ?? member.email}
          {isSelf && <span className="ml-1.5 text-xs font-medium text-muted-foreground">(Anda)</span>}
        </span>
        {member.nama && <span className="truncate text-[13px] text-muted-foreground">{member.email}</span>}
        {error && (
          <span role="alert" className="text-xs font-medium text-destructive">
            {error}
          </span>
        )}
      </div>
        <NativeSelect
          className="w-36"
          aria-label={`Peran ${member.email}`}
          value={member.peran}
          disabled={isSelf || pending}
          onChange={(e) => run(() => updateMemberRole(slug, member.userId, e.target.value as Peran))}
        >
          {PERAN.map((p) => (
            <option key={p} value={p}>
              {PERAN_LABEL[p]}
            </option>
          ))}
        </NativeSelect>
      <div className="flex w-20 justify-end max-sm:ml-auto">
        {!isSelf && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            className="text-destructive"
            onClick={() => {
              if (confirm(`Hapus ${member.email} dari workspace ini?`)) {
                run(() => removeMember(slug, member.userId));
              }
            }}
          >
            Hapus
          </Button>
        )}
      </div>
    </li>
  );
}
