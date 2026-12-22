"use client";

import { useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdMetrics } from "@/lib/dashboard";
import { formatRupiah } from "@/lib/deals";
import { SectionCard } from "@/components/section-card";
import { SegmentedControl, SegmentedItem } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

type SortKey = "biayaPerClosing" | "roas" | "biayaPerChat" | "spend";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "biayaPerClosing", label: "Biaya / closing" },
  { key: "roas", label: "ROAS" },
  { key: "biayaPerChat", label: "Biaya / chat" },
  { key: "spend", label: "Spend" },
];

const money = (v: number | null) => (v === null ? "—" : formatRupiah(v));

export function AdsTable({ rows }: { rows: AdMetrics[] }) {
  const [sort, setSort] = useState<SortKey>("biayaPerClosing");
  const ads = rows.filter((r) => r.meta_ad_id);
  const organic = rows.find((r) => !r.meta_ad_id);

  const sorted = [...ads].sort((a, b) => {
    const av = a[sort];
    const bv = b[sort];
    if (av === null) return 1;
    if (bv === null) return -1;
    // ROAS dan spend: besar dulu; biaya: murah dulu.
    return sort === "roas" || sort === "spend" ? bv - av : av - bv;
  });

  const closingCosts = ads.map((a) => a.biayaPerClosing).filter((v): v is number => v !== null);
  const best = closingCosts.length > 1 ? Math.min(...closingCosts) : null;
  const worst = closingCosts.length > 1 ? Math.max(...closingCosts) : null;

  return (
    <SectionCard
      id="h-iklan"
      title="Performa per iklan"
      description="Atribusi first-touch · chat dan closing dari kontak yang masuk di periode ini"
      aside={
        <SegmentedControl aria-label="Urutkan">
          {SORTS.map((s) => (
            <SegmentedItem key={s.key} active={sort === s.key} onClick={() => setSort(s.key)} className="min-w-fit flex-auto text-xs">
              {s.label}
            </SegmentedItem>
          ))}
        </SegmentedControl>
      }
    >
      <div className="overflow-x-auto">
        <Table className="min-w-[980px] tabular-nums">
          <TableHeader>
            <TableRow>
              <TableHead>Iklan</TableHead>
              <TableHead className="text-right">Spend</TableHead>
              <TableHead className="text-right">Chat</TableHead>
              <TableHead className="text-right">Closing</TableHead>
              <TableHead className="text-right">Revenue</TableHead>
              <TableHead className="text-right">Revenue repeat</TableHead>
              <TableHead className="text-right">Biaya / chat</TableHead>
              <TableHead className="text-right font-bold text-foreground">Biaya / closing</TableHead>
              <TableHead className="text-right">ROAS</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((r) => (
              <TableRow key={r.meta_ad_id}>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-semibold">{r.nama_iklan ?? `Iklan ${r.meta_ad_id}`}</span>
                    <span className="text-xs text-muted-foreground">{r.nama_campaign ?? `ID ${r.meta_ad_id}`}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right">{money(r.spend || null)}</TableCell>
                <TableCell className="text-right">{r.chat}</TableCell>
                <TableCell className="text-right">{r.closing}</TableCell>
                <TableCell className="text-right">{money(r.revenue || null)}</TableCell>
                <TableCell className="text-right">{money(r.revenue_ulang || null)}</TableCell>
                <TableCell className="text-right">{money(r.biayaPerChat)}</TableCell>
                <TableCell className="text-right">
                  {r.closing === 0 && r.spend > 0 ? (
                    <span className="font-semibold text-attention-text">Belum ada</span>
                  ) : (
                    <span
                      title={
                        r.biayaPerClosing !== null && r.biayaPerClosing === best
                          ? "Termurah"
                          : r.biayaPerClosing !== null && r.biayaPerClosing === worst
                            ? "Termahal"
                            : undefined
                      }
                      className={cn(
                        "inline-block rounded-full font-bold",
                        r.biayaPerClosing !== null && r.biayaPerClosing === best && "bg-primary px-2.5 py-0.5 text-primary-foreground",
                        r.biayaPerClosing !== null &&
                          r.biayaPerClosing === worst &&
                          best !== worst &&
                          "bg-attention-soft px-2.5 py-0.5 text-attention-soft-foreground",
                      )}
                    >
                      {money(r.biayaPerClosing)}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right font-semibold">
                  {r.roas === null ? "—" : `${r.roas.toLocaleString("id-ID", { maximumFractionDigits: 1 })}x`}
                </TableCell>
              </TableRow>
            ))}
            {organic && (
              <TableRow className="text-muted-foreground">
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-semibold text-foreground">Organik / Tidak diketahui</span>
                    <span className="text-xs">Chat tanpa data referral iklan</span>
                  </div>
                </TableCell>
                <TableCell className="text-right">—</TableCell>
                <TableCell className="text-right">{organic.chat}</TableCell>
                <TableCell className="text-right">{organic.closing}</TableCell>
                <TableCell className="text-right">{money(organic.revenue || null)}</TableCell>
                <TableCell className="text-right">{money(organic.revenue_ulang || null)}</TableCell>
                <TableCell className="text-right">—</TableCell>
                <TableCell className="text-right">—</TableCell>
                <TableCell className="text-right">—</TableCell>
              </TableRow>
            )}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                  Belum ada data di periode ini.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </SectionCard>
  );
}
