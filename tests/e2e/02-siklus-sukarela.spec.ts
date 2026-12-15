import { test, expect } from "@playwright/test";
import { openMenu, pageAs, sign } from "./helpers";

// Anggota menandatangani formulir perubahan simpanan sukarela → Bendahara menyetujui dengan tanda tangan.
test.describe.serial("Siklus formulir simpanan sukarela", () => {
  test("Anggota (Wahyu) mengajukan Rp 200.000/bulan dengan tanda tangan", async ({ browser }) => {
    const page = await pageAs(browser, "wahyu");
    await openMenu(page, "Ubah Simpanan Sukarela");
    const form = page.locator("form").filter({ hasText: "Formulir Pernyataan Simpanan Sukarela" });
    await form.locator('input[type="number"]').fill("200000");
    await form.locator('input[type="month"]').fill("2027-02");
    await form.locator('input[type="checkbox"]').check();
    await sign(page, form.locator("canvas"));
    await form.getByRole("button", { name: "Tandatangani & Kirim Formulir" }).click();
    await expect(page.getByText("DIAJUKAN").first()).toBeVisible();
    await page.context().close();
  });

  test("Bendahara menyetujui formulir dengan tanda tangan", async ({ browser }) => {
    const page = await pageAs(browser, "bendahara");
    await openMenu(page, "Ubah Simpanan Sukarela");
    const card = page.locator("div.rounded-lg, li, div").filter({ hasText: "Wahyu Saputra" }).filter({ has: page.getByRole("button", { name: "Setujui", exact: true }) }).last();
    await card.getByRole("button", { name: "Setujui", exact: true }).click();
    const dlg = page.getByRole("dialog");
    await sign(page, dlg.locator("canvas"));
    await dlg.getByRole("button", { name: "Tandatangani & Setujui" }).click();
    await expect(dlg).toHaveCount(0);
    await expect(page.getByText("DISETUJUI").first()).toBeVisible();
    await page.context().close();
  });
});
