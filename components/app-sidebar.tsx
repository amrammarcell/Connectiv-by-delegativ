"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChartColumn,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Inbox,
  KeyRound,
  LogOut,
  ShieldCheck,
  SlidersHorizontal,
  SquareKanban,
  Users,
} from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { Brand, LogoMark } from "@/components/brand";
import { formatCount, useUnreadCount } from "@/components/shell-unread";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MyWorkspace } from "@/lib/auth";
import { PERAN_LABEL, type Peran } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV = [
  { segment: "inbox", label: "Inbox", icon: Inbox },
  { segment: "pipeline", label: "Pipeline", icon: SquareKanban },
  { segment: "kontak", label: "Kontak", icon: Users },
  { segment: "dashboard", label: "Dashboard", icon: ChartColumn },
  { segment: "pengaturan", label: "Pengaturan", icon: SlidersHorizontal },
] as const;

type Props = {
  workspace: { nama: string; slug: string };
  workspaces: MyWorkspace[];
  user: { nama: string | null; email: string; isSuperAdmin: boolean };
  peran: Peran | null;
};

function userInitials(displayName: string) {
  return displayName
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");
}

const FOCUS = "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// Monogram: sales dibedakan lewat nama/inisial, bukan warna.
function Monogram({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground",
        className,
      )}
    >
      {userInitials(name)}
    </span>
  );
}

