import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LogoMark } from "@/components/brand";
import { AuthScreen } from "@/components/inset-field";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Masuk" };

export default function LoginPage() {
  return (
    <AuthScreen>
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="flex size-16 items-center justify-center rounded-[18px] bg-card shadow-ios">
          <LogoMark className="size-10" />
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="type-large-title">Masuk</h1>
          <p className="text-[15px] leading-[21px] text-muted-foreground">
            Masuk ke Connectiv dengan email dan password dari admin workspace Anda.
          </p>
        </div>
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
      <nav aria-label="Legal" className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Link href="/kebijakan-privasi" className="rounded underline-offset-4 hover:text-foreground hover:underline">
          Kebijakan Privasi
        </Link>
        <Link href="/syarat-ketentuan" className="rounded underline-offset-4 hover:text-foreground hover:underline">
          Syarat &amp; Ketentuan
        </Link>
      </nav>
    </AuthScreen>
  );
}
