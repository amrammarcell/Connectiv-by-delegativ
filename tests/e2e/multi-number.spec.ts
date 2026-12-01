import { expect, test } from "@playwright/test";
import {
  E2E_NUMBER_LABEL,
  WORKSPACE_SLUG,
  adminClient,
  authFile,
  createTestContact,
  deleteTestContacts,
  insertIncoming,
  testNumberIds,
  workspaceId,
  type Admin,
} from "./env";

// Tampilan multi-nomor: tab nomor, badge nomor di baris Inbox dan kartu
// Pipeline, divider pergantian nomor di percakapan. Nomor kedua dibuat
// global-setup; kontak uji berawalan E2E-TEST dihapus setelah test.
test.use({ storageState: authFile("owner") });

let admin: Admin;
let ws: string;
let e2eNumber: string;
let demoNumber: { id: string; label: string };
let onE2e: { id: string; nama: string };
let onDemo: { id: string; nama: string };

test.beforeAll(async () => {
  admin = adminClient();
  ws = await workspaceId(admin);
  [e2eNumber] = await testNumberIds(admin);
  if (!e2eNumber) throw new Error("Nomor uji tidak ada (global-setup).");
  const { data, error } = await admin
    .from("wa_numbers")
    .select("id, label")
    .eq("workspace_id", ws)
    .not("label", "like", "E2E-TEST %")
    .order("tersambung_pada")
    .limit(1)
    .single();
  if (error) throw new Error(`Workspace demo butuh minimal satu nomor WA: ${error.message}`);
  demoNumber = data;

  onDemo = await createTestContact(admin, { workspaceId: ws, label: "multi-demo", waNumberId: demoNumber.id });
  onE2e = await createTestContact(admin, { workspaceId: ws, label: "multi-e2e", waNumberId: demoNumber.id });
  // Pelanggan yang sama lalu chat ke nomor kedua.
  await insertIncoming(admin, { workspaceId: ws, contactId: onE2e.id, isi: "Halo lagi, nomor kedua", waNumberId: e2eNumber });
});

test.afterAll(async () => {
  const ids = [onDemo?.id, onE2e?.id].filter(Boolean) as string[];
  if (ids.length) await deleteTestContacts(admin, ids);
});

test("tab nomor memfilter daftar, badge nomor tampil, pilihan diingat", async ({ page }) => {
  await page.goto(`/w/${WORKSPACE_SLUG}/inbox`);
  const list = page.getByRole("region", { name: "Daftar percakapan" });
  const tabs = list.getByRole("group", { name: "Nomor WhatsApp" });
  await expect(tabs.getByRole("button", { name: /Semua nomor/ })).toHaveAttribute("aria-pressed", "true");
  await expect(tabs.getByRole("button", { name: new RegExp(demoNumber.label) })).toBeVisible();
  const e2eTab = tabs.getByRole("button", { name: new RegExp(E2E_NUMBER_LABEL) });
  await expect(e2eTab).toBeVisible();

  await list.getByPlaceholder("Cari nama atau nomor").fill("E2E-TEST multi");
  await expect(page).toHaveURL(/[?&]q=/);
  const rowE2e = list.getByRole("link", { name: new RegExp(onE2e.nama) });
  const rowDemo = list.getByRole("link", { name: new RegExp(onDemo.nama) });
  await expect(rowE2e).toBeVisible();
  await expect(rowDemo).toBeVisible();
  await expect(rowE2e.getByTestId("number-badge")).toHaveText(E2E_NUMBER_LABEL);
  await expect(rowDemo.getByTestId("number-badge")).toHaveText(demoNumber.label);

  await e2eTab.click();
  await expect(page).toHaveURL(new RegExp(`[?&]nomor=${e2eNumber}`));
  await expect(e2eTab).toHaveAttribute("aria-pressed", "true");
  await expect(rowE2e).toBeVisible();
  await expect(rowDemo).toBeHidden();

  await tabs.getByRole("button", { name: new RegExp(demoNumber.label) }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]nomor=${demoNumber.id}`));
  await expect(rowDemo).toBeVisible();
  await expect(rowE2e).toBeHidden();

  // Menu Filter ikut sinkron dengan tab.
  await list.getByRole("button", { name: "Filter" }).click();
  await expect(list.locator("#inbox-filter-panel select").first()).toHaveValue(demoNumber.id);

  // Inbox dibuka lagi tanpa ?nomor → tab terakhir dipakai lagi.
  await page.goto(`/w/${WORKSPACE_SLUG}/inbox`);
  await expect(page).toHaveURL(new RegExp(`[?&]nomor=${demoNumber.id}`));
  await page.getByRole("group", { name: "Nomor WhatsApp" }).getByRole("button", { name: /Semua nomor/ }).click();
  await expect(page).not.toHaveURL(/[?&]nomor=/);
});

test("percakapan menandai pergantian nomor dan header memakai warna nomor", async ({ page }) => {
  await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${onE2e.id}`);
  const conversation = page.getByRole("region", { name: "Percakapan", exact: true });
  await expect(conversation.getByRole("heading", { name: onE2e.nama })).toBeVisible();
  await expect(conversation.getByText(`via ${E2E_NUMBER_LABEL}`)).toBeVisible();
  const dividers = conversation.getByTestId("number-divider");
  await expect(dividers).toHaveCount(2);
  await expect(dividers.nth(0)).toHaveText(`Masuk ke ${demoNumber.label}`);
  await expect(dividers.nth(1)).toHaveText(`Masuk ke ${E2E_NUMBER_LABEL}`);

  // Kontak yang hanya memakai satu nomor: tanpa divider.
  await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${onDemo.id}`);
  await expect(conversation.getByRole("heading", { name: onDemo.nama })).toBeVisible();
  await expect(conversation.getByTestId("number-divider")).toHaveCount(0);
});

test("kartu pipeline menampilkan badge nomor", async ({ page }) => {
  await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
  const card = page.locator("article").filter({ hasText: onE2e.nama });
  await expect(card.getByTestId("number-badge")).toHaveText(E2E_NUMBER_LABEL);
});
