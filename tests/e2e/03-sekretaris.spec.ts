import { test, expect } from "@playwright/test";
import { openMenu, pageAs, row } from "./helpers";

// Sekretaris: mendaftarkan anggota baru lalu mencatat saldo awal simpanan pindahan.
test.describe.serial("Sekretaris — keanggotaan", () => {
  test("mendaftarkan anggota baru", async ({ browser }) => {
    const page = await pageAs(browser, "sekretaris");
    await openMenu(page, "Anggota & Simpanan");
    const form = page.locator("form").filter({ has: page.getByPlaceholder("Nama Lengkap") });
    await form.getByPlaceholder("Nomor Anggota (mis. ANG-008)").fill("ANG-020");
    await form.getByPlaceholder("NIP / NIK Pegawai").fill("19990101");
    await form.getByPlaceholder("Nama Lengkap").fill("Eka Putri E2E");
    await form.getByPlaceholder("Unit Kerja / Bagian").fill("Pelayanan");
    await form.getByRole("button", { name: "Simpan Anggota Baru" }).click();
    await expect(row(page, "Eka Putri E2E").first()).toBeVisible();
    await page.context().close();
  });

  test("menambah saldo awal simpanan pindahan", async ({ browser }) => {
    const page = await pageAs(browser, "sekretaris");
    await openMenu(page, "Anggota & Simpanan");
    await row(page, "Eka Putri E2E").first().getByRole("button", { name: "Saldo awal" }).click();
    await page.getByLabel("Tambah Simpanan Wajib").fill("300000");
    await page.getByPlaceholder("mis. Buku simpanan manual per 31-12-2025").fill("Saldo pindahan koperasi kantor asal (uji E2E)");
    await page.getByRole("button", { name: "Simpan Saldo Awal" }).click();
    await expect(page.getByRole("button", { name: "Simpan Saldo Awal" })).toHaveCount(0);
    await expect(row(page, "Eka Putri E2E").first()).toContainText("300.000");
    await page.context().close();
  });
});
