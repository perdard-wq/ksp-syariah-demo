import { test, expect } from "@playwright/test";
import { openMenu, pageAs } from "./helpers";

// Bendahara: mencatat kas operasional, memposting payroll Desember, memeriksa laporan neraca.
test.describe.serial("Bendahara — kas, payroll, laporan", () => {
  test("mencatat kas keluar operasional", async ({ browser }) => {
    const page = await pageAs(browser, "bendahara");
    await openMenu(page, "Payroll & Buku Kas");
    await page.getByRole("button", { name: "Buku Kas Umum (Non-Anggota)" }).click();
    const form = page.locator("form").filter({ hasText: "Catat Kas Operasional" });
    await form.locator("select").nth(0).selectOption("OUT");
    await form.locator("select").nth(1).selectOption("OPERASIONAL");
    await form.locator('input[type="number"]').first().fill("175000");
    await form.getByPlaceholder("Keterangan transaksi").fill("Fotokopi berkas RAT (uji E2E)");
    await form.getByRole("button", { name: /Simpan Kas/ }).click();
    await expect(page.getByText("Fotokopi berkas RAT (uji E2E)").first()).toBeVisible();
    await page.context().close();
  });

  test("memposting payroll Desember 2026", async ({ browser }) => {
    const page = await pageAs(browser, "bendahara");
    await openMenu(page, "Payroll & Buku Kas");
    await page.locator('input[type="month"]').first().fill("2026-12");
    await page.getByRole("button", { name: "Hitung Ulang Rekap" }).click();
    await page.getByRole("button", { name: "Posting Pelunasan Payroll" }).click();
    await expect(page.getByRole("button", { name: "Posting Pelunasan Payroll" })).toHaveCount(0);
    await expect(page.getByText(/POSTED|diposting/i).first()).toBeVisible();
    await page.context().close();
  });

  test("laporan neraca tidak menampilkan peringatan tidak seimbang", async ({ browser }) => {
    const page = await pageAs(browser, "bendahara");
    await openMenu(page, "Laporan");
    await expect(page.getByText("Neraca — Aset").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Neraca tidak seimbang")).toHaveCount(0);
    await page.context().close();
  });
});
