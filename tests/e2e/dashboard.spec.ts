import { expect, test } from "@playwright/test";
import {
  WORKSPACE_SLUG,
  adminClient,
  authFile,
  createTestContact,
  deleteTestContacts,
  testNumberIds,
  workspaceId,
  type Admin,
} from "./env";

test.use({ storageState: authFile("owner") });

test("dashboard Owner memuat semua bagian dan bisa ganti rentang", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`/w/${WORKSPACE_SLUG}/dashboard`);
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  for (const name of ["Funnel pipeline", "Alasan Lost", "Kecepatan respon"]) {
    await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  }

  const ranges = page.getByRole("navigation", { name: "Rentang tanggal" }).getByRole("link");
  const target = ranges.nth(1);
  await target.click();
  await expect(target).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/rentang=/);
  await expect(page.getByRole("heading", { name: "Funnel pipeline", level: 2 })).toBeVisible();

  expect(errors).toEqual([]);
});

// Rentang tanggal kustom: kontak uji di nomor E2E dibuat hari ini, jadi
// dengan filter nomor itu "Chat masuk" = 1 untuk hari ini dan 0 untuk kemarin.
test.describe("rentang tanggal kustom", () => {
  let admin: Admin;
  let contact: { id: string } | undefined;
  let e2eNumber: string;

  test.beforeAll(async () => {
    admin = adminClient();
    const ws = await workspaceId(admin);
    [e2eNumber] = await testNumberIds(admin);
    if (!e2eNumber) throw new Error("Nomor uji tidak ada (global-setup).");
    contact = await createTestContact(admin, { workspaceId: ws, label: "dashboard-rentang", waNumberId: e2eNumber });
  });

  test.afterAll(async () => {
    if (contact) await deleteTestContacts(admin, [contact.id]);
  });

  const jakarta = (offsetDays: number) =>
    new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

  test("pilih rentang kustom, URL berubah, angka dimuat ulang, Back kembali", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const today = jakarta(0);
    const yesterday = jakarta(-1);
    const chat = page.getByText("Chat masuk", { exact: true }).locator("xpath=following-sibling::span[1]");

    await page.goto(`/w/${WORKSPACE_SLUG}/dashboard?rentang=7&nomor=${e2eNumber}`);
    const ranges = page.getByRole("navigation", { name: "Rentang tanggal" });
    await expect(ranges.getByRole("link", { name: "7 hari" })).toHaveAttribute("aria-current", "page");

    await ranges.getByRole("button", { name: "Kustom" }).click();
    const dialog = page.getByRole("dialog", { name: "Pilih rentang tanggal" });
    // Akhir sebelum mulai: pesan ramah, URL tidak berubah.
    await dialog.getByLabel("Dari tanggal").fill(today);
    await dialog.getByLabel("Sampai tanggal").fill(yesterday);
    await dialog.getByRole("button", { name: "Terapkan" }).click();
    await expect(dialog.getByRole("alert")).toContainText("tidak boleh sebelum");
    await expect(page).toHaveURL(/rentang=7/);

    await dialog.getByLabel("Sampai tanggal").fill(today);
    await dialog.getByRole("button", { name: "Terapkan" }).click();
    await expect(page).toHaveURL(new RegExp(`dari=${today}&sampai=${today}`));
    await expect(page).toHaveURL(new RegExp(`nomor=${e2eNumber}`));
    await expect(ranges.getByRole("button", { name: "Kustom" })).toHaveAttribute("aria-current", "page");
    await expect(chat).toHaveText("1");

    await ranges.getByRole("button", { name: "Kustom" }).click();
    await dialog.getByLabel("Dari tanggal").fill(yesterday);
    await dialog.getByLabel("Sampai tanggal").fill(yesterday);
    await dialog.getByRole("button", { name: "Terapkan" }).click();
    await expect(page).toHaveURL(new RegExp(`dari=${yesterday}&sampai=${yesterday}`));
    await expect(chat).toHaveText("0");

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`dari=${today}&sampai=${today}`));
    await expect(chat).toHaveText("1");

    expect(errors).toEqual([]);
  });

  test("URL tidak valid kembali ke 30 hari dengan pesan", async ({ page }) => {
    await page.goto(`/w/${WORKSPACE_SLUG}/dashboard?dari=2026-02-30&sampai=bukan-tanggal`);
    await expect(page.getByRole("status").filter({ hasText: "tidak valid" })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Rentang tanggal" }).getByRole("link", { name: "30 hari" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Funnel pipeline", level: 2 })).toBeVisible();
  });
});
