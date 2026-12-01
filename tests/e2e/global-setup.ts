// Waktu mulai run, dipakai global-teardown untuk membersihkan data yang
// tercatat selama run (proses runner yang sama, jadi env tetap ada).
export default function globalSetup() {
  process.env.E2E_STARTED_AT = new Date().toISOString();
}
