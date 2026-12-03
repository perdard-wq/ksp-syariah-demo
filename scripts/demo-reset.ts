/**
 * Isi / reset database DEMO dengan data dummy (hosting demo publik, DEMO_MODE=1).
 *   npx tsx scripts/demo-reset.ts --if-empty -> hanya mengisi bila database masih kosong (tidak menghapus apa pun)
 *   npx tsx scripts/demo-reset.ts            -> reset harian: kosongkan skema demo lalu isi ulang
 *
 * PENGAMAN: menolak berjalan bila DEMO_MODE !== "1" atau ditemukan anggota non-demo (data asli).
 */
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const run = (cmd: string) => execSync(cmd, { stdio: "inherit", env: process.env });

async function main() {
  if (process.env.DEMO_MODE !== "1") throw new Error("demo-reset hanya boleh dijalankan dengan DEMO_MODE=1");
  const ifEmpty = process.argv.includes("--if-empty");

  let db = new PrismaClient();
  const hasData = (await db.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'BusinessUnit'`
  ))[0].n > 0 && (await db.businessUnit.count()) > 0;

  if (hasData) {
    if (ifEmpty) {
      console.log("[demo-reset] database sudah berisi data demo, dilewati");
      await db.$disconnect();
      return;
    }
    const real = await db.member.count({ where: { memberNumber: { not: { startsWith: "ANG-" } } } });
    if (real > 0) throw new Error(`[demo-reset] ditemukan ${real} anggota non-demo — reset DIBATALKAN`);
    console.log("[demo-reset] mengosongkan skema demo...");
    await db.$executeRawUnsafe(`DROP SCHEMA public CASCADE`);
    await db.$executeRawUnsafe(`CREATE SCHEMA public`);
  }
  await db.$disconnect();

  run("npx prisma migrate deploy");
  run("npx tsx prisma/seed.ts --with-demo-members");
  run("npx tsx prisma/seed-demo-sep-nov.ts");
  run("npx tsx prisma/seed-demo-extra.ts");

  // Akun demo tidak wajib ganti password; identitas koperasi generik
  db = new PrismaClient();
  await db.user.updateMany({ data: { mustChangePassword: false, failedLoginCount: 0, lockedUntil: null } });
  const set = (key: string, value: string) => db.cooperativeSetting.updateMany({ where: { key }, data: { value } });
  await set("coopName", "KSP Syariah — Demo");
  await set("coopAddress", "Alamat contoh (data dummy)");
  await set("coopLegalNumber", "Badan Hukum No. contoh");
  await db.$disconnect();
  console.log("[demo-reset] selesai");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
