import { test, expect } from "@playwright/test";
import { menuLabels, openMenu, pageAs } from "./helpers";

// Admin: mengelola akun saja. Membuatkan akun anggota baru (dari skenario Sekretaris) lalu anggota itu login pertama kali.
let tempPassword = "";

test.describe.serial("Admin — akun pengguna", () => {
  test("Admin = peninjau hanya-baca: melihat menu, tetapi transaksi ditolak", async ({ browser }) => {
    const page = await pageAs(browser, "admin");
    expect((await menuLabels(page)).join(" | ")).toContain("Akun Pengguna");
    await expect(page.getByText(/Mode Tinjau Admin \(hanya-baca\)/)).toBeVisible();
    const res = await page.request.post("/api/cash-transactions", { data: { direction: "OUT", category: "OPERASIONAL", amount: 1000, description: "tidak boleh" } });
    expect([401, 403]).toContain(res.status());
    await page.context().close();
  });

  test("membuatkan akun untuk anggota baru", async ({ browser }) => {
    const page = await pageAs(browser, "admin");
    await openMenu(page, "Akun Pengguna");
    await page.getByRole("button", { name: /Buat Akun untuk \d+ Anggota/ }).click();
    // Daftar password sementara hanya ditampilkan sekali, di tabel berkolom "Password sementara"
    const list = page.locator("table").filter({ hasText: "Password sementara" });
    const r = list.locator("tr").filter({ hasText: "Eka Putri E2E" });
    await expect(r).toBeVisible();
    tempPassword = (await r.locator("td").nth(2).innerText()).trim();
    expect(tempPassword.length).toBeGreaterThanOrEqual(8);
    await page.context().close();
  });

  test("anggota baru login dengan password sementara", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/login");
    await page.locator('input[type="text"]').fill("19990101");
    await page.locator('input[type="password"]').fill(tempPassword);
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText(/ganti password|Password baru|Saya telah membaca/i).first()).toBeVisible({ timeout: 30_000 });
    await ctx.close();
  });
});

