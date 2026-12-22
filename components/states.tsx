import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

// Status kosong, loading, dan error yang dipakai semua halaman workspace.

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton-shimmer rounded-md bg-fill", className)} />;
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-10 text-center", className)}>
      <span className="flex size-12 items-center justify-center rounded-full bg-fill text-label-secondary">
        <Icon aria-hidden className="size-5" />
      </span>
      <p className="text-[15px] font-semibold">{title}</p>
      {children && <div className="max-w-sm text-[13px] text-muted-foreground">{children}</div>}
    </div>
  );
}

// Teks untuk pembaca layar saat skeleton tampil.
function LoadingLabel({ label }: { label: string }) {
  return (
    <span role="status" className="sr-only">
      {label}
    </span>
  );
}

export function InboxListSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-xl bg-card">
      <LoadingLabel label="Memuat percakapan…" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="group/row flex gap-3 pl-3">
          <Skeleton className="mt-3 size-[42px] shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2 py-3.5 pr-3.5 group-not-last/row:hairline-b">
            <div className="flex justify-between gap-4">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function InboxShellSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden px-4">
      <Skeleton className="h-9 w-full shrink-0 rounded-[9px]" />
      <Skeleton className="h-9 w-full shrink-0 rounded-[10px]" />
      <div className="flex shrink-0 gap-1.5 pb-1">
        <Skeleton className="h-8 w-20 rounded-full" />
        <Skeleton className="h-8 w-28 rounded-full" />
        <Skeleton className="h-8 w-24 rounded-full" />
      </div>
      <InboxListSkeleton />
    </div>
  );
}

export function ConversationSkeleton() {
  return (
    <section className="flex min-h-0 min-w-0 flex-1 gap-3 md:my-3 md:mr-3">
      <LoadingLabel label="Memuat percakapan…" />
      <div className="flex min-w-0 flex-1 flex-col bg-card md:rounded-2xl">
        <div className="flex items-center gap-3 px-4 py-3 hairline-b md:px-5">
          <Skeleton className="size-[38px] rounded-full" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-3 px-4 py-5 md:px-5">
          {["w-1/2", "w-2/5 self-end", "w-3/5", "w-1/3 self-end", "w-1/2"].map((w, i) => (
            <Skeleton key={i} className={cn("h-10 rounded-2xl", w)} />
          ))}
        </div>
      </div>
      <div className="hidden w-[300px] shrink-0 flex-col gap-4 xl:flex">
        <Skeleton className="h-9 rounded-full" />
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
    </section>
  );
}

export function TableSkeleton({ rows = 8, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 px-4 pt-1 pb-8 sm:px-7", className)}>
      <LoadingLabel label="Memuat…" />
      <div className="flex gap-2">
        <Skeleton className="h-9 flex-1 rounded-[10px] sm:max-w-md" />
        <Skeleton className="h-9 w-16 rounded-full" />
      </div>
      <Skeleton className="h-9 w-full rounded-[10px] sm:max-w-xl" />
      <div className="overflow-hidden rounded-2xl bg-card">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-3.5 not-last:hairline-b">
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="hidden h-4 w-20 sm:block" />
          <Skeleton className="hidden h-4 w-24 sm:block" />
          <Skeleton className="h-4 w-14" />
        </div>
      ))}
      </div>
    </div>
  );
}

export function PipelineSkeleton() {
  return (
    <div className="flex gap-3 overflow-hidden px-4 pt-4 sm:px-7">
      <LoadingLabel label="Memuat pipeline…" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex w-[82vw] shrink-0 flex-col gap-2 sm:w-[250px]">
          <Skeleton className="mb-1 h-4 w-24" />
          {Array.from({ length: 3 - (i % 3) }, (_, j) => (
            <Skeleton key={j} className="h-28 rounded-xl" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 pt-1 pb-8 sm:px-7">
      <LoadingLabel label="Menghitung dashboard…" />
      <Skeleton className="h-9 w-full rounded-[9px] xl:w-[640px]" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Skeleton className="col-span-2 h-[164px] rounded-2xl" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[116px] rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-56 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="flex max-w-4xl flex-col gap-6 px-4 pt-1 pb-8 sm:px-7">
      <LoadingLabel label="Memuat pengaturan…" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-44 rounded-2xl" />
      ))}
    </div>
  );
}
