import { expect, test } from "@playwright/test";
import {
  E2E_NUMBER_LABEL,
  WORKSPACE_SLUG,
  account,
  adminClient,
  authFile,
  createTestContact,
  deleteTestContacts,
  insertIncoming,
  testNumberIds,
  userIdByEmail,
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

test.describe("satu thread per nomor sales", () => {
  // Pelanggan yang sama chat ke dua nomor: dua thread, masing-masing milik CS nomornya.
  let csId: string;
  let twinDemo: { id: string; nama: string; nomorHp: string };
  let twinE2e: { id: string; nama: string; nomorHp: string };

  test.beforeAll(async () => {
    csId = await userIdByEmail(admin, account("cs").email);
    twinDemo = await createTestContact(admin, { workspaceId: ws, label: "kembar", waNumberId: demoNumber.id });
    twinE2e = await createTestContact(admin, {
      workspaceId: ws,
      label: "kembar",
      nama: twinDemo.nama,
      nomorHp: twinDemo.nomorHp,
      waNumberId: e2eNumber,
      assignedTo: csId,
    });
  });

  test.afterAll(async () => {
    const ids = [twinDemo?.id, twinE2e?.id].filter(Boolean) as string[];
    if (ids.length) await deleteTestContacts(admin, ids);
  });

  test("Owner: thread tanpa divider nomor, tautan \"Juga chat dengan\" membuka thread lain", async ({ page }) => {
    await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${twinDemo.id}`);
    const conversation = page.getByRole("region", { name: "Percakapan", exact: true });
    await expect(conversation.getByRole("heading", { name: twinDemo.nama })).toBeVisible();
    await expect(conversation.getByText(`via ${demoNumber.label}`)).toBeVisible();
    await expect(conversation.getByTestId("number-divider")).toHaveCount(0);

    const others = conversation.getByRole("navigation", { name: "Thread lain pelanggan ini" });
    await expect(others).toContainText("Juga chat dengan:");
    await others.getByRole("link", { name: new RegExp(E2E_NUMBER_LABEL) }).click();
    await expect(page).toHaveURL(new RegExp(`/inbox/${twinE2e.id}`));
    await expect(conversation.getByText(`via ${E2E_NUMBER_LABEL}`)).toBeVisible();
    await expect(
      conversation.getByRole("navigation", { name: "Thread lain pelanggan ini" }).getByRole("link", { name: new RegExp(demoNumber.label) }),
    ).toBeVisible();

    // Inbox: dua baris untuk pelanggan yang sama, masing-masing dengan badge nomornya.
    const list = page.getByRole("region", { name: "Daftar percakapan" });
    await list.getByPlaceholder("Cari nama atau nomor").fill(twinDemo.nama);
    await expect(page).toHaveURL(/[?&]q=/);
    await expect(list.getByRole("link", { name: new RegExp(twinDemo.nama) })).toHaveCount(2);
  });

  test("Pipeline Owner: satu kartu per pelanggan dengan chip setiap sales, tombol memindahkan thread utama", async ({ page }) => {
    await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
    await expect(page.getByRole("heading", { name: "Pipeline", level: 1 })).toBeVisible();
    const card = page.getByTestId("pipeline-card").filter({ hasText: twinDemo.nama });
    await expect(card).toHaveCount(1);
    const chips = card.getByTestId("thread-chip");
    await expect(chips).toHaveCount(2);
    await expect(chips.filter({ hasText: demoNumber.label })).toHaveCount(1);
    await expect(chips.filter({ hasText: E2E_NUMBER_LABEL })).toHaveCount(1);
    // Thread utama = pesan terbaru di stage yang sama (thread nomor E2E dibuat belakangan).
    await expect(card.getByTestId("primary-thread-note")).toHaveText(`Pindahkan thread ${E2E_NUMBER_LABEL}`);
    await expect(card.getByRole("button", { name: new RegExp(`^Seret thread ${E2E_NUMBER_LABEL}`) })).toBeVisible();
  });

  test.describe("CS", () => {
    test.use({ storageState: authFile("cs") });

    test("Pipeline CS: hanya kartu threadnya sendiri, tanpa chip sales lain", async ({ page }) => {
      await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
      const card = page.getByTestId("pipeline-card").filter({ hasText: twinE2e.nama });
      await expect(card).toHaveCount(1);
      await expect(card).toHaveAttribute("data-threads", "1");
      await expect(card.getByTestId("thread-chip")).toHaveCount(0);
    });

    test("CS hanya melihat threadnya dan tidak melihat thread CS lain", async ({ page }) => {
      await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${twinE2e.id}`);
      const conversation = page.getByRole("region", { name: "Percakapan", exact: true });
      await expect(conversation.getByRole("heading", { name: twinE2e.nama })).toBeVisible();
      await expect(conversation.getByRole("navigation", { name: "Thread lain pelanggan ini" })).toHaveCount(0);

      await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${twinDemo.id}`);
      await expect(page.getByText(/tidak ditemukan|404/i).first()).toBeVisible();
    });
  });
});

test("kartu pipeline menampilkan badge nomor", async ({ page }) => {
  await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
  const card = page.locator("article").filter({ hasText: onE2e.nama });
  await expect(card.getByTestId("number-badge")).toHaveText(E2E_NUMBER_LABEL);
});