function WorkspaceMenu({ workspace, workspaces, user, compact = false }: Omit<Props, "peran"> & { compact?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex min-h-10 items-center gap-2 rounded-full text-left text-[15px] font-semibold text-foreground transition-ios pointer-coarse:min-h-11",
          FOCUS,
          compact
            ? "min-w-0 flex-1 px-1 hover:opacity-70"
            : "w-full justify-between bg-card px-3.5 shadow-ios hover:bg-white/70 aria-expanded:bg-fill",
        )}
      >
        <span className="flex min-w-0 flex-col">
          {!compact && <span className="text-[11px] leading-tight font-medium text-muted-foreground">Workspace</span>}
          <span className={cn("truncate", !compact && "text-sm leading-tight")}>{workspace.nama}</span>
        </span>
        {compact ? (
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="sr-only">· ganti workspace</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Ganti workspace</DropdownMenuLabel>
          {workspaces.map((w) => (
            <DropdownMenuItem key={w.slug} render={<Link href={`/w/${w.slug}/inbox`} />}>
              <span className="flex-1 truncate">{w.nama}</span>
              {w.slug === workspace.slug && <Check aria-hidden className="size-4" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {user.isSuperAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href="/admin" />}>
              <ShieldCheck aria-hidden className="size-4" />
              Admin Delegativ
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user, peran, compact = false }: Pick<Props, "user" | "peran"> & { compact?: boolean }) {
  const displayName = user.nama ?? user.email;
  const role = peran ? PERAN_LABEL[peran] : "Super Admin";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={compact ? `Akun ${displayName}` : undefined}
        className={cn(
          "flex items-center gap-2.5 rounded-xl text-left transition-ios",
          FOCUS,
          compact ? "size-11 shrink-0 justify-center rounded-full" : "min-h-12 w-full px-2 py-1.5 hover:bg-fill/70 aria-expanded:bg-fill/70",
        )}
      >
        <Monogram name={displayName} />
        {!compact && (
          <span className="flex min-w-0 flex-col text-[13px] leading-tight">
            <span className="truncate font-semibold text-foreground">{displayName}</span>
            <span className="text-xs text-muted-foreground">{role}</span>
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={compact ? "end" : "start"} side={compact ? "bottom" : "top"} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">{compact ? `${displayName} · ${role}` : user.email}</DropdownMenuLabel>
          <DropdownMenuItem render={<Link href="/akun" />}>
            <KeyRound aria-hidden className="size-4" />
            Ganti password
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => signOut()}>
          <LogOut aria-hidden className="size-4" />
          Keluar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function useActive(slug: string) {
  const pathname = usePathname();
  return (segment: string) => pathname.startsWith(`/w/${slug}/${segment}`);
}

// Pil oranye jumlah belum dibaca (hanya di menu Inbox).
function UnreadPill({ className }: { className?: string }) {
  const count = useUnreadCount();
  if (!count) return null;
  return (
    <span
      className={cn(
        "min-w-5 rounded-full bg-attention px-1.5 text-center text-xs leading-5 font-bold text-attention-foreground tabular-nums",
        className,
      )}
    >
      {formatCount(count)}
      <span className="sr-only"> belum dibaca</span>
    </span>
  );
}

// Laptop/tablet (≥ md): sidebar terang di kiri.
export function AppSidebar({ workspace, workspaces, user, peran }: Props) {
  const isActive = useActive(workspace.slug);
  return (
    <nav
      aria-label="Navigasi utama"
      className="hidden flex-col gap-4 bg-sidebar px-3 pt-5 pb-3 text-sidebar-foreground md:sticky md:top-0 md:flex md:h-screen md:w-[220px] md:shrink-0"
    >
      <Brand className="px-2.5 pt-0.5" />
      <WorkspaceMenu workspace={workspace} workspaces={workspaces} user={user} />
      <ul className="flex flex-col gap-0.5">
        {NAV.map(({ segment, label, icon: Icon }) => {
          const active = isActive(segment);
          return (
            <li key={segment}>
              <Link
                href={`/w/${workspace.slug}/${segment}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-10 items-center gap-2.5 rounded-[10px] px-2.5 text-sm transition-ios pointer-coarse:min-h-11",
                  FOCUS,
                  active
                    ? "bg-sidebar-primary font-semibold text-sidebar-primary-foreground"
                    : "font-medium hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
                )}
              >
                <Icon aria-hidden className="size-[18px]" strokeWidth={active ? 2.25 : 2} />
                <span className="flex-1">{label}</span>
                {segment === "inbox" && <UnreadPill />}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto hairline-t pt-2">
        <UserMenu user={user} peran={peran} />
      </div>
    </nav>
  );
}

// HP (< md): bar atas ringkas (logo, workspace, akun).
export function MobileTopBar({ workspace, workspaces, user, peran }: Props) {
  return (
    <div className="box-content flex h-13 shrink-0 items-center gap-2 bg-background px-3 pt-[env(safe-area-inset-top)] md:hidden">
      <LogoMark className="ml-1 size-6" />
      <span className="sr-only">Connectiv</span>
      <WorkspaceMenu workspace={workspace} workspaces={workspaces} user={user} compact />
      <UserMenu user={user} peran={peran} compact />
    </div>
  );
}

// HP (< md): tab bar bawah tembus pandang + blur, tab aktif oranye.
export function MobileBottomNav({ slug }: { slug: string }) {
  const isActive = useActive(slug);
  return (
    <nav
      aria-label="Navigasi utama"
      className="shrink-0 hairline-t bg-[rgb(249_249_249/0.94)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 md:hidden"
    >
      <ul className="grid grid-cols-5">
        {NAV.map(({ segment, label, icon: Icon }) => {
          const active = isActive(segment);
          return (
            <li key={segment}>
              <Link
                href={`/w/${slug}/${segment}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-[52px] flex-col items-center justify-center gap-0.5 pt-1.5 pb-1 text-[10px] leading-tight tracking-normal transition-ios",
                  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  active ? "font-semibold text-attention-text" : "font-medium text-muted-foreground",
                )}
              >
                <span className="relative">
                  <Icon aria-hidden className="size-6" strokeWidth={active ? 2.25 : 1.75} />
                  {segment === "inbox" && <UnreadPill className="absolute -top-1.5 left-3.5 min-w-[18px] px-1 text-[11px] leading-[18px]" />}
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
