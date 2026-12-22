import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Lightbulb } from "lucide-react";
import { AdsTable } from "@/components/dashboard/ads-table";
import { CustomRange } from "@/components/dashboard/custom-range";
import { NumberComparisonTable, SlowDuration } from "@/components/dashboard/number-comparison";
import { FilterForm } from "@/components/filter-form";
import { NativeSelect } from "@/components/native-select";
import { Notice, SectionCard } from "@/components/section-card";
import { buttonVariants } from "@/components/ui/button";
import { SegmentedControl, SegmentedItem, segmentedTrackClass } from "@/components/ui/segmented-control";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DashboardSkeleton } from "@/components/states";
import { PageHeader } from "@/components/page-header";
import { logPageVisit } from "@/lib/activity";
import { requireWorkspace } from "@/lib/auth";
import {
  cheapChatInsight,
  formatRangeLabel,
  parseRevenueMode,
  RANGE_ORDER,
  RANGES,
  rangeParams,
  resolveRange,
  todayJakarta,
  summarize,
  summarizeOrders,
  withMetrics,
} from "@/lib/dashboard";
import { ALASAN_LABEL, formatRupiah } from "@/lib/deals";
import { formatDuration } from "@/lib/response-time";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { getMembers, getWaNumberLabels, getWaNumbers } from "@/lib/workspace-data";

export const metadata: Metadata = { title: "Dashboard" };

