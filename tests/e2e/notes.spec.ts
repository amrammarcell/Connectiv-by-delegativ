import { randomInt } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  WORKSPACE_SLUG,
  account,
  adminClient,
  authFile,
  createTestContact,
  deleteTestContacts,
  testNumberIds,
  userIdByEmail,
  workspaceId,
  type Admin,
} from "./env";

// Catatan internal di dalam percakapan: tambah tanpa meninggalkan chat,
// tetap ada setelah dimuat ulang, catatan orang lain masuk lewat realtime,
// jumlah catatan di ringkasan HP, dan CS tidak melihat catatan thread CS lain.

let admin: Admin;
let ws: string;
let ownerId: string;
let scratch: { id: string; nama: string };
// Pelanggan yang sama di dua nomor: thread CS (punya satu catatan) dan thread
// lain yang bukan milik CS (punya catatan rahasia).
let csThread: { id: string; nama: string; nomorHp: string };
let otherThread: { id: string; nama: string };
const run = randomInt(10_000_000, 99_999_999);
const csNote = `E2E-TEST catatan CS ${run}`;
const secretNote = `E2E-TEST catatan rahasia thread lain ${run}`;

async function addNoteAsAdmin(contactId: string, isi: string, olehUser: string) {
  const { error } = await admin.from("contact_notes").insert({ workspace_id: ws, contact_id: contactId, isi, oleh_user: olehUser });
  if (error) throw error;
}

function conversation(page: Page) {
  return page.getByRole("region", { name: "Percakapan", exact: true });
}

test.beforeAll(async () => {
  admin = adminClient();
  ws = await workspaceId(admin);
  ownerId = await userIdByEmail(admin, account("owner").email);
  const csId = await userIdByEmail(admin, account("cs").email);
  const [e2eNumber] = await testNumberIds(admin);
  if (!e2eNumber) throw new Error("Nomor uji tidak ada (global-setup).");

  scratch = await createTestContact(admin, { workspaceId: ws, label: "catatan" });
  csThread = await createTestContact(admin, { workspaceId: ws, label: "catatan-cs", waNumberId: e2eNumber, assignedTo: csId });
  otherThread = await createTestContact(admin, {
    workspaceId: ws,
    label: "catatan-cs",
    nama: csThread.nama,
    nomorHp: csThread.nomorHp,
    assignedTo: ownerId,
  });
  await addNoteAsAdmin(csThread.id, csNote, csId);
  await addNoteAsAdmin(otherThread.id, secretNote, ownerId);
});

test.afterAll(async () => {
  const ids = [scratch?.id, csThread?.id, otherThread?.id].filter(Boolean) as string[];
  if (ids.length) await deleteTestContacts(admin, ids);
});

