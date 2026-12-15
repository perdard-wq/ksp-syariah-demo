/**
 * Rekening bank DUMMY untuk demo: nama bank BUMN, nomor rekening kosong (diisi Bendahara bila dipakai sungguhan).
 * Idempoten. Hanya untuk DB demo/uji — tolak bila DEMO_MODE bukan 1 dan nama DB bukan ksp_demo/ksp_test.
 *
 *   DEMO_MODE=1 npx tsx prisma/seed-demo-banks.ts
 */
import { PrismaClient } from "@prisma/client";
import { DEMO_BANK_ACCOUNTS, DEMO_MAIN_BANK } from "../src/lib/banks";

export async function seedDemoBankAccounts(prisma: PrismaClient) {
  const main = await prisma.cashAccount.findUnique({ where: { code: "1101" } });
  if (main && main.kind === "BANK" && !main.bankName) {
    await prisma.cashAccount.update({ where: { code: "1101" }, data: { bankName: DEMO_MAIN_BANK, isSyariah: true } });
    await prisma.account.update({ where: { code: "1101" }, data: { name: `Bank ${DEMO_MAIN_BANK} - ${main.label}` } });
  }
  for (const b of DEMO_BANK_ACCOUNTS) {
    const name = `Bank ${b.bankName} - ${b.label}`;
    await prisma.account.upsert({
      where: { code: b.code },
      update: {},
      create: { code: b.code, name, category: "ASSET", normalBalance: "DEBIT" },
    });
    await prisma.cashAccount.upsert({
      where: { code: b.code },
      update: {},
      create: { code: b.code, label: b.label, kind: "BANK", bankName: b.bankName, accountNumber: null, isSyariah: b.isSyariah, isDefault: false, isActive: true },
    });
  }
  return DEMO_BANK_ACCOUNTS.length;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("prisma/seed-demo-banks.ts")) {
  const dbName = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname.slice(1).split("?")[0];
  if (process.env.DEMO_MODE !== "1" && dbName !== "ksp_test") {
    console.error("Hanya untuk DB demo (DEMO_MODE=1) atau ksp_test.");
    process.exit(1);
  }
  const prisma = new PrismaClient();
  seedDemoBankAccounts(prisma)
    .then((n) => console.log(`Rekening bank dummy: ${n} rekening + rekening utama (${dbName}).`))
    .finally(() => prisma.$disconnect());
}
