// PostgreSQL lokal untuk PENGEMBANGAN tanpa Docker/instalasi sistem (paket npm embedded-postgres).
// Data disimpan di folder .pgdata/ proyek. Produksi tetap memakai PostgreSQL resmi (docker-compose.yml).
//
//   node scripts/dev-db.mjs        -> start (biarkan jendela terminal ini terbuka), Ctrl+C untuk berhenti
//
// Kredensial diambil dari DATABASE_URL di .env.
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envText = fs.readFileSync(path.join(root, ".env"), "utf8");
const urlLine = envText.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
if (!urlLine) throw new Error("DATABASE_URL tidak ada di .env");
const url = new URL(urlLine.slice("DATABASE_URL=".length).replace(/^"|"$/g, ""));
const user = decodeURIComponent(url.username);
const password = decodeURIComponent(url.password);
const port = Number(url.port || 5432);
const dbName = url.pathname.replace(/^\//, "");
const dataDir = path.join(root, ".pgdata");

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user,
  password,
  port,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
  onError: (m) => console.error(String(m)),
});

const fresh = !fs.existsSync(path.join(dataDir, "PG_VERSION"));
if (fresh) {
  console.log(`Inisialisasi cluster baru di ${dataDir} ...`);
  await pg.initialise();
}
await pg.start();
if (fresh) {
  await pg.createDatabase(dbName);
  console.log(`Database "${dbName}" dibuat.`);
}
console.log(`PostgreSQL dev aktif di localhost:${port} (db=${dbName}, user=${user}). Ctrl+C untuk berhenti.`);

const stop = async () => {
  console.log("\nMenghentikan PostgreSQL dev...");
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
