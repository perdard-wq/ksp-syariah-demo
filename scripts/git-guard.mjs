#!/usr/bin/env node
// Penjaga commit (dipanggil hook pre-commit): tolak file sensitif masuk riwayat versi.
// 1) jenis file/folder data (Excel, dump, backup, sertifikat, .env, storage, data-awal);
// 2) file yang memuat NILAI rahasia asli dari .env (dicocokkan di memori, nilai tidak pernah dicetak).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const files = git("diff", "--cached", "--name-only", "--diff-filter=ACMR").split("\n").filter(Boolean);

const ALLOW = [/^prisma\/migrations\/[^/]+\/migration\.sql$/];
const BLOCK_PATH = [
  /(^|\/)\.env($|\.(?!example$))/i,
  /^(data-awal|storage|backups|certs|logs|\.pgdata)\//i,
  /\.(xlsx|xls|csv|sql|dump|enc|pem|key|pfx|cer|p12)$/i,
];

// Nilai rahasia asli: semua nilai .env ≥ 8 karakter + password di dalam URL database
const secrets = [];
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?\s*$/);
    if (!m) continue;
    const v = m[2].trim();
    if (/(SECRET|KEY|PASSWORD|TOKEN)/.test(m[1]) && v.length >= 8) secrets.push(v);
    const pw = v.match(/:\/\/[^:/]+:([^@]+)@/)?.[1];
    if (pw && pw.length >= 6) secrets.push(pw);
  }
}

const bad = [];
for (const f of files) {
  if (!ALLOW.some((r) => r.test(f)) && BLOCK_PATH.some((r) => r.test(f))) { bad.push(`${f}  (jenis file/folder data sensitif)`); continue; }
  if (/\.(png|jpe?g|gif|ico|pdf|woff2?)$/i.test(f) || !secrets.length) continue;
  let body = "";
  try { body = git("show", `:${f}`); } catch { continue; }
  if (secrets.some((s) => body.includes(s))) bad.push(`${f}  (memuat nilai rahasia dari .env)`);
}
if (bad.length) {
  console.error("Commit DIBATALKAN — file berikut tidak boleh masuk riwayat versi:\n  " + bad.join("\n  "));
  console.error("Keluarkan dengan: git restore --staged <file>  (dan tambahkan ke .gitignore bila perlu)");
  process.exit(1);
}
console.log(`git-guard: ${files.length} file diperiksa, aman.`);
