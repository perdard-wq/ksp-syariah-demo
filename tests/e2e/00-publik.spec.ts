import { test, expect } from "@playwright/test";

// Pengunjung tanpa login: halaman login, pesan salah password, API tertutup, verifikasi kartu palsu.
test.describe("Pengunjung (tanpa login)", () => {
  test("halaman utama mengarahkan ke login", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator('input[type="password"]')).toBeVisible();
  });

  test("password salah memberi pesan yang jelas, bukan error teknis", async ({ page }) => {
    await page.goto("/login");
    await page.locator('input[type="text"]').fill("pengguna-tidak-ada");
    await page.locator('input[type="password"]').fill("salah-sekali");
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText("Username atau password salah")).toBeVisible();
    await expect(page.locator("aside")).toHaveCount(0);
  });

  test("API data menolak akses tanpa login", async ({ request }) => {
    for (const path of ["/api/members", "/api/loans", "/api/office-loans"]) {
      const res = await request.get(path);
      expect([401, 403], path).toContain(res.status());
    }
  });

  test("QR kartu palsu dinyatakan tidak dikenali", async ({ page }) => {
    await page.goto("/verifikasi/ANG-999.palsu");
    await expect(page.getByText("Kartu tidak dikenali")).toBeVisible();
  });
});
