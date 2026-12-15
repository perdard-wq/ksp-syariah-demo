import { test, expect } from "@playwright/test";
import { openMenu, pageAs, row } from "./helpers";

// Pinjaman kantor: Sekretaris mencatat → Wakil Ketua menyetujui → Bendahara mencairkan & menerima pelunasan → Surat Keterangan Lunas.
test.describe.serial("Siklus pinjaman kantor", () => {
  test("Sekretaris mencatat pengajuan unit kerja", async ({ browser }) => {
    const page = await pageAs(browser, "sekretaris");
    await openMenu(page, "Pinjaman Kantor");
    const form = page.locator("form").filter({ hasText: "Catat Pengajuan Pinjaman Kantor" });
    await form.getByPlaceholder("mis. Bagian Umum").fill("Bagian Perencanaan E2E");
    await form.getByPlaceholder("mis. Talangan konsumsi rapat koordinasi").fill("Talangan perjalanan dinas (uji E2E)");
    await form.locator("label", { hasText: "Penanggung jawab (nama & jabatan)" }).locator("input").fill("Kasubbag Perencanaan");
    await form.locator("label", { hasText: "Nominal (Rp)" }).locator("input").fill("2500000");
    await form.getByRole("button", { name: "Simpan Pengajuan" }).click();
    await expect(row(page, "Bagian Perencanaan E2E").first()).toContainText("DIAJUKAN");
    await page.context().close();
  });

  test("Wakil Ketua menyetujui", async ({ browser }) => {
    const page = await pageAs(browser, "wakilketua");
    await openMenu(page, "Pinjaman Kantor");
    await row(page, "Bagian Perencanaan E2E").first().getByRole("button", { name: "Setujui" }).click();
    await expect(row(page, "Bagian Perencanaan E2E").first()).toContainText("DISETUJUI");
    await page.context().close();
  });

  test("Bendahara mencairkan lalu mencatat pelunasan dan membuka Surat Keterangan Lunas", async ({ browser }) => {
    const page = await pageAs(browser, "bendahara");
    await openMenu(page, "Pinjaman Kantor");
    const r = row(page, "Bagian Perencanaan E2E").first();
    await r.getByRole("button", { name: "Cairkan" }).click();
    await expect(r).toContainText("DICAIRKAN");
    await r.getByRole("button", { name: "Bayar / Kartu" }).click();
    await page.getByRole("button", { name: "Lunasi semua" }).click();
    await page.getByRole("button", { name: "Catat Pembayaran" }).click();
    await expect(r).toContainText("LUNAS");
    await r.getByRole("button", { name: "Kartu" }).click();
    await page.getByRole("button", { name: "Surat Keterangan Lunas" }).click();
    await expect(page.getByText(/menerangkan bahwa pinjaman kantor/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Lihat Kartu" })).toBeVisible();
    await page.context().close();
  });
});
