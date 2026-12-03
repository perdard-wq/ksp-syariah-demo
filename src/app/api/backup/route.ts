import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasOwnRole } from "@/lib/auth";
import { demoBlocked } from "@/lib/demo";
import { backupKey, encryptBackup } from "@/lib/backupCrypto";

export async function GET() {
  const demo = demoBlocked("Unduh backup");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!hasOwnRole(user, ["ADMIN", "KETUA"])) { // jabatan sendiri, bukan dari kuasa
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // Unduhan selalu terenkripsi (UU PDP): tanpa BACKUP_KEY di server, unduhan ditolak
  const key = backupKey();
  if (!key) return NextResponse.json({ error: "BACKUP_KEY belum diatur di .env server; unduhan backup dinonaktifkan" }, { status: 400 });
  // Unduhan berisi data pribadi seluruh anggota → selalu dicatat di audit trail
  await prisma.auditLog.create({ data: { userId: user!.id, role: user!.roles.join(","), action: "DOWNLOAD_BACKUP_JSON", entityType: "Backup" } });

  const [
    businessUnits,
    settings,
    members,
    savingAccounts,
    loans,
    installments,
    payrollBatches,
    cashTransactions,
    accounts,
    journalEntries,
    savingTransactions,
    shuDistributions,
  ] = await Promise.all([
    prisma.businessUnit.findMany(),
    prisma.cooperativeSetting.findMany(),
    prisma.member.findMany(),
    prisma.savingAccount.findMany(),
    prisma.loan.findMany(),
    prisma.loanInstallment.findMany(),
    prisma.payrollBatch.findMany({ include: { items: true } }),
    prisma.cashTransaction.findMany(),
    prisma.account.findMany(),
    prisma.journalEntry.findMany({ include: { lines: true } }),
    prisma.savingTransaction.findMany(),
    prisma.shuDistribution.findMany({ include: { shares: true } }),
  ]);
  const officeLoans = await prisma.officeLoan.findMany({ include: { payments: true } });
  const positions = await prisma.positionGrade.findMany();

  const payload = {
    exportedAt: new Date().toISOString(),
    businessUnits,
    settings,
    members,
    savingAccounts,
    loans,
    installments,
    payrollBatches,
    cashTransactions,
    accounts,
    journalEntries,
    savingTransactions,
    shuDistributions,
    officeLoans,
    positions,
    note: "Backup JSON ini untuk arsip/inspeksi. Untuk restore penuh gunakan pg_dump (scripts/backup-db.*).",
  };

  const enc = encryptBackup(Buffer.from(JSON.stringify(payload, null, 2), "utf8"), key);
  return new NextResponse(new Uint8Array(enc), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="Backup_KSP_Syariah_${new Date().toISOString().slice(0, 10)}.json.enc"`,
      "Cache-Control": "no-store",
    },
  });
}
