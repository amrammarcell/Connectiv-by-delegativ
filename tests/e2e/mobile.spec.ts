import { expect, test, type Page } from "@playwright/test";
import { E2E_NUMBER_LABEL, WORKSPACE_SLUG, adminClient, authFile, createTestContact, deleteTestContacts, workspaceId, type Admin } from "./env";

// Smoke test layar HP (Pixel 7, lihat playwright.config.ts).
test.use({ storageState: authFile("owner") });

let admin: Admin;
let contact: { id: string; nama: string };

test.beforeAll(async () => {
  admin = adminClient();
  contact = await createTestContact(admin, { workspaceId: await workspaceId(admin), label: "mobile" });
});

test.afterAll(async () => {
  if (contact) await deleteTestContacts(admin, [contact.id]);
});

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test("inbox: daftar lalu percakapan satu kolom, bisa kembali", async ({ page }) => {
  await page.goto(`/w/${WORKSPACE_SLUG}/inbox`);
  const list = page.getByRole("region", { name: "Daftar percakapan" });
  await expect(list).toBeVisible();
  await expectNoHorizontalScroll(page);

  await list.getByPlaceholder("Cari nama atau nomor").fill(contact.nama);
  await expect(page).toHaveURL(/[?&]q=/);
  await list.getByRole("link", { name: new RegExp(contact.nama) }).click();
  const conversation = page.getByRole("region", { name: "Percakapan", exact: true });
  await expect(conversation.getByRole("heading", { name: contact.nama })).toBeVisible();
  // Di HP daftar disembunyikan saat percakapan terbuka.
  await expect(list).toBeHidden();
  await expectNoHorizontalScroll(page);

  await conversation.getByRole("link", { name: "Kembali ke daftar" }).click();
  await expect(page.getByRole("region", { name: "Daftar percakapan" })).toBeVisible();
});

test("tab nomor WA bisa digeser tanpa menggeser halaman", async ({ page }) => {
  await page.goto(`/w/${WORKSPACE_SLUG}/inbox`);
  const tabs = page.getByRole("group", { name: "Nomor WhatsApp" });
  await expect(tabs).toBeVisible();
  await expectNoHorizontalScroll(page);
  const scrollable = await tabs.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(scrollable).toBe(true);
  await tabs.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect.poll(() => tabs.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(tabs.getByRole("button", { name: new RegExp(E2E_NUMBER_LABEL) })).toBeInViewport();
});

test("dashboard dan pipeline terbuka tanpa gulir horizontal halaman", async ({ page }) => {
  await page.goto(`/w/${WORKSPACE_SLUG}/dashboard`);
  await expect(page.getByRole("heading", { name: "Funnel pipeline", level: 2 })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
  await expect(page.getByRole("heading", { name: "Pipeline", level: 1 })).toBeVisible();
});
