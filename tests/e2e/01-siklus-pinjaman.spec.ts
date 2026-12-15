import { test, expect } from "@playwright/test";
import { openMenu, pageAs, row } from "./helpers";

// Siklus penuh pinjaman tunai lintas peran:
// Anggota mengajukan → Verifikatur memverifikasi → Ketua menyetujui → Bendahara mencairkan → Anggota melihat pinjaman aktif.
test.describe.serial("Siklus pinjaman tunai", () => {
  test("Anggota (Wahyu) mengajukan pinjaman Rp 3.000.000 / 6 bulan", async ({ browser }) => {
    const page = await pageAs(browser, "wahyu");
    await openMenu(page, "Portal Anggota");
    const form = page.locator("form").filter({ hasText: "Ajukan Pinjaman Baru" });
    await expect(form).toBeVisible();
    const nums = form.locator('input[type="number"]');
    await nums.nth(0).fill("3000000");
    await nums.nth(1).fill("6");
    await form.getByPlaceholder("Keterangan singkat pengajuan").fill("Biaya sekolah anak (uji E2E)");
    await form.getByRole("button", { name: "Kirim Pengajuan Pinjaman" }).click();
    await expect(page.getByText("DIAJUKAN").first()).toBeVisible();
    await page.context().close();
  });

  test("Verifikatur memverifikasi pengajuan", async ({ browser }) => {
    const page = await pageAs(browser, "verifikatur");
    await openMenu(page, "Workflow Pinjaman");
    const r = row(page, "Wahyu Saputra").filter({ has: page.getByRole("button", { name: "Verifikasi" }) });
    await r.getByRole("button", { name: "Verifikasi" }).click();
    await expect(r).toHaveCount(0);
    await page.context().close();
  });

  test("Ketua menyetujui pengajuan", async ({ browser }) => {
    const page = await pageAs(browser, "ketua");
    await openMenu(page, "Workflow Pinjaman");
    const r = row(page, "Wahyu Saputra").filter({ has: page.getByRole("button", { name: "Setujui" }) });
    await r.getByRole("button", { name: "Setujui" }).click();
    await expect(r).toHaveCount(0);
    await page.context().close();
  });

  test("Bendahara mencairkan pinjaman", async ({ browser }) => {
    const page = await pageAs(browser, "bendahara");
    await openMenu(page, "Workflow Pinjaman");
    const r = row(page, "Wahyu Saputra").filter({ has: page.getByRole("button", { name: "Catat Pencairan" }) });
    await r.getByRole("button", { name: "Catat Pencairan" }).click();
    await expect(r).toHaveCount(0);
    await page.context().close();
  });

  test("Anggota melihat pinjamannya sudah cair", async ({ browser }) => {
    const page = await pageAs(browser, "wahyu");
    await openMenu(page, "Portal Anggota");
    await expect(page.getByText("DICAIRKAN").first()).toBeVisible();
    await expect(page.getByText("3.000.000").first()).toBeVisible();
    await page.context().close();
  });
});
