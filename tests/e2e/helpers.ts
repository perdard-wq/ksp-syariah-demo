import { expect, type Browser, type Page } from "@playwright/test";

/** Akun dummy hasil seed (password sama untuk semua akun demo). */
export const USERS = ["wahyu", "siti", "sekretaris", "bendahara", "verifikatur", "ketua", "wakilketua", "pengawas", "admin"] as const;
export type DemoUser = (typeof USERS)[number];
export const PASSWORD = "ksp12345";
export const authFile = (u: DemoUser) => `tests/e2e/.auth/${u}.json`;

/** Semua dialog confirm/prompt disetujui; prompt kosong diisi teks uji. */
export function autoDialogs(page: Page) {
  page.on("dialog", (d) => {
    if (d.type() === "prompt") return d.accept(d.defaultValue() || "Uji E2E otomatis");
    return d.accept();
  });
}

/** Login lewat form, setujui pemberitahuan privasi bila muncul, tunggu menu samping. */
export async function login(page: Page, username: string, password = PASSWORD) {
  await page.goto("/login");
  await page.locator('input[type="text"]').fill(username);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  const aside = page.locator("aside");
  const consent = page.getByText("Saya telah membaca");
  await expect(aside.or(consent).first()).toBeVisible({ timeout: 30_000 });
  if (await consent.isVisible()) {
    await page.locator('input[type="checkbox"]').first().check();
    await page.getByRole("button", { name: /Lanjutkan/ }).click();
  }
  await expect(aside).toBeVisible({ timeout: 30_000 });
}

/** Halaman baru dengan sesi peran tertentu (sesi disiapkan oleh auth.setup.ts). */
export async function pageAs(browser: Browser, user: DemoUser) {
  const ctx = await browser.newContext({ storageState: authFile(user) });
  const page = await ctx.newPage();
  autoDialogs(page);
  await page.goto("/");
  await expect(page.locator("aside")).toBeVisible({ timeout: 30_000 });
  return page;
}

/** Buka menu di samping berdasarkan labelnya. */
export async function openMenu(page: Page, label: string) {
  await page.locator("aside").getByRole("button", { name: label, exact: false }).first().click();
}

/** Daftar label menu yang terlihat di samping. */
export async function menuLabels(page: Page) {
  return (await page.locator("aside nav button, aside button").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
}

/** Tanda tangan di kanvas dengan gerakan mouse (coretan berliku). */
export async function sign(page: Page, canvas: ReturnType<Page["locator"]>) {
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Kanvas tanda tangan tidak terlihat");
  const x0 = box.x + 15, y = box.y + box.height / 2, w = box.width - 30;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 0; i <= 40; i++) {
    await page.mouse.move(x0 + (w * i) / 40, y + Math.sin(i / 2.5) * (box.height / 3), { steps: 2 });
  }
  await page.mouse.up();
}

/** Baris tabel yang memuat teks tertentu. */
export const row = (page: Page, text: string | RegExp) => page.locator("tr").filter({ hasText: text });