export default function Page({ params, searchParams }: PageProps<"/w/[slug]/dashboard">) {
  return (
    <>
      <PageHeader title="Dashboard" description="Performa iklan sampai closing" />
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardContent params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const compact = (v: number) =>
  v >= 1_000_000
    ? `Rp ${(v / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`
    : v >= 1_000
      ? `Rp ${Math.round(v / 1_000).toLocaleString("id-ID")} rb`
      : formatRupiah(v);

async function DashboardContent({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const [access, numbers] = await Promise.all([requireWorkspace(slug), getWaNumberLabels(slug)]);
  if (!(access.canManage || access.peran === "supervisor")) {
    return (
      <Notice className="mx-4 max-w-xl p-5 text-[15px] sm:mx-7">Dashboard hanya untuk Owner dan Supervisor.</Notice>
    );
  }

  // Metrik pilot: Owner/Supervisor membuka dashboard ≥ 3x per minggu.
  logPageVisit(access.user.id, access.workspace.id, "dashboard");

  const now = new Date();
  const range = resolveRange(query, now);
  const { dari, sampai } = range;
  const revenueMode = parseRevenueMode(query.revenue);
  const ws = access.workspace.id;
  const members = await getMembers(slug);
  const nomor = typeof query.nomor === "string" && numbers[query.nomor] ? query.nomor : "";
  const cs = typeof query.cs === "string" && members.some((m) => m.id === query.cs) ? query.cs : "";
  const filter = { ws, dari, sampai, p_wa_number: nomor || null, p_cs: cs || null };
  const supabase = await createClient();
  const [ads, orders, funnel, lost, response, accounts, firstSpend, uniqueCustomers] = await Promise.all([
    supabase.rpc("dashboard_ads_v3", filter),
    supabase.rpc("dashboard_orders", filter),
    supabase.rpc("dashboard_funnel_v2", filter),
    supabase.rpc("dashboard_lost_reasons_v2", filter),
    supabase.rpc("dashboard_response_v2", filter),
    supabase.from("ad_accounts").select("status_sync, terakhir_sync_pada").eq("workspace_id", ws),
    // Tanggal spend paling awal yang tersinkron (untuk petunjuk rentang lama).
    supabase.from("ad_insights_daily").select("tanggal").eq("workspace_id", ws).order("tanggal").limit(1),
    // Satu pelanggan bisa chat ke beberapa nomor sales (satu thread per nomor).
    // Gagal (fungsi belum ada) → angka tidak ditampilkan.
    supabase.rpc("dashboard_unique_customers", filter),
  ]);
  for (const r of [ads, orders, funnel, lost, response]) if (r.error) throw new Error(`dashboard: ${r.error.message}`);
  const firstSpendDate = firstSpend.data?.[0]?.tanggal ?? null;
  // Filter selain rentang; ikut di link rentang dan form tanggal kustom.
  const keep = (mode = revenueMode): Record<string, string> => ({
    ...(nomor ? { nomor } : {}),
    ...(cs ? { cs } : {}),
    ...(mode === "kohort" ? { revenue: "kohort" } : {}),
  });
  const linkQuery = (r: Parameters<typeof rangeParams>[0], mode = revenueMode) =>
    `/w/${slug}/dashboard?${new URLSearchParams({ ...rangeParams(r), ...keep(mode) })}`;
  const filtered = Boolean(nomor || cs);
  const funnelData = funnel.data ?? [];
  const lostData = lost.data ?? [];
  const responseData = response.data ?? [];

  const rows = (ads.data ?? []).map(withMetrics);
  const s = summarize(rows);
  const insight = cheapChatInsight(rows);
  const o = summarizeOrders(orders.data?.[0]);
  const pct = (part: number, whole: number) =>
    `${((part / whole) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`;
  const funnelRows = funnelData;
  const lostRows = lostData;
  const lostTotal = lostRows.reduce((t, r) => t + Number(r.jumlah), 0);
  const responseTotal = responseData.find((r) => r.is_total);
  const responseByCs = responseData.filter((r) => !r.is_total);
  const memberName = Object.fromEntries(members.map((m) => [m.id, m.nama]));
  const lastSync = (accounts.data ?? [])
    .map((a) => a.terakhir_sync_pada)
    .filter(Boolean)
    .sort()
    .at(-1);

  const revenue =
    revenueMode === "order"
      ? {
          value: o.revenue ? compact(o.revenue) : "—",
          sub: o.revenue ? `${compact(o.revenueBaru)} baru · ${compact(o.revenueUlang)} repeat` : "per tanggal order",
        }
      : { value: s.revenue ? compact(s.revenue) : "—", sub: `${compact(s.revenueIklan)} dari iklan` };
  const medianMenit = responseTotal?.median_menit != null ? Number(responseTotal.median_menit) : null;
  const slowMedian = medianMenit !== null && medianMenit >= access.workspace.batas_kuning_menit;
  const tiles: { label: string; value: string; sub: string; extra?: string; attention?: boolean }[] = [
    {
      label: "Chat masuk",
      value: s.chat.toLocaleString("id-ID"),
      sub: `${s.chatIklan} dari iklan · ${s.chatOrganik} organik`,
      extra:
        typeof uniqueCustomers.data === "number"
          ? `${uniqueCustomers.data.toLocaleString("id-ID")} pelanggan unik`
          : undefined,
    },
    { label: "Spend iklan", value: s.spend ? compact(s.spend) : "—", sub: `${rows.filter((r) => r.meta_ad_id).length} iklan` },
    revenueMode === "order"
      ? {
          label: "Order",
          value: o.order.toLocaleString("id-ID"),
          sub: `${o.orderBaru.toLocaleString("id-ID")} baru · ${o.orderUlang.toLocaleString("id-ID")} repeat`,
        }
      : {
          label: "Closing",
          value: s.closing.toLocaleString("id-ID"),
          sub: s.chat ? `${pct(s.closing, s.chat)} dari chat` : "—",
        },
    {
      label: "ROAS",
      value: s.roas !== null ? `${s.roas.toLocaleString("id-ID", { maximumFractionDigits: 1 })}x` : "—",
      sub: revenueMode === "order" ? "revenue iklan (kohort lead) ÷ spend" : "revenue iklan ÷ spend",
    },
    {
      label: "Median balas",
      value: medianMenit !== null ? formatDuration(medianMenit) : "—",
      sub: slowMedian ? `lebih lambat dari ${access.workspace.batas_kuning_menit} mnt` : "sampai balasan pertama CS",
      attention: slowMedian,
    },
    {
      label: "Dibalas cepat",
      value: responseTotal?.total ? `${Math.round((Number(responseTotal.cepat) / Number(responseTotal.total)) * 100)}%` : "—",
      sub: `dalam ${access.workspace.batas_kuning_menit} mnt`,
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 pt-1 pb-8 sm:px-7">
      <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Panel tanggal kustom menempel ke nav (relative), bukan ke track yang bisa digeser. */}
        <nav aria-label="Rentang tanggal" className="relative w-full min-w-0 xl:w-auto">
          <div className={segmentedTrackClass}>
          {RANGE_ORDER.map((key) => (
            <SegmentedItem
              key={key}
              active={range.preset === key}
              render={<Link href={linkQuery({ preset: key, dari, sampai })} />}
              className="min-w-fit flex-auto"
            >
              {RANGES[key]}
            </SegmentedItem>
          ))}
          <CustomRange
            key={`${dari}-${sampai}`}
            action={`/w/${slug}/dashboard`}
            active={range.preset === null}
            dari={dari}
            sampai={sampai}
            today={todayJakarta(now)}
            keep={keep()}
          />
          </div>
        </nav>
        <FilterForm key={`${nomor}-${cs}`} action={`/w/${slug}/dashboard`} className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          {Object.entries(rangeParams(range)).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {revenueMode === "kohort" && <input type="hidden" name="revenue" value="kohort" />}
          {Object.keys(numbers).length > 1 && (
            <NativeSelect name="nomor" aria-label="Filter nomor WhatsApp" defaultValue={nomor} className="min-w-0">
              <option value="">Semua nomor WA</option>
              {Object.entries(numbers).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          )}
          <NativeSelect name="cs" aria-label="Filter CS" defaultValue={cs} className="min-w-0">
            <option value="">Semua CS</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nama}
              </option>
            ))}
          </NativeSelect>
          {filtered && (
            <Link
              href={linkQuery(range)}
              className={cn(buttonVariants({ variant: "ghost" }), "max-sm:col-span-2")}
            >
              Hapus filter
            </Link>
          )}
        </FilterForm>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <nav aria-label="Dasar perhitungan revenue" className="order-last w-full sm:w-auto">
          <SegmentedControl>
            {(
              [
                ["order", "Per tanggal order"],
                ["kohort", "Per kohort lead"],
              ] as const
            ).map(([mode, label]) => (
              <SegmentedItem key={mode} active={revenueMode === mode} render={<Link href={linkQuery(range, mode)} />}>
                {label}
              </SegmentedItem>
            ))}
          </SegmentedControl>
        </nav>
        <p className="text-[13px] text-muted-foreground">
          <span data-testid="rentang-aktif" className="font-semibold text-foreground">
            {formatRangeLabel(dari, sampai)}
          </span>{" "}
          ·{" "}
          {lastSync
            ? `spend disinkronkan ${new Date(lastSync).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })}`
            : "spend iklan belum tersambung"}
        </p>
      </div>
      </div>

      {range.notice && (
        <Notice role="status" tone="attention">
          {range.notice}
        </Notice>
      )}

      {firstSpendDate && dari < firstSpendDate && (
        <p className="-mt-2 px-4 text-[13px] text-muted-foreground">
          Data spend iklan baru tersedia sejak {formatRangeLabel(firstSpendDate, firstSpendDate)}, jadi spend, biaya per closing, dan
          ROAS untuk awal periode ini mungkin belum lengkap.
        </p>
      )}

      {filtered && (
        <Notice>
          Filter {[nomor && `nomor ${numbers[nomor]}`, cs && `CS ${members.find((m) => m.id === cs)?.nama}`].filter(Boolean).join(" dan ")}{" "}
          berlaku untuk chat, closing, revenue, funnel, alasan Lost, dan kecepatan respon. Spend iklan tidak bisa dipecah per
          nomor atau CS, jadi biaya per closing dan ROAS memakai spend penuh tiap iklan.
        </Notice>
      )}

      {!accounts.data?.length && (
        <Notice>
          Data spend iklan belum ada. Hubungkan ad account Meta di halaman Admin supaya biaya per chat, biaya per closing, dan
          ROAS terhitung. Chat, closing, dan revenue tetap dihitung dari WhatsApp.
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="col-span-2 flex min-w-0 flex-col gap-1 rounded-2xl bg-primary p-5 text-primary-foreground">
          <span className="text-[13px] text-[#aeaeb2]">Revenue</span>
          <span className="truncate text-[32px] leading-10 font-extrabold tracking-[-0.03em] tabular-nums sm:text-[40px] sm:leading-[48px]">
            {revenue.value}
          </span>
          <span className="text-[13px] text-[#aeaeb2]">{revenue.sub}</span>
          <span
            title="Khusus closing dari iklan"
            className="mt-2 inline-flex w-fit max-w-full items-baseline gap-1.5 rounded-full bg-attention px-3 py-1 text-xs font-bold text-attention-foreground"
          >
            <span>Biaya per closing</span>
            <span className="tabular-nums">{s.biayaPerClosing ? compact(s.biayaPerClosing) : "—"}</span>
          </span>
        </div>
        {tiles.map((t) => (
          <div key={t.label} className="flex min-w-0 flex-col gap-1 rounded-2xl bg-card px-4 py-4 sm:px-[18px]">
            <span className="text-[13px] text-muted-foreground">{t.label}</span>
            <span className="truncate text-[22px] leading-8 font-bold tracking-[-0.02em] tabular-nums sm:text-[26px]">{t.value}</span>
            {t.extra && (
              <span data-testid="unique-customers" className="text-xs font-medium text-label-secondary">
                {t.extra}
              </span>
            )}
            <span className={cn("text-xs", t.attention ? "font-semibold text-attention-text" : "text-muted-foreground")}>{t.sub}</span>
          </div>
        ))}
      </div>

      {insight && (
        <Notice tone="attention" className="flex items-start gap-3 text-sm leading-5">
          <Lightbulb aria-hidden className="mt-px size-[18px] shrink-0 text-attention-text" />
          <span>
            <strong>{insight.ad.nama_iklan ?? `Iklan ${insight.ad.meta_ad_id}`}</strong> punya biaya per chat paling murah (
            {formatRupiah(insight.ad.biayaPerChat!)})
            {insight.kind === "tanpa-closing"
              ? ", tetapi belum menghasilkan closing sama sekali."
              : `, tetapi biaya per closing-nya ${formatRupiah(insight.ad.biayaPerClosing!)}, termahal di antara semua iklan.`}{" "}
            Chat murah belum tentu jadi penjualan.
          </span>
        </Notice>
      )}

      <AdsTable rows={rows} />

      <NumberComparisonTable limitMenit={access.workspace.batas_kuning_menit} ws={ws} dari={dari} sampai={sampai} numbers={await getWaNumbers(slug)} memberName={memberName} />

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3 xl:gap-4">
        <SectionCard
          id="h-funnel"
          title="Funnel pipeline"
          description="Persentase lanjut dari stage sebelumnya"
          cardClassName="gap-3.5 px-[18px] py-4"
        >
          {funnelRows.map((f, i) => {
            const first = Number(funnelRows[0]?.jumlah) || 0;
            const prev = i === 0 ? null : Number(funnelRows[i - 1]?.jumlah);
            const pct = prev ? Math.round((Number(f.jumlah) / prev) * 100) : null;
            return (
              <div key={f.nama} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate font-medium">{f.nama}</span>
                  <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                    <span className="font-bold text-foreground">{Number(f.jumlah).toLocaleString("id-ID")}</span>
                    {i > 0 && ` · ${pct === null ? "—" : `${pct}%`}`}
                  </span>
                </div>
                <Bar
                  value={first ? Math.round((Number(f.jumlah) / first) * 100) : 0}
                  className={f.tipe === "closing" ? "bg-attention" : "bg-primary"}
                />
              </div>
            );
          })}
        </SectionCard>

        <SectionCard
          id="h-lost"
          title="Alasan Lost"
          description={`${lostTotal} kontak Lost di periode ini`}
          cardClassName="gap-3.5 px-[18px] py-4"
        >
          {lostRows.map((l) => {
            const pct = lostTotal ? Math.round((Number(l.jumlah) / lostTotal) * 100) : 0;
            return (
              <div key={l.alasan} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate font-medium">{ALASAN_LABEL[l.alasan]}</span>
                  <span className="shrink-0 text-[13px] font-bold tabular-nums">{pct}%</span>
                </div>
                <Bar value={pct} className="bg-primary" />
              </div>
            );
          })}
          {!lostRows.length && <p className="m-auto py-4 text-[13px] text-muted-foreground">Belum ada kontak Lost.</p>}
        </SectionCard>

        <SectionCard
          id="h-respon"
          title="Kecepatan respon"
          description="Dari pesan customer sampai balasan pertama CS"
          className="lg:col-span-2 xl:col-span-1"
        >
          <dl className="grid grid-cols-3 px-[18px] py-4">
            {[
              { label: "Median", value: responseTotal?.median_menit },
              { label: "P90", value: responseTotal?.p90_menit },
            ].map((m) => (
              <div key={m.label} className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">{m.label}</dt>
                <dd className="text-xl font-bold tabular-nums">{m.value != null ? formatDuration(Number(m.value)) : "—"}</dd>
              </div>
            ))}
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">&lt; {access.workspace.batas_kuning_menit} mnt</dt>
              <dd className="text-xl font-bold tabular-nums">
                {responseTotal?.total ? `${Math.round((Number(responseTotal.cepat) / Number(responseTotal.total)) * 100)}%` : "—"}
              </dd>
            </div>
          </dl>
          {responseByCs.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>CS (kontak di-assign)</TableHead>
                  <TableHead className="text-right">Chat</TableHead>
                  <TableHead className="text-right">Median</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {responseByCs.map((r) => (
                  <TableRow key={r.assigned_to ?? "none"}>
                    <TableCell className="font-semibold">
                      {r.assigned_to ? (memberName[r.assigned_to] ?? "Pengguna") : "Belum di-assign"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.total}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      <SlowDuration minutes={r.median_menit != null ? Number(r.median_menit) : null} limit={access.workspace.batas_kuning_menit} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="px-[18px] pb-5 text-[13px] text-muted-foreground">Belum ada chat di periode ini.</p>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

function Bar({ value, className }: { value: number; className?: string }) {
  return (
    <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full", className)} style={{ width: `${value}%` }} />
    </div>
  );
}