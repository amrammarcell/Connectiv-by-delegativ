// Dev server terhadap project Supabase khusus test (.env.test.local).
// Pakai: npm run dev:test -- --port 3006
// Env proses menang atas .env.local di Next.js, jadi variabel lain (mis.
// token webhook) tetap dari .env.local.
import { spawn } from "node:child_process";
import { assertNotProductionDb } from "../tests/helpers/production-db";

process.loadEnvFile(".env.test.local");
assertNotProductionDb(process.env.NEXT_PUBLIC_SUPABASE_URL);

const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
