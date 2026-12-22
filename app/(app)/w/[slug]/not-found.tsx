import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/states";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function NotFound() {
  return (
    <EmptyState icon={SearchX} title="Data tidak ditemukan" className="mx-4 mt-4 rounded-2xl bg-card sm:mx-7">
      <p>Kontak atau halaman ini tidak ada, atau Anda tidak punya akses (mis. kontak milik CS lain).</p>
      <Link href="." className={cn(buttonVariants({ variant: "secondary" }), "mt-4")}>
        Kembali
      </Link>
    </EmptyState>
  );
}