test.describe("Owner", () => {
  test.use({ storageState: authFile("owner") });

  test("menambah catatan dari percakapan, tetap ada setelah muat ulang, catatan orang lain masuk realtime", async ({ page }) => {
    await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${scratch.id}`);
    const view = conversation(page);
    await expect(view.getByRole("heading", { name: scratch.nama })).toBeVisible();
    const notes = view.getByTestId("conversation-notes");
    await expect(notes).toContainText("Belum ada catatan untuk thread ini.");

    const isi = `E2E-TEST catatan baru ${run}`;
    await notes.getByLabel("Tambah catatan").fill(isi);
    await notes.getByRole("button", { name: "Simpan" }).click();
    await expect(notes.getByTestId("conversation-note").filter({ hasText: isi })).toBeVisible();
    await expect(notes.getByLabel("Tambah catatan")).toHaveValue("");
    // Tetap di percakapan.
    await expect(page).toHaveURL(new RegExp(`/inbox/${scratch.id}`));

    // Tunggu channel Realtime catatan tersambung (balasan join "ok") setelah
    // dimuat ulang, supaya catatan uji tidak dikirim sebelum klien berlangganan.
    const topic = `realtime:notes:${scratch.id}`;
    const joined = new Promise<void>((resolve) => {
      page.on("websocket", (socket) =>
        socket.on("framereceived", ({ payload }) => {
          const text = typeof payload === "string" ? payload : payload.toString();
          if (text.includes(topic) && text.includes("phx_reply") && text.includes('"ok"')) resolve();
        }),
      );
    });
    await page.reload();
    await expect(conversation(page).getByTestId("conversation-note").filter({ hasText: isi })).toBeVisible();

    // Catatan dari pengguna lain (di sini lewat admin) muncul tanpa muat ulang, paling atas.
    const fromOther = `E2E-TEST catatan realtime ${run}`;
    await expect(conversation(page).getByTestId("conversation-note")).toHaveCount(1);
    await joined;
    await addNoteAsAdmin(scratch.id, fromOther, ownerId);
    const list = conversation(page).getByTestId("conversation-note");
    await expect(list).toHaveCount(2, { timeout: 30_000 });
    await expect(list.first()).toContainText(fromOther);
  });

  test("thread lain pelanggan yang punya catatan ditandai di \"Juga chat dengan\"", async ({ page }) => {
    await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${csThread.id}`);
    const view = conversation(page);
    const others = view.getByRole("navigation", { name: "Thread lain pelanggan ini" });
    await expect(others).toBeVisible();
    const badge = others.getByTestId("other-thread-notes");
    await expect(badge).toHaveText("1");
    await expect(badge).toHaveAttribute("href", `/w/${WORKSPACE_SLUG}/kontak/${otherThread.id}`);
    // Catatan thread ini sendiri, bukan milik thread lain.
    await expect(view.getByTestId("conversation-notes")).toContainText(csNote);
    await expect(view.getByTestId("conversation-notes")).not.toContainText(secretNote);

    // Di thread yang tidak punya thread lain bercatatan tanda itu tidak ada.
    await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${otherThread.id}`);
    await expect(conversation(page).getByTestId("conversation-notes")).toContainText(secretNote);
    // Label nomor uji bisa belum masuk cache daftar nomor; cukup cek tujuan tautannya.
    await expect(
      conversation(page).getByRole("navigation", { name: "Thread lain pelanggan ini" }).locator(`a[href^="/w/${WORKSPACE_SLUG}/inbox/${csThread.id}"]`),
    ).toBeVisible();
    await expect(conversation(page).getByTestId("other-thread-notes")).toHaveText("1");
  });
});

test.describe("CS di layar HP", () => {
  test.use({ storageState: authFile("cs"), viewport: { width: 375, height: 812 } });

  test("jumlah catatan di ringkasan, catatan di panel, catatan thread CS lain tidak terlihat", async ({ page }) => {
    await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${csThread.id}`);
    const view = conversation(page);
    await expect(view.getByRole("heading", { name: csThread.nama })).toBeVisible();
    await expect(view.getByTestId("notes-count")).toHaveText("1 catatan");
    await expect(view.getByTestId("conversation-notes")).toBeHidden();

    await view.getByTestId("conversation-info-toggle").click();
    const notes = view.getByTestId("conversation-notes");
    await expect(notes).toBeVisible();
    await expect(notes).toContainText(csNote);
    await expect(notes).not.toContainText(secretNote);
    await expect(view.getByRole("navigation", { name: "Thread lain pelanggan ini" })).toHaveCount(0);
    await expect(view.getByTestId("other-thread-notes")).toHaveCount(0);
    // Tidak ada gulir horizontal di 375 px.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Thread pelanggan yang sama milik orang lain: 404, catatannya tidak terbaca.
    await page.goto(`/w/${WORKSPACE_SLUG}/inbox/${otherThread.id}`);
    await expect(page.getByText(/tidak ditemukan|404/i).first()).toBeVisible();
    await expect(page.getByText(secretNote)).toHaveCount(0);
  });
});
