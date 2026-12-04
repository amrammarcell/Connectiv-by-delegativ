import { account, adminClient, deleteTestContacts, deleteTestNumbers, deleteTestStages, userIdByEmail, workspaceId } from "./env";

// Jaring pengaman setelah semua test:
// - hapus kontak uji yang tersisa jika run terhenti di tengah, lalu nomor WA uji
//   dan stage uji (urutan stage asli dirapikan kembali);
// - hapus kunjungan halaman (metrik pilot) yang tercatat untuk akun QA selama
//   run ini, supaya test tidak menggelembungkan metrik workspace demo.
export default async function globalTeardown() {
  const admin = adminClient();
  await deleteTestContacts(admin);
  await deleteTestNumbers(admin);
  await deleteTestStages(admin);

  const startedAt = process.env.E2E_STARTED_AT;
  if (!startedAt) return;
  const [ws, ...users] = await Promise.all([
    workspaceId(admin),
    userIdByEmail(admin, account("owner").email),
    userIdByEmail(admin, account("cs").email),
  ]);
  const { error } = await admin
    .from("page_visits")
    .delete()
    .eq("workspace_id", ws)
    .in("user_id", users)
    .gte("pada", startedAt);
  if (error) throw error;
}
