import { defineConfig } from "@playwright/test";

/**
 * Uji end-to-end (E2E): browser Edge otomatis memakai aplikasi seperti pengguna sungguhan.
 * Database terpisah `ksp_e2e` (data dummy Jul–Des 2026) disiapkan ulang setiap kali dijalankan;
 * database asli tidak pernah disentuh. Jalankan: `npm run test:e2e`.
 */
const PORT = process.env.E2E_PORT || "3100";

export default defineConfig({
  testDir: "tests/e2e",
  // Satu database bersama → berkas dijalankan berurutan (00-, 01-, …) oleh satu worker
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: "msedge",
    viewport: { width: 1440, height: 900 },
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "login", testMatch: /auth\.setup\.ts/ },
    { name: "e2e", testMatch: /.*\.spec\.ts/, dependencies: ["login"] },
  ],
  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: `http://localhost:${PORT}/login`,
    timeout: 900_000,
    reuseExistingServer: false,
    stdout: "pipe",
  },
});
