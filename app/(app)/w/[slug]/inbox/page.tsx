import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { EmptyState } from "@/components/states";

export const metadata: Metadata = { title: "Inbox" };

export default function InboxPage() {
  return (
    <div className="hidden flex-1 p-3 pl-0 md:flex">
      <div className="flex flex-1 items-center justify-center rounded-2xl bg-card">
        <EmptyState icon={MessagesSquare} title="Pilih percakapan">
          Chat dari WhatsApp CS muncul otomatis di daftar sebelah kiri, lengkap dengan lama menunggu balasan.
        </EmptyState>
      </div>
    </div>
  );
}
