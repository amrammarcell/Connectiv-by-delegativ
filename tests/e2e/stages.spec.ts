import { randomInt } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  E2E_PREFIX,
  WORKSPACE_SLUG,
  adminClient,
  authFile,
  createTestContact,
  deleteTestContacts,
  deleteTestStages,
  restoreStageOrder,
  workspaceId,
  type Admin,
} from "./env";

// Pengaturan → Stage: tambah stage, naikkan urutannya, lalu hapus dengan
// memindahkan kontaknya. Stage dan kontak uji berawalan E2E-TEST; stage asli
// workspace demo (nama dan urutan) dikembalikan persis di afterAll.
test.use({ storageState: authFile("owner") });

type Snapshot = { id: string; nama: string; urutan: number; tipe: "normal" | "closing" | "lost" };

let admin: Admin;
let ws: string;
let original: Snapshot[] = [];
const contactIds: string[] = [];
const stageName = `${E2E_PREFIX} Test Drive ${randomInt(100_000, 999_999)}`;

async function currentStages() {
  const { data, error } = await admin.from("stages").select("id, nama, urutan, tipe").eq("workspace_id", ws).order("urutan");
  if (error) throw error;
  return data as Snapshot[];
}

test.beforeAll(async () => {
  admin = adminClient();
  ws = await workspaceId(admin);
  original = await currentStages();
  if (original.filter((s) => s.tipe === "normal").length >= 10) throw new Error("Workspace demo sudah punya 10 stage normal.");
});

test.afterAll(async () => {
  if (contactIds.length) await deleteTestContacts(admin, contactIds);
  await deleteTestStages(admin);
  await restoreStageOrder(admin, original);
  const after = await currentStages();
  expect(after.map((s) => [s.id, s.nama, s.urutan])).toEqual(original.map((s) => [s.id, s.nama, s.urutan]));
});

test("tambah → naikkan → hapus stage dengan memindahkan kontak", async ({ page }) => {
  const normals = original.filter((s) => s.tipe === "normal");
  const lastNormal = normals[normals.length - 1]!;
  const target = normals[0]!;

  await page.goto(`/w/${WORKSPACE_SLUG}/pengaturan`);
  const section = page.getByRole("region", { name: "Stage pipeline" });
  await expect(section.getByTestId("stage-closing")).toContainText("Tujuan tombol Tandai Closing");
  await expect(section.getByTestId("stage-normal").first()).toContainText("Stage masuk");

  // Tambah: masuk setelah stage normal terakhir, sebelum Closing.
  await section.getByLabel("Nama stage baru", { exact: true }).fill(stageName);
  await section.getByRole("button", { name: "Tambah stage" }).click();
  await expect(section.getByRole("status")).toHaveText(`Stage "${stageName}" ditambahkan sebelum ${original.find((s) => s.tipe === "closing")!.nama}.`);
  const rows = section.getByTestId("stage-normal");
  await expect(rows).toHaveCount(normals.length + 1);
  await expect(rows.last().getByRole("textbox")).toHaveValue(stageName);
  let stages = await currentStages();
  const added = stages.find((s) => s.nama === stageName)!;
  expect(stages.map((s) => s.tipe).slice(-2)).toEqual(["closing", "lost"]);
  expect(added.urutan).toBe(lastNormal.urutan + 1);

  // Nama yang sama ditolak.
  await section.getByLabel("Nama stage baru", { exact: true }).fill(stageName.toLowerCase());
  await section.getByRole("button", { name: "Tambah stage" }).click();
  await expect(section.getByRole("status")).toContainText("sudah dipakai");
  await section.getByLabel("Nama stage baru", { exact: true }).fill("");

  // Pipeline langsung menampilkan kolom baru (cache stage diinvalidasi).
  await page.goto(`/w/${WORKSPACE_SLUG}/pipeline`);
  await expect(page.getByRole("region", { name: stageName, exact: true })).toBeVisible();

  // Kontak uji di stage baru.
  const contact = await createTestContact(admin, { workspaceId: ws, label: "stage-move" });
  contactIds.push(contact.id);
  const { error: moveError } = await admin.from("contacts").update({ stage_id: added.id }).eq("id", contact.id);
  if (moveError) throw moveError;

  // Naikkan satu langkah: bertukar dengan stage normal terakhir yang asli.
  await page.goto(`/w/${WORKSPACE_SLUG}/pengaturan`);
  await section.getByRole("button", { name: `Naikkan ${stageName}` }).click();
  await expect(section.getByRole("status")).toHaveText("Urutan stage tersimpan.");
  await expect(rows.nth(normals.length - 1).getByRole("textbox")).toHaveValue(stageName);
  stages = await currentStages();
  expect(stages.find((s) => s.id === added.id)!.urutan).toBeLessThan(stages.find((s) => s.id === lastNormal.id)!.urutan);

  // Hapus: dialog menampilkan jumlah kontak dan wajib memilih tujuan.
  await section.getByRole("button", { name: `Hapus ${stageName}` }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("1 kontak");
  const confirm = dialog.getByRole("button", { name: "Hapus stage" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Pindahkan kontak ke").selectOption({ label: target.nama });
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(section.getByRole("status")).toHaveText(`Stage "${stageName}" dihapus. 1 kontak dipindah ke ${target.nama}.`);
  await expect(rows).toHaveCount(normals.length);

  stages = await currentStages();
  expect(stages.some((s) => s.id === added.id)).toBe(false);
  const { data: moved } = await admin.from("contacts").select("stage_id").eq("id", contact.id).single();
  expect(moved?.stage_id).toBe(target.id);
  const { data: history } = await admin.from("stage_history").select("ke_stage, oleh_user").eq("contact_id", contact.id).eq("ke_stage", target.id);
  // Baris pembuatan kontak (oleh sistem) juga ke stage ini; perpindahan oleh Owner tercatat dengan oleh_user.
  expect(history?.some((h) => h.oleh_user !== null)).toBe(true);

  // Stage pertama: dialog memperingatkan stage masuk berikutnya (dibatalkan).
  await section.getByRole("button", { name: `Hapus ${normals[0]!.nama}` }).click();
  await expect(dialog).toContainText(`chat baru akan masuk ke ${normals[1]!.nama}`);
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(dialog).toBeHidden();
});
