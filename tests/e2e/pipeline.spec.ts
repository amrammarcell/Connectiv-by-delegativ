import { randomInt } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_PREFIX, WORKSPACE_SLUG, adminClient, authFile, createTestContact, deleteTestContacts, workspaceId, type Admin } from "./env";

// Pipeline per kolom: jumlah per stage di header, "Muat lebih" per kolom, dan
// kontak "hanya riwayat" (impor riwayat chat) yang disembunyikan dari stage
// pertama. Kontak uji berawalan E2E-TEST dihapus setelah test.
test.use({ storageState: authFile("owner") });

// Lebih dari satu halaman kolom (50) supaya "Muat lebih" pasti muncul.
const BULK = 52;

let admin: Admin;
let ws: string;
let second: { id: string; nama: string };
let oldest: string;
let historyNames: string[] = [];
const ids: string[] = [];

test.beforeAll(async () => {
  admin = adminClient();
  ws = await workspaceId(admin);
  const { data: stages, error } = await admin
    .from("stages")
    .select("id, nama")
    .eq("workspace_id", ws)
    .eq("tipe", "normal")
    .order("urutan")
    .limit(2);
  if (error || !stages || stages.length < 2) throw new Error("Workspace demo butuh minimal dua stage normal.");
  const [first] = stages;
  second = stages[1]!;
  const run = randomInt(1_000_000, 9_999_999);

  // Stage kedua: kontak lama (2020) sehingga berada di akhir kolom.
  const bulk = Array.from({ length: BULK }, (_, i) => ({
    workspace_id: ws,
    nomor_hp: `62800${run}${String(i).padStart(2, "0")}`,
    nama: `${E2E_PREFIX} pipe-bulk ${run} ${String(i).padStart(2, "0")}`,
    sumber: "organik",
    stage_id: second.id,
    pesan_terakhir_pada: new Date(Date.UTC(2020, 0, 1, 0, BULK - i)).toISOString(),
  }));
  const { data: bulkRows, error: bulkError } = await admin.from("contacts").insert(bulk).select("id, nama");
  if (bulkError) throw bulkError;
  ids.push(...bulkRows.map((r) => r.id));
  oldest = bulk[BULK - 1]!.nama;

  // Stage pertama: dua kontak hanya riwayat (pesan dari_history), paling baru.
  historyNames = [`${E2E_PREFIX} pipe-riwayat ${run} A`, `${E2E_PREFIX} pipe-riwayat ${run} B`];
  const now = new Date().toISOString();
  const { data: histRows, error: histError } = await admin
    .from("contacts")
    .insert(
      historyNames.map((nama, i) => ({
        workspace_id: ws,
        nomor_hp: `62801${run}${i}`,
        nama,
        sumber: "organik",
        stage_id: first!.id,
        pesan_terakhir_pada: now,
        pesan_terakhir_cuplikan: "riwayat",
        arah_pesan_terakhir: "masuk" as const,
      })),
    )
    .select("id");
  if (histError) throw histError;
  ids.push(...histRows.map((r) => r.id));
  const { error: msgError } = await admin.from("messages").insert(
    histRows.map((r, i) => ({
      workspace_id: ws,
      contact_id: r.id,
      wa_message_id: `wamid.e2e.${r.id}.riwayat.${i}`,
      arah: "masuk" as const,
      tipe: "text",
      isi: "pesan lama dari riwayat",
      dari_history: true,
      dikirim_pada: now,
    })),
  );
  if (msgError) throw msgError;
});

test.afterAll(async () => {
  if (ids.length) await deleteTestContacts(admin, ids);
});

test("header kolom menampilkan jumlah, Muat lebih memuat kartu berikutnya", async ({ page }) => {
  const { count } = await admin.from("contacts").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("stage_id", second.id);
  await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
  const column = page.getByRole("region", { name: second.nama, exact: true });
  await expect(column.getByTestId("stage-count")).toHaveText((count ?? 0).toLocaleString("id-ID"));
  await expect(page.getByTestId("pipeline-summary")).toContainText("kontak aktif");

  // Kartu termuat tidak lebih dari satu halaman; kontak paling lama belum tampil.
  const cards = column.locator("article");
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeLessThanOrEqual(50);
  const oldestCard = column.locator("article").filter({ hasText: oldest });
  await expect(oldestCard).toHaveCount(0);

  const more = column.getByRole("button", { name: /^Muat lebih/ });
  for (let i = 0; i < 20 && (await oldestCard.count()) === 0; i++) {
    const before = await cards.count();
    await more.click();
    await expect.poll(() => cards.count()).toBeGreaterThan(before);
  }
  await expect(oldestCard).toBeVisible();
  // Semua kartu sudah termuat: tombol hilang dan jumlah kartu = jumlah di header.
  await expect(more).toHaveCount(0);
  await expect(cards).toHaveCount(count ?? 0);
});

test("chat baru muncul di stage pertama tanpa reload, jumlah ikut naik", async ({ page }) => {
  const { data: first } = await admin.from("stages").select("id, nama").eq("workspace_id", ws).eq("tipe", "normal").order("urutan").limit(1).single();
  await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
  const column = page.getByRole("region", { name: first!.nama, exact: true });
  const countBadge = column.getByTestId("stage-count");
  await expect(countBadge).toBeVisible();
  // Langganan realtime butuh sesaat setelah halaman terbuka.
  await page.waitForTimeout(2_000);
  const before = Number((await countBadge.innerText()).replace(/\D/g, ""));

  const live = await createTestContact(admin, { workspaceId: ws, label: "pipe-live" });
  ids.push(live.id);
  await expect(column.locator("article").filter({ hasText: live.nama })).toBeVisible();
  await expect.poll(async () => Number((await countBadge.innerText()).replace(/\D/g, ""))).toBe(before + 1);
});

test("kontak dari riwayat chat tersembunyi di stage pertama sampai ditampilkan", async ({ page }) => {
  await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
  const toggle = page.getByTestId("riwayat-toggle");
  await expect(toggle).toHaveText(/^\+[\d.]+ dari riwayat chat$/);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  const historyCard = page.locator("article").filter({ hasText: historyNames[0]! });
  await expect(historyCard).toHaveCount(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveText(/^Sembunyikan [\d.]+ dari riwayat chat$/);
  await expect(historyCard).toBeVisible();
  await expect(page.locator("article").filter({ hasText: historyNames[1]! })).toBeVisible();

  await toggle.click();
  await expect(historyCard).toHaveCount(0);
});
