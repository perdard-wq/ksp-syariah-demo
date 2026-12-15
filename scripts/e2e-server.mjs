// Server khusus uji E2E (Playwright): database terpisah `ksp_e2e` berisi data dummy,
// build produksi di folder `.next-e2e` (tidak bentrok dengan `npm run dev`), lalu `next start` di port 3100.
// Dipanggil otomatis oleh playwright.config.ts — tidak pernah menyentuh database asli.
import { execSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const PORT = process.env.E2E_PORT || "3100";
const line = readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
if (!line) throw new Error("DATABASE_URL tidak ada di .env");
const base = line.slice("DATABASE_URL=".length).trim().replace(/^["']|["']$/g, "");
const withDb = (name) => base.replace(/\/[a-z_]+(\?|$)/, `/${name}$1`);
const e2eUrl = withDb("ksp_e2e");
if (!/\/ksp_e2e(\?|$)/.test(e2eUrl)) throw new Error("Gagal menyusun URL database ksp_e2e");

// 1) Buat database ksp_e2e bila belum ada (lewat database pemeliharaan `postgres`)
const admin = new PrismaClient({ datasourceUrl: withDb("postgres") });
const exists = await admin.$queryRawUnsafe(`SELECT 1 FROM pg_database WHERE datname = 'ksp_e2e'`);
if (!exists.length) await admin.$executeRawUnsafe(`CREATE DATABASE ksp_e2e`);
await admin.$disconnect();

const env = { ...process.env, DATABASE_URL: e2eUrl, NEXT_DIST_DIR: ".next-e2e" };
delete env.DEMO_MODE;
delete env.NEXT_PUBLIC_DEMO_MODE;
delete env.NEXT_PUBLIC_BASE_PATH;

// 2) Isi ulang data dummy (Jul–Des 2026) — skrip reset menolak bila ada anggota non-demo
console.log("[e2e] reset data dummy ksp_e2e ...");
execSync("npx tsx scripts/demo-reset.ts", { stdio: "inherit", env: { ...env, DEMO_MODE: "1" } });

// 3) Build produksi (lewati dengan E2E_SKIP_BUILD=1 bila kode tidak berubah sejak build terakhir)
if (process.env.E2E_SKIP_BUILD !== "1") {
  console.log("[e2e] build produksi ke .next-e2e ...");
  execSync("npx next build", { stdio: "inherit", env: { ...env, NODE_ENV: "production" } });
}

// 4) Jalankan server
console.log(`[e2e] server di http://localhost:${PORT}`);
const srv = spawn(`npx next start -p ${PORT}`, { stdio: "inherit", env: { ...env, NODE_ENV: "production" }, shell: true });
const stop = () => srv.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
srv.on("exit", (c) => process.exit(c ?? 0));
