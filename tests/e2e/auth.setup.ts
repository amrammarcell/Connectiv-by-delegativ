import { expect, test as setup } from "@playwright/test";
import { WORKSPACE_SLUG, account, authFile } from "./env";

// Login sekali per peran lewat form, sesi disimpan untuk test lain.
for (const role of ["owner", "cs"] as const) {
  setup(`login ${role}`, async ({ page }) => {
    setup.setTimeout(180_000);
    const { email, password } = account(role);
    // Dev server yang baru jalan masih mengompilasi halaman; form yang dikirim
    // sebelum hydration memuat ulang /login. Tunggu jaringan tenang dan ulangi.
    await expect(async () => {
      // Percobaan sebelumnya mungkin sudah login (halaman lambat dikompilasi);
      // tanpa sesi bersih, form login tidak muncul lagi.
      await page.context().clearCookies();
      await page.goto("/login");
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Masuk" }).click();
      // Akun QA hanya anggota workspace demo, jadi langsung ke inbox-nya.
      await expect(page).toHaveURL(new RegExp(`/w/${WORKSPACE_SLUG}/inbox`), { timeout: 20_000 });
    }).toPass({ timeout: 150_000 });
    await page.context().storageState({ path: authFile(role) });
  });
}
