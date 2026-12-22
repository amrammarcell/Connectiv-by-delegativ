import { NumberMonogram } from "@/components/inbox/number-badge";
import { formatRupiah } from "@/lib/deals";
import { formatDuration } from "@/lib/response-time";
import { createClient } from "@/lib/supabase/server";
import { numberComparison, type WaNumberInfo } from "@/lib/wa-numbers";

// Perbandingan sales per nomor WhatsApp untuk rentang dashboard. Hanya tampil
// jika workspace punya lebih dari satu nomor. Pemanggil sudah memastikan
// Owner/Supervisor (requireWorkspace); RLS tetap berlaku (security invoker).
export async function NumberComparisonTable({
  ws,
  dari,
  sampai,
  numbers,
  memberName,
}: {
  ws: string;
  dari: string;
  sampai: string;
  numbers: WaNumberInfo[];
  memberName: Record<string, string>;
}) {
  if (numbers.length <= 1) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dashboard_numbers", { ws, dari, sampai });
  if (error) throw new Error(`dashboard_numbers: ${error.message}`);
  const rows = numberComparison(numbers, data ?? []);

  return (
    <section aria-labelledby="h-nomor" className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
      <div>
        <h2 id="h-nomor" className="text-base font-bold">
          Perbandingan nomor & sales
        </h2>
        <p className="text-[13px] text-muted-foreground">
          Chat, closing, dan revenue dari kontak baru di periode ini (per nomor terakhir kontak, deal batal tidak dihitung). Median
          respon per nomor yang menerima chat.
        </p>
      </div>
      <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full min-w-[560px] text-[13px]">
          <thead>
            <tr className="text-right text-muted-foreground">
              <th scope="col" className="py-1.5 text-left font-semibold">
                Nomor
              </th>
              <th scope="col" className="text-left font-semibold">
                Sales
              </th>
              <th scope="col" className="font-semibold">
                Chat
              </th>
              <th scope="col" className="font-semibold">
                Median respon
              </th>
              <th scope="col" className="font-semibold">
                Closing
              </th>
              <th scope="col" className="font-semibold">
                Revenue
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.number?.id ?? "lainnya"} className="border-t text-right">
                <th scope="row" className="py-2 text-left font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {r.number ? <NumberMonogram label={r.number.label} /> : null}
                    {r.number?.label ?? "Nomor dihapus / tidak diketahui"}
                  </span>
                </th>
                <td className="text-left text-secondary-foreground">
                  {r.number?.csPemilik ? (memberName[r.number.csPemilik] ?? "Pengguna") : "—"}
                </td>
                <td>{r.chat.toLocaleString("id-ID")}</td>
                <td>{r.medianMenit != null ? formatDuration(r.medianMenit) : "—"}</td>
                <td>
                  {r.closing.toLocaleString("id-ID")}
                  {r.chat > 0 && (
                    <span className="ml-1 text-muted-foreground">
                      ({((r.closing / r.chat) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%)
                    </span>
                  )}
                </td>
                <td className="font-semibold">{r.revenue ? formatRupiah(r.revenue) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
