import { test, expect } from "@playwright/test";
import { menuLabels, openMenu, pageAs } from "./helpers";

// Pengawas: hanya membaca — tidak ada menu transaksi; dapat melihat temuan, laporan, dan jejak audit hasil skenario sebelumnya.
test.describe("Pengawas (hanya baca)", () => {
  test("menu transaksi tidak tersedia", async ({ browser }) => {
    const page = await pageAs(browser, "pengawas");
    const labels = (await menuLabels(page)).join(" | ");
    for (const m of ["Workflow Pinjaman", "Anggota & Simpanan", "Payroll & Buku Kas", "Pinjaman Kantor", "Akun Pengguna"]) expect(labels).not.toContain(m);
    for (const m of ["Ringkasan Pengawasan", "Laporan", "Audit Trail"]) expect(labels).toContain(m);
    await page.context().close();
  });

  test("melihat temuan, laporan, dan jejak audit", async ({ browser }) => {
    const page = await pageAs(browser, "pengawas");
    await openMenu(page, "Ringkasan Pengawasan");
    await expect(page.getByText(/temuan/i).first()).toBeVisible({ timeout: 30_000 });
    await openMenu(page, "Laporan");
    await expect(page.getByText("Neraca — Aset").first()).toBeVisible({ timeout: 30_000 });
    await openMenu(page, "Audit Trail");
    await expect(page.getByText(/Wahyu Saputra|APPROVE|Setuju/i).first()).toBeVisible({ timeout: 30_000 });
    await page.context().close();
  });

  test("API transaksi menolak Pengawas", async ({ browser }) => {
    const page = await pageAs(browser, "pengawas");
    const res = await page.request.post("/api/cash-transactions", { data: { direction: "OUT", category: "OPERASIONAL", amount: 1000, description: "tidak boleh" } });
    expect([401, 403]).toContain(res.status());
    await page.context().close();
  });
});
