import { Prisma, PrismaClient } from "@prisma/client";
import { COA_CODES, postJournalEntry, type JournalLineInput } from "../accounting";
import { logAudit } from "../audit";
import type { SessionUser } from "../roles";
import { resolveCashAccount } from "./cashAccounts";
import { badRequest, notFound } from "./errors";
import { getKspUnit, SAVING_COA, type SavingType } from "./ledger";
import { closeOutstandingLoan } from "./loans";
import { IN_PROCESS_STATUSES } from "./plafon";

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaClient;

import { EXIT_REASON_INFO, type ExitReason } from "../memberStatus";
export type { ExitReason } from "../memberStatus";
export const EXIT_REASONS = Object.fromEntries(Object.entries(EXIT_REASON_INFO).map(([k, v]) => [k, v.long])) as Record<ExitReason, string>;

export interface ExitPreview {
  member: { id: string; memberNumber: string; fullName: string; status: string };
  savings: Array<{ type: string; balance: number }>;
  totalSaving: number;
  loans: Array<{ id: string; loanNumber: string; type: string; remaining: number; pendingAdmin: number }>;
  totalDebt: number;
  inProcessLoans: Array<{ loanNumber: string; status: string }>;
  netPayout: number;
  canProcess: boolean;
  blockReason: string | null;
}

/** Hitung pencairan simpanan pegawai keluar: semua simpanan dikurangi sisa pinjaman. */
export async function previewExit(db: Db, memberId: string): Promise<ExitPreview> {
  const m = await db.member.findUnique({
    where: { id: memberId },
    include: { savingAccounts: true, loans: { where: { status: { in: [...IN_PROCESS_STATUSES, "DICAIRKAN"] } } } },
  });
  if (!m) throw notFound("Anggota tidak ditemukan");
  const order = ["POKOK", "WAJIB", "SUKARELA"];
  const savings = [...m.savingAccounts].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type)).map((a) => ({ type: a.type, balance: a.balance }));
  const totalSaving = savings.reduce((s, a) => s + a.balance, 0);
  const loans = m.loans
    .filter((l) => l.status === "DICAIRKAN")
    .map((l) => ({
      id: l.id,
      loanNumber: l.loanNumber,
      type: l.type,
      remaining: l.remainingPrincipal,
      pendingAdmin: l.adminFeeAmount > 0 && !l.adminFeePaidAt ? l.adminFeeAmount : 0,
    }));
  const totalDebt = loans.reduce((s, l) => s + l.remaining + l.pendingAdmin, 0);
  let blockReason: string | null = null;
  if (m.status === "INACTIVE") blockReason = "Anggota sudah berstatus keluar";
  else if (totalSaving < totalDebt) {
    blockReason = `Simpanan Rp ${totalSaving.toLocaleString("id-ID")} kurang dari sisa kewajiban Rp ${totalDebt.toLocaleString("id-ID")}. Lunasi selisih Rp ${(totalDebt - totalSaving).toLocaleString("id-ID")} terlebih dahulu (menu Workflow: Bayar Angsuran / Lunasi Penuh).`;
  }
  return {
    member: { id: m.id, memberNumber: m.memberNumber, fullName: m.fullName, status: m.status },
    savings,
    totalSaving,
    loans,
    totalDebt,
    inProcessLoans: m.loans.filter((l) => IN_PROCESS_STATUSES.includes(l.status)).map((l) => ({ loanNumber: l.loanNumber, status: l.status })),
    netPayout: totalSaving - totalDebt,
    canProcess: blockReason === null,
    blockReason,
  };
}

/**
 * Proses pegawai keluar (pindah/pensiun): seluruh simpanan dicairkan, dipotong dulu untuk melunasi
 * sisa pinjaman, sisanya dibayarkan. Status anggota menjadi INACTIVE dan akun login dinonaktifkan.
 */
