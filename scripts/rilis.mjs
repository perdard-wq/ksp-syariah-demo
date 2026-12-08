#!/usr/bin/env node
// Rilis versi lokal: npm run rilis -- <minor|patch|major> ["judul singkat"]
// 1) pindahkan isi "Belum dirilis" di CHANGELOG.md ke versi baru, 2) naikkan versi di package.json,
// 3) commit semua perubahan + tag vX.Y.Z. Tidak mengirim ke mana pun (tanpa push).
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const [kind = "", ...rest] = process.argv.slice(2);
if (!["major", "minor", "patch"].includes(kind)) {
  console.error('Pakai: npm run rilis -- minor "Judul fitur"   (minor = fitur baru, patch = perbaikan, major = perubahan besar)');
  process.exit(1);
}
const title = rest.join(" ").trim();
const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const [ma, mi, pa] = pkg.version.split(".").map(Number);
const next = kind === "major" ? `${ma + 1}.0.0` : kind === "minor" ? `${ma}.${mi + 1}.0` : `${ma}.${mi}.${pa + 1}`;
const d = new Date();
const date = `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;

const log = readFileSync("CHANGELOG.md", "utf8").replace(/\r\n/g, "\n");
const m = log.match(/## Belum dirilis\n([\s\S]*?)\n---\n/);
if (!m) { console.error('Bagian "## Belum dirilis" ... "---" tidak ditemukan di CHANGELOG.md'); process.exit(1); }
// Ambil subbagian (### Fitur baru / ### Perbaikan / ...) yang punya minimal satu butir nyata
const body = m[1]
  .split(/\n(?=### )/)
  .map((s) => s.replace(/^- \(belum ada\)\s*$/gm, "").replace(/\n{2,}/g, "\n").trim())
  .filter((s) => s.startsWith("### ") && /^- /m.test(s))
  .join("\n");
if (!body) { console.error('Belum ada catatan di "Belum dirilis". Tulis dulu fitur/perbaikannya di CHANGELOG.md.'); process.exit(1); }

const template = "## Belum dirilis\n\n### Fitur baru\n- (belum ada)\n\n### Perbaikan\n- (belum ada)\n\n---\n";
const entry = `## v${next} — ${date}${title ? ` · ${title}` : ""}\n${body}\n\n`;
writeFileSync("CHANGELOG.md", log.replace(m[0], template + "\n" + entry));

pkg.version = next;
pkg.releaseDate = date;
writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");

git("add", "-A");
git("commit", "-q", "-m", `rilis v${next}${title ? `: ${title}` : ""}\n\n${body}`);
git("tag", "-a", `v${next}`, "-m", `v${next}${title ? ` — ${title}` : ""}`);
console.log(`Rilis v${next} (${date}) tercatat. Lihat riwayat: git log --oneline --decorate`);
