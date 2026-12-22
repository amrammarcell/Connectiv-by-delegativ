import { expect, test, type Page } from "@playwright/test";
import {
  WORKSPACE_SLUG,
  account,
  adminClient,
  authFile,
  createTestContact,
  deleteTestContacts,
  insertIncoming,
  userIdByEmail,
  workspaceId,
  type Admin,
} from "./env";

// Inbox, percakapan, pindah stage, dan dialog Closing/Lost pada kontak uji
// (berawalan E2E-TEST, dihapus setelah test).

let admin: Admin;
let ws: string;
const created: string[] = [];

test.beforeAll(async () => {
  admin = adminClient();
  ws = await workspaceId(admin);
});

test.afterAll(async () => {
  if (created.length) await deleteTestContacts(admin, created);
});

async function newContact(label: string, assignedTo: string | null = null) {
  const contact = await createTestContact(admin, { workspaceId: ws, label, assignedTo });
  created.push(contact.id);
  return contact;
}

async function openConversation(page: Page, nama: string) {
  await page.goto(`/w/${WORKSPACE_SLUG}/inbox`);
  const list = page.getByRole("region", { name: "Daftar percakapan" });
  await list.getByPlaceholder("Cari nama atau nomor").fill(nama);
  // Pencarian di-debounce lalu memperbarui URL; tunggu supaya tidak menimpa klik.
  await expect(page).toHaveURL(/[?&]q=/);
  await list.getByRole("link", { name: new RegExp(nama) }).click();
  const conversation = page.getByRole("region", { name: "Percakapan", exact: true });
  await expect(conversation.getByRole("heading", { name: nama })).toBeVisible();
  return conversation;
}

test.describe("CS", () => {
  test.use({ storageState: authFile("cs") });

  test("membuka inbox dan percakapan, pesan masuk baru muncul tanpa reload", async ({ page }) => {
    const csId = await userIdByEmail(admin, account("cs").email);
    const contact = await newContact("cs", csId);

    // Tunggu channel Realtime percakapan ini tersambung (balasan join "ok"),
    // supaya pesan uji tidak dikirim sebelum klien berlangganan.
    const topic = `realtime:conversation:${contact.id}`;
    const joined = new Promise<void>((resolve) => {
      page.on("websocket", (socket) =>
        socket.on("framereceived", ({ payload }) => {
          const text = typeof payload === "string" ? payload : payload.toString();
          if (text.includes(topic) && text.includes("phx_reply") && text.includes('"ok"')) resolve();
        }),
      );
    });

    const conversation = await openConversation(page, contact.nama);
    await expect(conversation.getByText(`Halo dari ${contact.nama}`).last()).toBeVisible();
    await joined;

    // Chat masuk (seperti dari webhook) tampil lewat Realtime.
    const isi = `Pesan realtime ${Date.now()}`;
    await insertIncoming(admin, { workspaceId: ws, contactId: contact.id, isi });
    await expect(conversation.getByText(isi)).toBeVisible({ timeout: 30_000 });
  });

  test("tidak bisa membuka dashboard", async ({ page }) => {
    await page.goto(`/w/${WORKSPACE_SLUG}/dashboard`);
    await expect(page.getByText("Dashboard hanya untuk Owner dan Supervisor.")).toBeVisible();
  });
});

test.describe("Owner", () => {
  test.use({ storageState: authFile("owner") });

  test("pindah stage tersimpan", async ({ page }) => {
    const contact = await newContact("stage");
    const conversation = await openConversation(page, contact.nama);
    // Laptop: stage berupa langkah bersegmen di header percakapan (HP: dropdown, lihat mobile.spec).
    const steps = conversation.getByRole("group", { name: "Pindah stage" });

    const options = await steps.getByRole("button").allTextContents();
    expect(options.length).toBeGreaterThan(1);
    await expect(steps.getByRole("button", { name: options[0], exact: true })).toHaveAttribute("aria-pressed", "true");
    await steps.getByRole("button", { name: options[1], exact: true }).click();

    await expect
      .poll(async () => {
        const { data } = await admin.from("contacts").select("stages(nama)").eq("id", contact.id).single();
        return data?.stages?.nama;
      })
      .toBe(options[1]);
    await page.reload();
    await expect(steps.getByRole("button", { name: options[1], exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(steps.locator('[aria-pressed="true"]')).toHaveCount(1);
  });

  test("dialog Closing mewajibkan nilai lalu mencatat deal", async ({ page }) => {
    const contact = await newContact("closing");
    const conversation = await openConversation(page, contact.nama);

    await conversation.getByRole("button", { name: "Tandai Closing" }).click();
    const dialog = page.getByRole("dialog", { name: "Tandai Closing" });
    const save = dialog.getByRole("button", { name: "Simpan Closing" });
    await expect(save).toBeDisabled();
    await dialog.getByLabel("Nilai transaksi (wajib)").fill("1500000");
    await save.click();

    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => (await admin.from("deals").select("status, nilai").eq("contact_id", contact.id).maybeSingle()).data)
      .toMatchObject({ status: "closing", nilai: 1_500_000 });
    // Kontak Closing tidak bisa dipindah lagi; pilihan stage dan tombol Closing/Lost hilang.
    await expect(conversation.getByRole("group", { name: "Pindah stage" })).toBeHidden();
    await expect(conversation.getByRole("combobox", { name: "Stage" })).toBeHidden();
    await expect(conversation.getByRole("button", { name: "Tandai Closing" })).toBeHidden();
  });

  test("dialog Lost mewajibkan alasan (dan catatan untuk Lainnya)", async ({ page }) => {
    const contact = await newContact("lost");
    const conversation = await openConversation(page, contact.nama);

    await conversation.getByRole("button", { name: "Tandai Lost" }).click();
    const dialog = page.getByRole("dialog", { name: "Tandai Lost" });
    const save = dialog.getByRole("button", { name: "Simpan sebagai Lost" });
    await expect(save).toBeDisabled();
    await dialog.getByRole("radio", { name: "Lainnya" }).check();
    await expect(save).toBeDisabled();
    await dialog.getByRole("radio", { name: "Harga tidak cocok" }).check();
    await save.click();

    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => (await admin.from("deals").select("status, alasan_lost").eq("contact_id", contact.id).maybeSingle()).data)
      .toMatchObject({ status: "lost", alasan_lost: "harga" });
    await expect(conversation.getByRole("group", { name: "Pindah stage" })).toBeHidden();
    await expect(conversation.getByRole("combobox", { name: "Stage" })).toBeHidden();
  });
});
