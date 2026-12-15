import { test, expect } from "@playwright/test";
import { openMenu, pageAs, row } from "./helpers";

// Ketua menyetujui pinjaman yang sudah terverifikasi & memantau; pengajuan Budi diverifikasi lalu ditolak Wakil Ketua dengan alasan.
test.describe.serial("Ketua & Wakil Ketua", () => {
  test("Ketua menyetujui pinjaman Ahmad yang sudah terverifikasi", async ({ browser }) => {
    const page = await pageAs(browser, "ketua");
    await openMenu(page, "Workflow Pinjaman");
    const r = row(page, "Ahmad Fauzi").filter({ has: page.getByRole("button", { name: "Setujui" }) });
    await r.getByRole("button", { name: "Setujui" }).click();
    await expect(r).toHaveCount(0);
    await page.context().close();
  });

  test("Ketua membuka Ringkasan Pengawasan dan Kinerja Koperasi", async ({ browser }) => {
    const page = await pageAs(browser, "ketua");
    await openMenu(page, "Ringkasan Pengawasan");
    await expect(page.getByText(/temuan/i).first()).toBeVisible({ timeout: 30_000 });
    await openMenu(page, "Kinerja Koperasi");
    await expect(page.locator(".kpi-card").first()).toBeVisible({ timeout: 30_000 });
    await page.context().close();
  });

  test("Verifikatur memverifikasi pengajuan Budi", async ({ browser }) => {
    const page = await pageAs(browser, "verifikatur");
    await openMenu(page, "Workflow Pinjaman");
    const r = row(page, "Budi Santoso").filter({ has: page.getByRole("button", { name: "Verifikasi" }) });
    await r.getByRole("button", { name: "Verifikasi" }).click();
    await expect(r).toHaveCount(0);
    await page.context().close();
  });

  test("Wakil Ketua menolak pengajuan Budi dengan alasan", async ({ browser }) => {
    const page = await pageAs(browser, "wakilketua");
    await openMenu(page, "Workflow Pinjaman");
    const r = row(page, "Budi Santoso").filter({ has: page.getByRole("button", { name: "Tolak" }) });
    await r.getByRole("button", { name: "Tolak" }).first().click();
    await expect(r).toHaveCount(0);
    await page.context().close();
  });
});