export async function processExit(tx: Tx, p: { actor: SessionUser; memberId: string; reason: ExitReason; note?: string; at?: Date; cashAccountCode?: string }) {
  const at = p.at ?? new Date();
  const cash = (await resolveCashAccount(tx, p.cashAccountCode)).code;
  const info = EXIT_REASON_INFO[p.reason];
  if (!info) throw badRequest("Alasan keluar tidak dikenal");
  if (info.noteRequired && (p.note?.trim().length ?? 0) < 3) throw badRequest(`Keterangan wajib diisi untuk alasan "${info.label}" — ${info.hint}`);
  const preview = await previewExit(tx, p.memberId);
  if (!preview.canProcess) throw badRequest(preview.blockReason!);

  const unit = await getKspUnit(tx);
  const lines: JournalLineInput[] = [];
  const reasonLabel = EXIT_REASONS[p.reason];

  // 1. Simpanan dicairkan seluruhnya
  const accounts = await tx.savingAccount.findMany({ where: { memberId: p.memberId } });
  for (const acc of accounts) {
    if (acc.balance <= 0) continue;
    lines.push({ accountCode: SAVING_COA[acc.type as SavingType], debit: acc.balance, memberId: p.memberId });
    await tx.savingTransaction.create({
      data: {
        savingAccountId: acc.id,
        direction: "WITHDRAW",
        amount: acc.balance,
        description: `Pencairan seluruh simpanan — ${reasonLabel}`,
        referenceNo: `KELUAR-${p.reason}`,
        recordedById: p.actor.id,
        occurredAt: at,
      },
    });
    await tx.savingAccount.update({ where: { id: acc.id }, data: { balance: 0 } });
  }

  // 2. Lunasi pinjaman berjalan dari simpanan
  for (const l of preview.loans) {
    const loan = await tx.loan.findUniqueOrThrow({ where: { id: l.id } });
    const closed = await closeOutstandingLoan(tx, loan, at, true);
    lines.push(...closed.lines);
  }

  // 3. Sisanya dibayarkan ke pegawai
  if (preview.netPayout > 0) lines.push({ accountCode: cash, credit: preview.netPayout, memberId: p.memberId });

  await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `Pencairan simpanan anggota keluar (${info.label}) — ${preview.member.memberNumber} ${preview.member.fullName}${p.reason === "MENINGGAL" ? " (dibayarkan kepada ahli waris)" : ""}`,
    referenceType: "MEMBER_EXIT",
    referenceId: p.memberId,
    createdById: p.actor.id,
    lines,
  });

  // 4. Batalkan pengajuan yang masih diproses & hapus dari draft payroll
  await tx.loan.updateMany({
    where: { memberId: p.memberId, status: { in: IN_PROCESS_STATUSES } },
    data: { status: "DITOLAK", rejectionReason: `Anggota keluar (${reasonLabel})` },
  });
  const draftItems = await tx.payrollDeductionItem.findMany({ where: { memberId: p.memberId, batch: { status: "DRAFT" } } });
  for (const it of draftItems) {
    await tx.payrollDeductionItem.delete({ where: { id: it.id } });
    const agg = await tx.payrollDeductionItem.aggregate({ where: { batchId: it.batchId }, _sum: { actualDeductedAmount: true } });
    await tx.payrollBatch.update({ where: { id: it.batchId }, data: { totalAmount: agg._sum.actualDeductedAmount ?? 0 } });
  }

  // 5. Status anggota & akun login
  await tx.member.update({
    where: { id: p.memberId },
    data: { status: "INACTIVE", exitDate: at, exitReason: p.reason, exitNote: p.note?.trim().slice(0, 300) || null, monthlyVoluntarySaving: 0 },
  });
  await tx.user.updateMany({ where: { memberId: p.memberId }, data: { isActive: false } });

  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "MEMBER_EXIT",
    entityType: "Member",
    entityId: p.memberId,
    details: { reason: p.reason, note: p.note, totalSaving: preview.totalSaving, totalDebt: preview.totalDebt, netPayout: preview.netPayout },
  });
  return preview;
}
