import { NumberMonogram } from "@/components/inbox/number-badge";
import { formatRupiah } from "@/lib/deals";
import { SectionCard } from "@/components/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDuration } from "@/lib/response-time";
import { createClient } from "@/lib/supabase/server";
import { numberComparison, type WaNumberInfo } from "@/lib/wa-numbers";

// Durasi respon; lebih lambat dari batas pertama → oranye tebal.
export function SlowDuration({ minutes, limit }: { minutes: number | null; limit: number }) {
  if (minutes === null) return <>—</>;
  const slow = minutes >= limit;
  return (
    <span className={slow ? "font-bold text-attention-text" : undefined} title={slow ? `Lebih lambat dari ${limit} mnt` : undefined}>
      {formatDuration(minutes)}
    </span>
  );
}

// Perbandingan sales per nomor WhatsApp untuk rentang dashboard. Hanya tampil
// jika workspace punya lebih dari satu nomor. Pemanggil sudah memastikan
// Owner/Supervisor (requireWorkspace); RLS tetap berlaku (security invoker).
export async function NumberComparisonTable({
  ws,
  dari,
  sampai,
  numbers,
  memberName,
  limitMenit,
}: {
  ws: string;
  dari: string;
  sampai: string;
  numbers: WaNumberInfo[];
  memberName: Record<string, string>;
  // Batas pertama waktu tanggapan (menit).
  limitMenit: number;
}) {
  if (numbers.length <= 1) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dashboard_numbers", { ws, dari, sampai });
  if (error) throw new Error(`dashboard_numbers: ${error.message}`);
  const rows = numberComparison(numbers, data ?? []);

  return (
    <SectionCard
      id="h-nomor"
      title="Perbandingan nomor & sales"
      description="Chat, closing, dan revenue dari kontak baru di periode ini (per nomor terakhir kontak, deal batal tidak dihitung). Median respon per nomor yang menerima chat."
    >
      <div className="overflow-x-auto">
        <Table className="min-w-[620px]">
          <TableHeader>
            <TableRow>
              <TableHead>Nomor</TableHead>
              <TableHead>Sales</TableHead>
              <TableHead className="text-right">Chat</TableHead>
              <TableHead className="text-right">Median respon</TableHead>
              <TableHead className="text-right">Closing</TableHead>
              <TableHead className="text-right">Revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.number?.id ?? "lainnya"}>
                <TableCell className="font-semibold">
                  <span className="inline-flex items-center gap-2">
                    {r.number ? <NumberMonogram label={r.number.label} className="size-6 text-[11px]" /> : null}
                    {r.number?.label ?? "Nomor dihapus / tidak diketahui"}
                  </span>
                </TableCell>
                <TableCell>{r.number?.csPemilik ? (memberName[r.number.csPemilik] ?? "Pengguna") : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.chat.toLocaleString("id-ID")}</TableCell>
                <TableCell className="text-right tabular-nums">
                  <SlowDuration minutes={r.medianMenit != null ? Number(r.medianMenit) : null} limit={limitMenit} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {r.closing.toLocaleString("id-ID")}
                  {r.chat > 0 && (
                    <span className="ml-1 text-muted-foreground">
                      ({((r.closing / r.chat) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%)
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{r.revenue ? formatRupiah(r.revenue) : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </SectionCard>
  );
}