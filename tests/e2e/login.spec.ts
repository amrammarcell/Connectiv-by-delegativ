import { expect, test } from "@playwright/test";
import { account } from "./env";

// Tanpa sesi tersimpan.
test.use({ storageState: { cookies: [], origins: [] } });

test("halaman workspace tanpa sesi diarahkan ke login", async ({ page }) => {
  await page.goto("/w/demo/inbox");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("button", { name: "Masuk" })).toBeVisible();
});

test("password salah menampilkan pesan error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account("cs").email);
  await page.getByLabel("Password").fill("bukan-password-yang-benar");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByText("Email atau password salah.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});
