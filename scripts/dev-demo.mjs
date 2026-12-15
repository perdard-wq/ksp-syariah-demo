// Jalankan server dev dalam MODE DEMO: database contoh ksp_demo + tombol akun demo.
// DATABASE_URL diambil dari .env lalu nama database-nya diganti ke ksp_demo (nilai tidak dicetak).
// Database asli (ksp_syariah) tidak disentuh. Kembali ke data asli: hentikan, lalu `npm run dev`.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const line = readFileSync(new URL("../.env", import.meta.url), "utf8")
  .split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
if (!line) { console.error("DATABASE_URL tidak ditemukan di .env"); process.exit(1); }
const url = new URL(line.slice("DATABASE_URL=".length).replace(/^["']|["']$/g, ""));
url.pathname = "/ksp_demo";
if (!url.pathname.endsWith("ksp_demo")) { console.error("Gagal mengarahkan ke ksp_demo"); process.exit(1); }

console.log("MODE DEMO: database ksp_demo (data contoh). Data asli tidak dipakai.");
const child = spawn("npx next dev", {
  stdio: "inherit", shell: true,
  env: { ...process.env, DATABASE_URL: url.toString(), DEMO_MODE: "1", NEXT_PUBLIC_DEMO_MODE: "1" },
});
child.on("exit", (code) => process.exit(code ?? 0));
