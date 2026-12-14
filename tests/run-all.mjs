#!/usr/bin/env node
// Jalankan seluruh uji regresi di DB UJI `ksp_test` (bukan data asli).
// Pakai: npm test            → semua tests/test-*.mts
//        npm test -- status  → hanya file yang namanya memuat "status"
// Setiap uji berjalan dalam transaksi lalu di-ROLLBACK; DB uji tidak berubah.
// DATABASE_URL dibentuk dari .env (nama DB diganti ke ksp_test) tanpa pernah dicetak.
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = readFileSync(path.join(root, ".env"), "utf8");
const base = env.match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m)?.[1];
if (!base) { console.error("DATABASE_URL tidak ditemukan di .env"); process.exit(1); }
const testUrl = base.replace(/\/[^/?]+(\?|$)/, "/ksp_test$1");
if (!/\/ksp_test(\?|$)/.test(testUrl)) { console.error("Gagal mengarahkan ke ksp_test — uji dibatalkan demi keamanan data asli."); process.exit(1); }

const filter = process.argv[2] || "";
const files = readdirSync(path.join(root, "tests")).filter((f) => /^test-.*\.mts$/.test(f) && f.includes(filter)).sort();
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), path.join("tests", f)], {
    cwd: root, env: { ...process.env, DATABASE_URL: testUrl }, encoding: "utf8",
  });
  const out = (r.stdout || "") + (r.stderr || "");
  const hasil = out.split(/\r?\n/).filter((l) => /^Hasil:/.test(l.trim())).pop() || "(tidak ada baris Hasil)";
  const bad = r.status !== 0 || /[1-9]\d* gagal|GAGAL|ERROR/.test(hasil) || !/^Hasil:/.test(hasil.trim());
  if (bad) { failed++; console.log(`✗ ${f}: ${hasil}`); console.log(out.split(/\r?\n/).filter((l) => /GAGAL|ERROR|Error/.test(l)).slice(0, 8).join("\n")); }
  else console.log(`✓ ${f}: ${hasil.trim()}`);
}
console.log(`\n${files.length - failed}/${files.length} berkas uji lulus.`);
process.exit(failed ? 1 : 0);
