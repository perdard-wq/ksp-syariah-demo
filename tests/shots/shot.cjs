// Screenshot (DB demo, akun dummy). Pemakaian: node shot.cjs <username> <outPrefix> [light|dark] [label menu]
const puppeteer = require("puppeteer-core");
const [user, out, theme, TAB_LABEL, CLICK] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true, args: ["--no-first-run"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.goto("http://localhost:3000/login", { waitUntil: "networkidle2", timeout: 180000 });
  await page.type('input[type="text"]', user);
  await page.type('input[type="password"]', "ksp12345");
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => document.querySelector(".mod-card") || document.body.innerText.includes("Pemberitahuan Privasi") || document.querySelector("aside"), { timeout: 180000 }).catch(() => {});
  if ((await page.content()).includes("Saya telah membaca")) {
    await page.click('input[type="checkbox"]');
    for (const b of await page.$$("button")) if ((await b.evaluate((e) => e.textContent || "")).includes("Lanjutkan")) { await b.click(); break; }
    await page.waitForSelector("aside", { timeout: 180000 }).catch(() => {});
  }
  await page.waitForSelector(".mod-card", { timeout: 60000 }).catch(() => {});
  // theme: light | dark | vice | vice-dark
  if (theme && theme.endsWith("dark")) await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  if (theme && theme.startsWith("vice")) await page.evaluate(() => document.documentElement.setAttribute("data-palette", "vice"));
  if (TAB_LABEL) {
    await page.evaluate((t) => { const b = [...document.querySelectorAll("aside button")].find((e) => (e.textContent || "").includes(t)); if (b) b.click(); }, TAB_LABEL);
    await sleep(1000);
    await page.waitForFunction(() => !document.body.innerText.includes("Menghitung kinerja"), { timeout: 180000 }).catch(() => {});
  }
  await sleep(6000);
  if (CLICK) {
    for (const t of CLICK.split("|")) {
      await page.evaluate((t) => { const b = [...document.querySelectorAll("button")].find((e) => (e.textContent || "").trim().includes(t)); if (b) b.click(); }, t);
      await sleep(2000);
    }
  }
  await page.screenshot({ path: `${out}.png`, fullPage: true });
  console.log("ok", (await page.$$(".mod-card")).length, "kartu,", (await page.$$(".kpi-card")).length, "indikator");
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
