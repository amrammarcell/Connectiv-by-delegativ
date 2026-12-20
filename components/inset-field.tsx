import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

// Isian form gaya iOS: beberapa kolom di satu kartu putih, label di kiri,
// dipisah garis tipis. Fokus terlihat lewat cincin di baris yang aktif.
export function InsetFieldGroup({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex flex-col overflow-hidden rounded-xl bg-card", className)}>{children}</div>;
}

export function InsetField({
  id,
  label,
  className,
  ...props
}: React.ComponentProps<"input"> & { id: string; label: string }) {
  return (
    <div
      className={cn(
        "group/field flex min-h-12 items-center pl-4 transition-ios focus-within:ring-2 focus-within:ring-ring focus-within:ring-inset first:rounded-t-xl last:rounded-b-xl",
        className,
      )}
    >
      <div className="flex min-h-12 min-w-0 flex-1 items-center gap-3 pr-4 group-not-last/field:hairline-b">
        <label htmlFor={id} className="w-28 shrink-0 text-[15px] leading-tight font-medium text-foreground">
          {label}
        </label>
        <Input
          id={id}
          className="h-12 min-w-0 flex-1 rounded-none bg-transparent px-0 focus-visible:bg-transparent focus-visible:ring-0 pointer-coarse:h-12"
          {...props}
        />
      </div>
    </div>
  );
}

// Kerangka halaman sederhana di luar workspace (login, akun, pilih workspace).
export function AuthScreen({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <main className={cn("flex flex-1 flex-col items-center justify-center px-4 py-12 sm:py-16", className)}>
      <div className="flex w-full max-w-sm flex-col gap-6">{children}</div>
    </main>
  );
}
