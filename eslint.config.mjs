import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: ["node_modules/**", ".next/**", ".next-e2e/**", "test-results/**", "playwright-report/**", "tests/e2e/.auth/**", "deploy/**", "storage/**", "backups/**", "data-awal/**", ".pgdata/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    // Konvensi: nama berawalan "_" sengaja tidak dipakai (mis. membuang field saat destrukturisasi).
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  {
    // Uji regresi mengimpor modul secara dinamis (await import(`${APP}/...`)) sehingga tipe hilang;
    // klien transaksi Prisma (t) dan baris hasil query diketik `any` dengan sengaja. Hanya untuk folder tests.
    files: ["tests/**/*.mts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    // Berkas .cjs memang CommonJS: require() adalah cara impor yang benar.
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
];

export default config;
