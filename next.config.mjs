/** @type {import('next').NextConfig} */
import { readFileSync } from "node:fs";
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const isProd = process.env.NODE_ENV === "production";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // HSTS hanya berpengaruh saat diakses lewat HTTPS (mis. tunnel); diabaikan browser bila HTTP lokal
  { key: "Strict-Transport-Security", value: "max-age=15552000" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // 'unsafe-inline' dibutuhkan skrip tema & hidrasi Next; 'unsafe-eval' hanya di mode pengembangan
      `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

// Opsional: jalankan aplikasi di bawah sub-path (mis. /ksp-syariah saat dipajang di hosting komunitas).
// Kosong = di root seperti biasa. Diset saat BUILD lewat NEXT_PUBLIC_BASE_PATH.
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");

const nextConfig = {
  // Nomor versi aplikasi (lihat CHANGELOG.md) ditampilkan di bawah menu samping
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version, NEXT_PUBLIC_APP_RELEASE: pkg.releaseDate || "" },
  ...(basePath ? { basePath } : {}),
  // Folder hasil build; uji E2E memakai .next-e2e agar tidak bentrok dengan server dev
  distDir: process.env.NEXT_DIST_DIR || ".next",
  output: "standalone",
  poweredByHeader: false,
  // Sembunyikan lencana "N" mode pengembangan (menutupi kartu pengguna di sidebar)
  devIndicators: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
