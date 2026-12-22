"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { subscribeWithAuth } from "@/lib/supabase/realtime";

// Jumlah chat belum dibaca untuk pil oranye di menu Inbox (sidebar + menu bawah).
// Diambil lewat sesi user (RLS berlaku). Di luar Inbox: disegarkan oleh Realtime
// tabel contacts, saat pindah halaman (paling sering tiap 15 detik), dan saat
// tab kembali terlihat. Di Inbox: daftar chat mengirim angkanya sendiri lewat
// useSetUnreadCount, jadi tidak ada query ganda.
const UnreadContext = createContext<number | null>(null);
const SetUnreadContext = createContext<(count: number) => void>(() => {});

const MIN_INTERVAL_MS = 15_000;
const LIVE_DEBOUNCE_MS = 1500;

export function UnreadProvider({ workspaceId, children }: { workspaceId: string; children: React.ReactNode }) {
  const [count, setCount] = useState<number | null>(null);
  const pathname = usePathname();
  const lastFetch = useRef({ ws: "", at: 0 });
  const currentWs = useRef(workspaceId);
  const onInbox = /^\/w\/[^/]+\/inbox(\/|$)/.test(pathname);

  // Pesan masuk saat user di halaman lain. RLS: CS hanya menerima kontaknya.
  useEffect(() => {
    if (onInbox) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const unsubscribe = subscribeWithAuth(`unread:${workspaceId}`, (channel, supabase) =>
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "contacts", filter: `workspace_id=eq.${workspaceId}` },
        () => {
          clearTimeout(timer);
          timer = setTimeout(async () => {
            const { data } = await supabase.rpc("inbox_summary", { ws: workspaceId });
            const row = data?.[0];
            if (row && !cancelled) setCount(Number(row.belum_dibaca));
          }, LIVE_DEBOUNCE_MS);
        },
      ),
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [workspaceId, onInbox]);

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

  return (
    <SetUnreadContext value={setCount}>
      <UnreadContext value={count}>{children}</UnreadContext>
    </SetUnreadContext>
  );
}

export function useSetUnreadCount() {
  return useContext(SetUnreadContext);
}

export function useUnreadCount() {
  return useContext(UnreadContext);
}

// Pil oranye: jumlah perlu perhatian. Disembunyikan bila 0 atau belum dimuat.
export function formatCount(n: number) {
  return n > 99 ? "99+" : n.toLocaleString("id-ID");
}
