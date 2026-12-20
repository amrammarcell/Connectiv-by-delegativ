"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn, type FormState } from "@/app/actions/auth";
import { FormMessage } from "@/components/form-message";
import { InsetField, InsetFieldGroup } from "@/components/inset-field";
import { Button } from "@/components/ui/button";

export function LoginForm() {
  const next = useSearchParams().get("next") ?? "/";
  const [state, action, pending] = useActionState<FormState, FormData>(signIn, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <InsetFieldGroup>
        <InsetField id="email" name="email" label="Email" type="email" autoComplete="email" placeholder="nama@perusahaan.com" required />
        <InsetField id="password" name="password" label="Password" type="password" autoComplete="current-password" required />
      </InsetFieldGroup>
      <FormMessage state={state} className="px-1" />
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Memproses…" : "Masuk"}
      </Button>
    </form>
  );
}
