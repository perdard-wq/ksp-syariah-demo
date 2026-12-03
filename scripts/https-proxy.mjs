#!/usr/bin/env node
/**
 * Proxy HTTPS untuk jaringan kantor (tanpa paket tambahan).
 *   Komputer kantor --HTTPS:443--> proxy ini --HTTP localhost:3000--> aplikasi Next.js
 * Aplikasi sendiri hanya mendengar di 127.0.0.1, sehingga lalu lintas jaringan selalu terenkripsi.
 *
 * Konfigurasi (.env): HTTPS_PFX (default certs/server.pfx), HTTPS_PFX_PASSPHRASE, HTTPS_PORT (default 443),
 *                     HTTP_REDIRECT_PORT (default 80; 0 = nonaktif), APP_PORT (default 3000)
 * Sertifikat dibuat oleh deploy/windows/aktifkan-https.ps1 (CA lokal kantor + sertifikat server).
 */
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...readEnv(path.join(APP, ".env")), ...process.env };
function readEnv(p) {
  const out = {};
  if (!fs.existsSync(p)) return out;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r\n]*)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const pfxPath = path.resolve(APP, env.HTTPS_PFX || "certs/server.pfx");
const httpsPort = Number(env.HTTPS_PORT || 443);
const redirectPort = Number(env.HTTP_REDIRECT_PORT ?? 80);
const appPort = Number(env.APP_PORT || 3000);
if (!fs.existsSync(pfxPath)) {
  console.error(`Sertifikat tidak ditemukan: ${pfxPath}. Jalankan deploy/windows/aktifkan-https.ps1`);
  process.exit(1);
}

const HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer"]);
const server = https.createServer(
  { pfx: fs.readFileSync(pfxPath), passphrase: env.HTTPS_PFX_PASSPHRASE || undefined, minVersion: "TLSv1.2" },
  (req, res) => {
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k)) headers[k] = v;
    // Header diteruskan dari proxy tepercaya ini saja (nilai dari klien ditimpa)
    headers["x-forwarded-proto"] = "https";
    headers["x-forwarded-host"] = req.headers.host ?? "";
    headers["x-forwarded-for"] = req.socket.remoteAddress ?? "";
    const up = http.request({ host: "127.0.0.1", port: appPort, method: req.method, path: req.url, headers }, (r) => {
      const out = {};
      for (const [k, v] of Object.entries(r.headers)) if (!HOP.has(k)) out[k] = v;
      res.writeHead(r.statusCode ?? 502, out);
      r.pipe(res);
    });
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end("Aplikasi KSP sedang dinyalakan, coba lagi dalam 1 menit.");
    });
    req.pipe(up);
  }
);
server.on("tlsClientError", () => {}); // klien yang belum memercayai CA kantor: abaikan, jangan hentikan proxy
server.listen(httpsPort, "0.0.0.0", () => console.log(`HTTPS aktif di port ${httpsPort} -> 127.0.0.1:${appPort}`));

if (redirectPort > 0) {
  const redirect = http.createServer((req, res) => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    const port = httpsPort === 443 ? "" : `:${httpsPort}`;
    res.writeHead(301, { location: `https://${host}${port}${req.url ?? "/"}` });
    res.end();
  });
  redirect.on("error", (e) => console.warn(`Pengalihan HTTP->HTTPS port ${redirectPort} tidak aktif: ${e.code}`));
  redirect.listen(redirectPort, "0.0.0.0");
}
