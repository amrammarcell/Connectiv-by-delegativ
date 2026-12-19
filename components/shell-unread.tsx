"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Jumlah chat belum dibaca untuk pil oranye di menu Inbox (sidebar + menu bawah).
// Diambil lewat sesi user (RLS berlaku), disegarkan saat pindah halaman
// (paling sering tiap 15 detik) dan saat tab kembali terlihat.
const UnreadContext = createContext<number | null>(null);

const MIN_INTERVAL_MS = 15_000;

export function UnreadProvider({ workspaceId, children }: { workspaceId: string; children: React.ReactNode }) {
  const [count, setCount] = useState<number | null>(null);
  const pathname = usePathname();
  const lastFetch = useRef({ ws: "", at: 0 });
  const currentWs = useRef(workspaceId);

  useEffect(() => {
    currentWs.current = workspaceId;
    const supabase = createClient();
    async function load(force: boolean) {
      const last = lastFetch.current;
      if (!force && last.ws === workspaceId && Date.now() - last.at < MIN_INTERVAL_MS) return;
      lastFetch.current = { ws: workspaceId, at: Date.now() };
      const { data } = await supabase.rpc("inbox_summary", { ws: workspaceId });
      const row = data?.[0];
      // Abaikan jawaban untuk workspace lama (user sudah pindah workspace).
      if (row && currentWs.current === workspaceId) setCount(Number(row.belum_dibaca));
    }
    void load(false);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [workspaceId, pathname]);

  return <UnreadContext value={count}>{children}</UnreadContext>;
}

export function useUnreadCount() {
  return useContext(UnreadContext);
}

// Pil oranye: jumlah perlu perhatian. Disembunyikan bila 0 atau belum dimuat.
export function formatCount(n: number) {
  return n > 99 ? "99+" : n.toLocaleString("id-ID");
}
