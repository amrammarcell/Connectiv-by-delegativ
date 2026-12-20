import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft } from "lucide-react";
import { AuthScreen } from "@/components/inset-field";
import { requireUser } from "@/lib/auth";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Akun" };

export default function AkunPage() {
  return (
    <AuthScreen className="justify-start sm:justify-center">
      <Link
        href="/"
        className="-ml-2 inline-flex min-h-11 items-center gap-0.5 self-start rounded-lg pr-2 text-[17px] font-medium text-foreground transition-ios outline-none hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ChevronLeft aria-hidden className="size-6" strokeWidth={2.25} />
        Kembali
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="type-large-title">Akun</h1>
        <Suspense fallback={<span className="skeleton-shimmer h-5 w-48 rounded-md bg-fill" aria-hidden />}>
          <AccountEmail />
        </Suspense>
      </div>
      <ChangePasswordForm />
    </AuthScreen>
  );
}

async function AccountEmail() {
  const user = await requireUser();
  return <p className="text-[15px] text-muted-foreground">{user.email}</p>;
}
