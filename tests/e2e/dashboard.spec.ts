import { expect, test } from "@playwright/test";
import { WORKSPACE_SLUG, authFile } from "./env";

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
