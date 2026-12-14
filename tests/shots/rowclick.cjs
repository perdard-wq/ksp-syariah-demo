// node rowclick.cjs <user> <out> <menu> <rowText> <buttonText>
const puppeteer = require("puppeteer-core");
const [user, out, TAB, ROW, BTN] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true, args: ["--no-first-run"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto("http://localhost:3000/login", { waitUntil: "networkidle2", timeout: 180000 });
  await page.type('input[type="text"]', user);
  await page.type('input[type="password"]', "ksp12345");
  await page.click('button[type="submit"]');
  await page.waitForSelector("aside", { timeout: 180000 }).catch(() => {});
  await sleep(2500);
  if ((await page.content()).includes("Saya telah membaca")) {
    await page.click('input[type="checkbox"]');
    for (const b of await page.$$("button")) if ((await b.evaluate((e) => e.textContent || "")).includes("Lanjutkan")) { await b.click(); break; }
    await sleep(2500);
  }
  await page.evaluate((t) => { const b = [...document.querySelectorAll("aside button")].find((e) => (e.textContent || "").includes(t)); if (b) b.click(); }, TAB);
  await sleep(6000);
  const ok = await page.evaluate((r, bt) => { const tr = [...document.querySelectorAll("tr")].find((e) => (e.textContent || "").includes(r)); const b = tr && [...tr.querySelectorAll("button")].find((e) => (e.textContent || "").trim() === bt); if (b) b.click(); return !!b; }, ROW, BTN);
  await sleep(2500);
  await page.screenshot({ path: `${out}.png` });
  console.log("clicked", ok);
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
