import { expect, test, type Page } from "@playwright/test";
import {
  E2E_NUMBER_LABEL,
  WORKSPACE_SLUG,
  adminClient,
  authFile,
  createTestContact,
  deleteTestContacts,
  insertIncoming,
  workspaceId,
  type Admin,
} from "./env";

// Smoke test layar HP (Pixel 7, lihat playwright.config.ts).
test.use({ storageState: authFile("owner") });

let admin: Admin;
let contact: { id: string; nama: string };

test.beforeAll(async () => {
  admin = adminClient();
  const ws = await workspaceId(admin);
  contact = await createTestContact(admin, { workspaceId: ws, label: "mobile" });
  // Beberapa pesan supaya daftar pesan punya isi untuk diukur.
  for (let i = 1; i <= 6; i++) {
    await insertIncoming(admin, { workspaceId: ws, contactId: contact.id, isi: `Pesan uji layar HP nomor ${i}` });
  }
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

test.describe("percakapan di layar 375×812", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("header ringkas: daftar pesan ≥ 65% tinggi layar, info & tindakan di panel", async ({ page }) => {
    await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${contact.id}`);
    const conversation = page.getByRole("region", { name: "Percakapan", exact: true });
    await expect(conversation.getByRole("heading", { name: contact.nama })).toBeVisible();
    const messageList = conversation.getByTestId("message-list");
    await expect(messageList.getByText("Pesan uji layar HP nomor 6")).toBeVisible();
    await expectNoHorizontalScroll(page);

    // Panel tertutup: kontrol stage/CS/deal dan kartu atribusi tidak memakan tempat.
    const toggle = conversation.getByTestId("conversation-info-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(conversation.getByRole("combobox", { name: "Stage" })).toBeHidden();
    await expect(conversation.getByText("Atribusi (first-touch)").filter({ visible: true })).toBeHidden();

    const box = await messageList.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(812 * 0.65);
    // Tidak ada elemen lain di atas daftar pesan (header di atasnya, catatan balasan di bawahnya).
    const covered = await messageList.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const points = [
        [r.left + r.width / 2, r.top + 4],
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + r.width / 2, r.bottom - 4],
      ];
      return points.some(([x, y]) => {
        const hit = document.elementFromPoint(x!, y!);
        return !hit || !el.contains(hit);
      });
    });
    expect(covered).toBe(false);

    // Ketuk ringkasan → stage, CS, tombol deal, dan atribusi tampil.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(conversation.getByRole("combobox", { name: "Stage" })).toBeVisible();
    await expect(conversation.getByRole("link", { name: "Detail & catatan" })).toBeVisible();
    await expect(conversation.getByRole("button", { name: "Tandai Closing" })).toBeVisible();
    await expect(conversation.getByText("Atribusi (first-touch)").filter({ visible: true })).toBeVisible();
    await expectNoHorizontalScroll(page);

    await toggle.click();
    await expect(conversation.getByRole("combobox", { name: "Stage" })).toBeHidden();
  });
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
