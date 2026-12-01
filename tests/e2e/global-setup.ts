import { randomInt } from "node:crypto";
import { E2E_NUMBER_LABEL, adminClient, deleteTestNumbers, workspaceId } from "./env";

// Waktu mulai run, dipakai global-teardown untuk membersihkan data yang
// tercatat selama run (proses runner yang sama, jadi env tetap ada).
//
// Nomor WA kedua (berawalan E2E-TEST, tanpa CS pemilik) dibuat di sini,
// sebelum halaman mana pun dibuka: daftar nomor di-cache per workspace
// (lib/workspace-cache.ts), jadi nomor yang ditambah di tengah run baru
// terlihat setelah cache kedaluwarsa. Tanpa CS pemilik, tab default semua
// peran tetap "Semua nomor" sehingga spec lain tidak terpengaruh.
// phone_number_id palsu (bukan angka) supaya tidak mungkin cocok dengan webhook.
export default async function globalSetup() {
  process.env.E2E_STARTED_AT = new Date().toISOString();
  const admin = adminClient();
  await deleteTestNumbers(admin);
  const { error } = await admin.from("wa_numbers").insert({
    workspace_id: await workspaceId(admin),
    phone_number_id: `e2e-${Date.now()}-${randomInt(1000, 9999)}`,
    waba_id: "e2e",
    label: E2E_NUMBER_LABEL,
  });
  if (error) throw error;
}
