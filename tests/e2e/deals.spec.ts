import { expect, test } from "@playwright/test";
import { WORKSPACE_SLUG, adminClient, authFile, createTestContact, deleteTestContacts, workspaceId, type Admin } from "./env";

// Koreksi dan pembatalan deal di detail kontak, plus badge pelanggan lama dan
// dialog "Order ulang", pada kontak uji (berawalan E2E-TEST, dihapus setelah
// test; deal dan riwayat koreksinya ikut terhapus lewat cascade).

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

test.describe("Owner", () => {
  test.use({ storageState: authFile("owner") });

  test("mengoreksi nilai closing lalu membatalkan deal", async ({ page }) => {
    const contact = await createTestContact(admin, { workspaceId: ws, label: "koreksi" });
    created.push(contact.id);
    const { data: firstStage } = await admin
      .from("stages")
      .select("id")
      .eq("workspace_id", ws)
      .eq("tipe", "normal")
      .order("urutan")
      .limit(1)
      .single();

    await page.goto(`/w/${WORKSPACE_SLUG}/kontak/${contact.id}`);
    await expect(page.getByRole("heading", { name: contact.nama })).toBeVisible();

    // Closing pertama.
    await page.getByRole("button", { name: "Tandai Closing" }).click();
    const closing = page.getByRole("dialog", { name: "Tandai Closing" });
    await closing.getByLabel("Nilai transaksi (wajib)").fill("100000");
    await closing.getByRole("button", { name: "Simpan Closing" }).click();
    await expect(closing).toBeHidden();

    const history = page.getByRole("region", { name: "Riwayat deal" });
    await expect(history.getByText("Closing · Rp 100.000")).toBeVisible();
    await expect(history.getByText("Order baru")).toBeVisible();
    await expect(page.getByText("Pelanggan lama · 1x order · Rp 100.000")).toBeVisible();

    // Koreksi nilai: alasan koreksi wajib.
    await history.getByRole("button", { name: "Edit" }).click();
    const edit = page.getByRole("dialog", { name: "Koreksi Closing" });
    await edit.getByLabel("Nilai transaksi").fill("150000");
    const saveEdit = edit.getByRole("button", { name: "Simpan koreksi" });
    await expect(saveEdit).toBeDisabled();
    await edit.getByLabel("Alasan koreksi (wajib)").fill("Salah ketik nominal");
    await saveEdit.click();
    await expect(edit).toBeHidden();

    await expect(history.getByText("Closing · Rp 150.000")).toBeVisible();
    await expect(history.getByText("· dikoreksi")).toBeVisible();
    await history.getByText("Riwayat koreksi (1)").click();
    await expect(history.getByText("Nilai Rp 100.000 → Rp 150.000")).toBeVisible();
    await expect(history.getByText("Alasan: Salah ketik nominal")).toBeVisible();
    await expect(page.getByText("Pelanggan lama · 1x order · Rp 150.000")).toBeVisible();

    // Batalkan: kontak kembali ke stage sebelum Closing, badge hilang.
    await history.getByRole("button", { name: "Batalkan" }).click();
    const cancel = page.getByRole("dialog", { name: "Batalkan deal" });
    await cancel.getByLabel("Alasan pembatalan (wajib)").fill("Pembeli membatalkan pesanan");
    await cancel.getByRole("button", { name: "Batalkan deal" }).click();
    await expect(cancel).toBeHidden();

    await expect(history.getByText("Dibatalkan", { exact: true })).toBeVisible();
    await expect(history.getByText(/Pembeli membatalkan pesanan/)).toBeVisible();
    await expect(page.getByText(/Pelanggan lama/)).toBeHidden();
    await expect(page.getByRole("combobox", { name: "Stage" })).toHaveValue(firstStage!.id);
    await expect
      .poll(async () => (await admin.from("contacts").select("jumlah_closing, stage_id").eq("id", contact.id).single()).data)
      .toEqual({ jumlah_closing: 0, stage_id: firstStage!.id });
  });

  test("kontak yang sudah pernah closing mendapat dialog Order ulang", async ({ page }) => {
    const contact = await createTestContact(admin, { workspaceId: ws, label: "ulang" });
    created.push(contact.id);
    // Closing lama (kontak sudah dibuka ulang ke stage pertama oleh chat baru).
    const { error } = await admin
      .from("deals")
      .insert({ workspace_id: ws, contact_id: contact.id, status: "closing", nilai: 200_000, oleh_user: null });
    if (error) throw error;

    await page.goto(`/w/${WORKSPACE_SLUG}/kontak/${contact.id}`);
    await expect(page.getByText("Pelanggan lama · 1x order · Rp 200.000")).toBeVisible();
    await page.getByRole("button", { name: "Order ulang" }).click();
    const dialog = page.getByRole("dialog", { name: "Order ulang" });
    await dialog.getByLabel("Nilai transaksi (wajib)").fill("50000");
    await dialog.getByRole("button", { name: "Simpan order ulang" }).click();
    await expect(dialog).toBeHidden();

    const history = page.getByRole("region", { name: "Riwayat deal" });
    await expect(history.getByText("Order ulang")).toBeVisible();
    await expect(history.getByText("Order baru")).toBeVisible();
    await expect(page.getByText("Pelanggan lama · 2x order · Rp 250.000")).toBeVisible();
  });
});
