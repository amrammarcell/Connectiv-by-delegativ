"use client";

import { useActionState } from "react";
import { changePassword, type FormState } from "@/app/actions/auth";
import { FormMessage } from "@/components/form-message";
import { InsetField, InsetFieldGroup } from "@/components/inset-field";
import { Button } from "@/components/ui/button";
import { GroupedSection } from "@/components/ui/grouped-list";

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(changePassword, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <GroupedSection label="Ganti password" footer="Setelah disimpan, gunakan password baru saat masuk berikutnya.">
        <InsetFieldGroup>
          <InsetField id="password" name="password" label="Password baru" type="password" autoComplete="new-password" minLength={8} placeholder="Minimal 8 karakter" required />
          <InsetField id="confirm" name="confirm" label="Ulangi password" type="password" autoComplete="new-password" minLength={8} placeholder="Ketik ulang" required />
        </InsetFieldGroup>
      </GroupedSection>
      <FormMessage state={state} className="px-1" />
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Menyimpan…" : "Simpan password"}
      </Button>
    </form>
  );
}
