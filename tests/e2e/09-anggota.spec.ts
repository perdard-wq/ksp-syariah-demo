import { test, expect } from "@playwright/test";
import { menuLabels, openMenu, pageAs } from "./helpers";

// Anggota biasa (Siti): melihat simpanan & pinjaman, kartu anggota, formulir sukarela yang menunggu; tidak melihat menu pengurus.
test.describe("Anggota (Siti)", () => {
  test("hanya menu anggota yang tersedia", async ({ browser }) => {
    const page = await pageAs(browser, "siti");
    const labels = (await menuLabels(page)).join(" | ");
    expect(labels).toContain("Portal Anggota");
    for (const m of ["Workflow Pinjaman", "Anggota & Simpanan", "Laporan", "Audit Trail"]) expect(labels).not.toContain(m);
    await page.context().close();
  });

  test("melihat simpanan, pinjaman berjalan, dan kartu anggota", async ({ browser }) => {
    const page = await pageAs(browser, "siti");
    await openMenu(page, "Portal Anggota");
    await expect(page.getByText(/Simpanan Wajib/i).first()).toBeVisible();
    await expect(page.getByText("DICAIRKAN").first()).toBeVisible();
    await page.getByRole("button", { name: /Kartu Anggota/i }).first().click();
    await expect(page.getByText("KARTU TANDA ANGGOTA").first()).toBeVisible({ timeout: 30_000 });
    await page.context().close();
  });

  test("formulir sukarela yang diajukan masih menunggu Bendahara", async ({ browser }) => {
    const page = await pageAs(browser, "siti");
    await openMenu(page, "Ubah Simpanan Sukarela");
    await expect(page.getByText("DIAJUKAN").first()).toBeVisible();
    await page.context().close();
  });

  test("API hanya memberi data dirinya sendiri dan menolak aksi pengurus", async ({ browser }) => {
    const page = await pageAs(browser, "siti");
    const res = await page.request.get("/api/members");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.members).toHaveLength(1);
    expect(body.members[0].fullName).toContain("Siti");
    const cash = await page.request.post("/api/cash-transactions", { data: { direction: "OUT", category: "OPERASIONAL", amount: 1000, description: "tidak boleh" } });
    expect([401, 403]).toContain(cash.status());
    await page.context().close();
  });
});
