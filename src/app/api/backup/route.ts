import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { demoBlocked } from "@/lib/demo";

export async function GET() {
  const demo = demoBlocked("Unduh backup");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["ADMIN", "KETUA", "SEKRETARIS", "BENDAHARA", "PENGAWAS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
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

  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="Backup_KSP_Syariah_${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
