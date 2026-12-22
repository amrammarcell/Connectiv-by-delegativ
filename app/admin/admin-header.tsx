import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { SegmentedControl, SegmentedItem } from "@/components/ui/segmented-control";

const NAV = [
  { href: "/admin", label: "Ringkasan" },
  { href: "/admin/metrik", label: "Metrik pilot" },
  { href: "/admin/log-akses", label: "Log akses" },
] as const;

export type AdminSection = (typeof NAV)[number]["href"];

export function AdminHeader({ active }: { active: AdminSection }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 hairline-b bg-background/94 px-4 py-3 backdrop-blur-xl sm:px-7">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 max-sm:contents">
        <Link href="/" aria-label="Connectiv" className="rounded-md outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <Brand />
        </Link>
        <span className="rounded-full bg-primary px-2.5 max-sm:mr-auto py-1 text-xs font-semibold text-primary-foreground">
          Admin Delegativ
        </span>
        <nav aria-label="Menu admin" className="max-sm:order-last max-sm:w-full">
          <SegmentedControl className="sm:w-auto">
          {NAV.map((item) => (
            <SegmentedItem key={item.href} active={item.href === active} render={<Link href={item.href} />}>
              {item.label}
            </SegmentedItem>
            ))}
          </SegmentedControl>
        </nav>
      </div>
      <form action={signOut}>
        <Button type="submit" variant="secondary">
          Keluar
        </Button>
      </form>
    </header>
  );
}
