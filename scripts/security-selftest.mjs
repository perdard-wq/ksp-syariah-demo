#!/usr/bin/env node
/**
 * Uji keamanan mandiri (bukan pengganti uji penetrasi independen; lihat docs/KAK_UJI_PENETRASI.md).
 * Hanya mengirim permintaan TANPA login dan tidak mengubah data.
 *
 *   node scripts/security-selftest.mjs [URL]      # default http://localhost:3000
 *
 * Memeriksa: header keamanan, semua endpoint API menolak akses tanpa login, CSRF (Origin asing ditolak),
 * header proxy palsu tidak membuka akses, halaman privasi publik, dan pengalihan halaman utama ke login.
 * Exit 1 bila ada yang GAGAL.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
if (BASE.startsWith("https:")) process.env.NODE_TLS_REJECT_UNAUTHORIZED ??= "0"; // CA kantor belum tentu terpasang di mesin uji
let pass = 0, fail = 0;
const check = (name, ok, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${name}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
const req = (p, init = {}) => fetch(BASE + p, { redirect: "manual", ...init });

// Endpoint yang memang boleh diakses tanpa login
const PUBLIC = new Set(["/api/auth/login", "/api/auth/logout", "/api/public-info"]);

function listRoutes(dir = path.join(APP, "src/app/api"), base = "/api") {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) out.push(...listRoutes(path.join(dir, ent.name), `${base}/${ent.name}`));
    else if (ent.name === "route.ts") {
      const src = fs.readFileSync(path.join(dir, ent.name), "utf8");
      const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((m) => new RegExp(`export async function ${m}\\b`).test(src));
      out.push({ path: base.replace(/\[[^\]]+\]/g, "uji-id-tidak-ada"), methods });
    }
  }
  return out;
}

// 1. Header keamanan
{
  const r = await req("/login");
  const h = (k) => r.headers.get(k) ?? "";
  check("Halaman login dapat dibuka", r.status === 200, `status ${r.status}`);
  check("Content-Security-Policy", h("content-security-policy").includes("default-src"));
  check("Anti-clickjacking (frame-ancestors / X-Frame-Options)", /frame-ancestors 'none'|frame-ancestors 'self'/.test(h("content-security-policy")) || /deny|sameorigin/i.test(h("x-frame-options")));
  check("X-Content-Type-Options nosniff", /nosniff/i.test(h("x-content-type-options")));
  check("Referrer-Policy", h("referrer-policy").length > 0);
  check("Strict-Transport-Security", h("strict-transport-security").includes("max-age"));
  check("Tidak membocorkan X-Powered-By", !r.headers.has("x-powered-by"));
}

// 2. Halaman
{
  const home = await req("/");
  check("Halaman utama tanpa login dialihkan ke /login", [302, 303, 307, 308].includes(home.status) && (home.headers.get("location") ?? "").includes("/login"), `status ${home.status}`);
  const priv = await req("/privasi");
  check("Pemberitahuan privasi dapat dibaca publik", priv.status === 200 && (await priv.text()).includes("Pelindungan Data Pribadi"));
}

// 3. Semua endpoint API menolak akses tanpa login
const routes = listRoutes();
let guarded = 0;
const leaks = [];
for (const { path: p, methods } of routes) {
  if (PUBLIC.has(p)) continue;
  for (const m of methods) {
    const r = await req(p, { method: m, headers: { "content-type": "application/json", origin: BASE }, body: m === "GET" ? undefined : "{}" });
    if ([401, 403, 404, 405].includes(r.status) || (r.status === 400 && m !== "GET")) guarded++;
    else leaks.push(`${m} ${p} -> ${r.status}`);
    // 400 untuk POST tanpa login hanya boleh bila validasi berjalan sebelum autentikasi; tandai untuk ditinjau
    if (r.status === 400 && m !== "GET") leaks.push(`(tinjau) ${m} ${p} -> 400 sebelum cek login`);
  }
}
check(`Semua endpoint API (${routes.length} rute) menolak akses tanpa login`, leaks.filter((l) => !l.startsWith("(tinjau)")).length === 0, leaks.slice(0, 10).join("; ") || `${guarded} pemanggilan ditolak`);
for (const l of leaks.filter((x) => x.startsWith("(tinjau)"))) console.log(`        ${l}`);

// 4. CSRF: permintaan dari situs lain ditolak walau tanpa login
{
  const r = await req("/api/auth/login", { method: "POST", headers: { "content-type": "application/json", origin: "https://situs-jahat.example" }, body: JSON.stringify({ username: "uji-csrf", password: "x" }) });
  check("CSRF: POST dengan Origin asing ditolak", r.status === 403, `status ${r.status}`);
}

// 5. Header proxy palsu tidak membuka akses
{
  const r = await req("/api/members", { headers: { "x-forwarded-for": "127.0.0.1", "x-forwarded-proto": "https", "x-real-ip": "127.0.0.1" } });
  check("Header X-Forwarded palsu tidak melewati autentikasi", [401, 403].includes(r.status), `status ${r.status}`);
}

// 6. Login gagal tidak membocorkan apakah username terdaftar
{
  const body = (u) => JSON.stringify({ username: u, password: "salah-sekali-123" });
  const h = { "content-type": "application/json", origin: BASE };
  const a = await req("/api/auth/login", { method: "POST", headers: h, body: body("pengguna-tidak-ada-xyz") });
  const ta = await a.text();
  check("Pesan login gagal bersifat umum (tidak menyebut username tidak terdaftar)", a.status >= 400 && !/tidak (ditemukan|terdaftar)/i.test(ta), `status ${a.status}`);
}

console.log(`\nHasil: ${pass} lulus, ${fail} gagal (${BASE})`);
process.exit(fail ? 1 : 0);
