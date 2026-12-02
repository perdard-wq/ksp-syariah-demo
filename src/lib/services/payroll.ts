import { Prisma, PrismaClient } from "@prisma/client";
import { COA_CODES, postJournalEntry, type JournalLineInput } from "../accounting";
import { logAudit, notifyUser } from "../audit";
import type { SessionUser } from "../roles";
import { getSettingNumber } from "../settings";
import { resolveCashAccount } from "./cashAccounts";
import { badRequest, notFound } from "./errors";
import { getKspUnit } from "./ledger";
import { applyDueVoluntaryRequests } from "./voluntary";

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaClient;

export function getPeriodRange(period: string): { start: Date; end: Date } {
  const [y, m] = period.split("-").map(Number);
  return {
    start: new Date(y, m - 1, 1, 0, 0, 0, 0),
    end: new Date(y, m, 0, 23, 59, 59, 999),
  };
}

const memberSelect = {
  id: true,
  memberNumber: true,
  employeeId: true,
  fullName: true,
  department: true,
  employmentType: true,
  payrollGroup: true,
  position: { select: { code: true, name: true } },
} satisfies Prisma.MemberSelect;

export const batchInclude = {
  items: {
    include: { member: { select: memberSelect } },
    orderBy: { member: { memberNumber: "asc" } },
  },
} satisfies Prisma.PayrollBatchInclude;

export interface DeductionRow {
  memberId: string;
  member: Prisma.MemberGetPayload<{ select: typeof memberSelect }>;
  mandatorySavingAmount: number;
  voluntarySavingAmount: number;
  cashLoanAmount: number;
  goodsLoanAmount: number;
  adminFeeAmount: number;
  totalAmount: number;
}

/**
 * Hitung potongan gaji satu periode untuk semua anggota aktif:
 * simpanan wajib (sesuai jabatan) + simpanan sukarela rutin + cicilan jatuh tempo + admin barang bulan pertama.
 * Dipakai oleh draft payroll dan laporan "Daftar Potongan" (pratinjau untuk Kak Rae).
 */
export async function computeDeductionRows(db: Db, period: string): Promise<DeductionRow[]> {
  const { start, end } = getPeriodRange(period);
  const defaultMandatory = await getSettingNumber("defaultMandatorySaving", 150000);
  const members = await db.member.findMany({
    where: { status: "ACTIVE", joinDate: { lte: end } },
    select: {
      ...memberSelect,
      monthlyVoluntarySaving: true,
      position: { select: { code: true, name: true, mandatorySaving: true } },
      loans: {
        where: { status: "DICAIRKAN" },
        select: {
          type: true,
          adminFeeAmount: true,
          adminFeePaidAt: true,
          disbursedAt: true,
          installments: {
            where: { status: { in: ["PENDING", "PARTIAL"] }, dueDate: { gte: start, lte: end } },
            select: { amount: true, paidAmount: true },
          },
        },
      },
    },
    orderBy: { memberNumber: "asc" },
  });

  // Formulir sukarela yang disetujui tapi belum diterapkan (bulan mulai di masa depan) berlaku untuk periode >= bulan mulainya.
  const approved = await db.voluntarySavingRequest.findMany({
    where: { status: "DISETUJUI", appliedAt: null, effectivePeriod: { lte: period }, memberId: { in: members.map((m) => m.id) } },
    orderBy: [{ effectivePeriod: "asc" }, { reviewedAt: "asc" }],
    select: { memberId: true, monthlyAmount: true },
  });
  const voluntaryByMember = new Map(approved.map((a) => [a.memberId, a.monthlyAmount])); // yang terakhir menimpa

  return members.map((m) => {
    let cashLoanAmount = 0;
    let goodsLoanAmount = 0;
    let adminFeeAmount = 0;
    for (const loan of m.loans) {
      const due = loan.installments.reduce((s, i) => s + i.amount - i.paidAmount, 0);
      if (loan.type === "CASH") cashLoanAmount += due;
      else {
        goodsLoanAmount += due;
        if (loan.adminFeeAmount > 0 && !loan.adminFeePaidAt && loan.disbursedAt && loan.disbursedAt <= end) {
          adminFeeAmount += loan.adminFeeAmount;
        }
      }
    }
    const mandatorySavingAmount = m.position?.mandatorySaving ?? defaultMandatory;
    const voluntarySavingAmount = voluntaryByMember.get(m.id) ?? m.monthlyVoluntarySaving;
    return {
      memberId: m.id,
      member: { id: m.id, memberNumber: m.memberNumber, employeeId: m.employeeId, fullName: m.fullName, department: m.department, employmentType: m.employmentType, payrollGroup: m.payrollGroup, position: m.position ? { code: m.position.code, name: m.position.name } : null },
      mandatorySavingAmount,
      voluntarySavingAmount,
      cashLoanAmount,
      goodsLoanAmount,
      adminFeeAmount,
      totalAmount: mandatorySavingAmount + voluntarySavingAmount + cashLoanAmount + goodsLoanAmount + adminFeeAmount,
    };
  });
}

/** Susun (atau susun ulang) draft potongan payroll satu periode. */
export async function generatePayroll(tx: Tx, p: { actor: SessionUser; period: string; at?: Date }) {
  const existing = await tx.payrollBatch.findUnique({ where: { period: p.period } });
  if (existing?.status === "POSTED") throw badRequest(`Payroll periode ${p.period} sudah di-posting`);
  const cutoffDay = await getSettingNumber("payrollCutoffDay", 20);
  await applyDueVoluntaryRequests(tx, p.at ?? new Date());
  const rows = await computeDeductionRows(tx, p.period);

  if (existing) await tx.payrollBatch.delete({ where: { id: existing.id } });
  const batchTotal = rows.reduce((s, r) => s + r.totalAmount, 0);
  const created = await tx.payrollBatch.create({
    data: {
      period: p.period,
      cutoffDay,
      status: "DRAFT",
      totalAmount: batchTotal,
      createdAt: p.at ?? new Date(),
      items: {
        create: rows.map((r) => ({
          memberId: r.memberId,
          mandatorySavingAmount: r.mandatorySavingAmount,
          voluntarySavingAmount: r.voluntarySavingAmount,
          cashLoanAmount: r.cashLoanAmount,
          goodsLoanAmount: r.goodsLoanAmount,
          adminFeeAmount: r.adminFeeAmount,
          totalAmount: r.totalAmount,
          actualDeductedAmount: r.totalAmount,
          status: "INCLUDED",
        })),
      },
    },
    include: batchInclude,
  });

  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "GENERATE_PAYROLL",
    entityType: "PayrollBatch",
    entityId: created.id,
    details: { period: p.period, memberCount: rows.length, totalAmount: batchTotal },
  });
  return created;
}

async function depositSaving(tx: Tx, memberId: string, type: "WAJIB" | "SUKARELA", amount: number, description: string, period: string, actorId: string, at: Date) {
  const acc = await tx.savingAccount.findUnique({ where: { memberId_type: { memberId, type } } });
  if (!acc) throw new Error(`Rekening simpanan ${type} anggota ${memberId} tidak ditemukan`);
  await tx.savingAccount.update({ where: { id: acc.id }, data: { balance: acc.balance + amount } });
  await tx.savingTransaction.create({
    data: { savingAccountId: acc.id, direction: "DEPOSIT", amount, description, referenceNo: `PAYROLL-${period}`, recordedById: actorId, occurredAt: at },
  });
}

/**
 * Posting batch payroll. Urutan alokasi bila potongan aktual kurang:
 * 1) simpanan wajib  2) cicilan tertua (pribadi lalu barang)  3) admin barang  4) simpanan sukarela rutin.
 * Kelebihan potongan (jika ada) masuk Simpanan Sukarela.
 */
export async function postPayroll(tx: Tx, p: { actor: SessionUser; period: string; at?: Date; cashAccountCode?: string }) {
  const at = p.at ?? new Date();
  const cash = (await resolveCashAccount(tx, p.cashAccountCode)).code;
  const batch = await tx.payrollBatch.findUnique({ where: { period: p.period }, include: { items: true } });
  if (!batch) throw notFound("Batch payroll belum dibuat");
  if (batch.status === "POSTED") throw badRequest("Batch payroll sudah di-posting");

  const unit = await getKspUnit(tx);
  const { start, end } = getPeriodRange(p.period);
  const t = { kas: 0, wajib: 0, sukarela: 0, tunai: 0, barang: 0, margin: 0, admin: 0 };

  for (const item of batch.items) {
    if (item.status === "SKIPPED" || item.actualDeductedAmount <= 0) continue;
    let budget = item.actualDeductedAmount;
    t.kas += budget;

    // 1. Simpanan wajib
    const wajib = Math.min(budget, item.mandatorySavingAmount);
    budget -= wajib;
    if (wajib > 0) {
      t.wajib += wajib;
      await depositSaving(tx, item.memberId, "WAJIB", wajib, `Potongan Payroll Simpanan Wajib ${p.period}`, p.period, p.actor.id, at);
    }

    // 2. Cicilan
    const memberLoans = await tx.loan.findMany({
      where: { memberId: item.memberId, status: "DICAIRKAN" },
      include: {
        installments: {
          where: { status: { in: ["PENDING", "PARTIAL"] }, dueDate: { gte: start, lte: end } },
          orderBy: { installmentNo: "asc" },
        },
      },
      orderBy: [{ type: "asc" }, { disbursedAt: "asc" }],
    });
    for (const loan of memberLoans) {
      let remaining = loan.remainingPrincipal;
      let deferred = loan.deferredMarginRemaining;
      let touched = false;
      for (const inst of loan.installments) {
        if (budget <= 0) break;
        const pay = Math.min(budget, inst.amount - inst.paidAmount);
        if (pay <= 0) continue;
        budget -= pay;
        touched = true;
        const newPaid = inst.paidAmount + pay;
        const newStatus = newPaid >= inst.amount ? "PAID" : "PARTIAL";
        await tx.loanInstallment.update({
          where: { id: inst.id },
          data: { paidAmount: newPaid, status: newStatus, paidAt: at, payrollBatchId: batch.id },
        });
        if (inst.marginPortion > 0 && inst.amount > 0) {
          const before = Math.round((inst.marginPortion * inst.paidAmount) / inst.amount);
          const after = newStatus === "PAID" ? inst.marginPortion : Math.round((inst.marginPortion * newPaid) / inst.amount);
          const realized = Math.min(after - before, deferred);
          deferred -= realized;
          t.margin += realized;
        }
        if (loan.type === "CASH") t.tunai += pay;
        else t.barang += pay;
        remaining = Math.max(0, remaining - pay);
      }
      if (touched) {
        await tx.loan.update({
          where: { id: loan.id },
          data: { remainingPrincipal: remaining, deferredMarginRemaining: deferred, status: remaining === 0 ? "LUNAS" : "DICAIRKAN" },
        });
      }
    }

    // 3. Admin pinjaman barang (hanya jika tertutup penuh)
    if (item.adminFeeAmount > 0 && budget > 0) {
      const pending = await tx.loan.findMany({
        where: { memberId: item.memberId, type: "GOODS", status: { in: ["DICAIRKAN", "LUNAS"] }, adminFeePaidAt: null, adminFeeAmount: { gt: 0 }, disbursedAt: { lte: end } },
        orderBy: { disbursedAt: "asc" },
      });
      for (const l of pending) {
        if (budget < l.adminFeeAmount) break;
        budget -= l.adminFeeAmount;
        t.admin += l.adminFeeAmount;
        await tx.loan.update({ where: { id: l.id }, data: { adminFeePaidAt: at } });
      }
    }

    // 4. Sukarela rutin + kelebihan potongan
    if (budget > 0) {
      const planned = Math.min(budget, item.voluntarySavingAmount);
      const surplus = budget - planned;
      await depositSaving(
        tx,
        item.memberId,
        "SUKARELA",
        budget,
        surplus > 0 ? `Potongan Payroll Simpanan Sukarela ${p.period} (termasuk kelebihan potongan ${surplus.toLocaleString("id-ID")})` : `Potongan Payroll Simpanan Sukarela ${p.period}`,
        p.period,
        p.actor.id,
        at
      );
      t.sukarela += budget;
    }
  }

  if (t.kas > 0) {
    const lines: JournalLineInput[] = [
      { accountCode: cash, debit: t.kas },
      { accountCode: COA_CODES.SIMPANAN_WAJIB, credit: t.wajib },
      { accountCode: COA_CODES.SIMPANAN_SUKARELA, credit: t.sukarela },
      { accountCode: COA_CODES.PIUTANG_TUNAI, credit: t.tunai },
      { accountCode: COA_CODES.PIUTANG_MURABAHAH, credit: t.barang },
      { accountCode: COA_CODES.PENDAPATAN_JASA_PEMBIAYAAN, credit: t.admin }, // jasa pembiayaan yang dipotong gaji bulan pertama
    ];
    if (t.margin > 0) {
      lines.push(
        { accountCode: COA_CODES.MARGIN_TANGGUHAN, debit: t.margin },
        { accountCode: COA_CODES.PENDAPATAN_MARGIN_MURABAHAH, credit: t.margin }
      );
    }
    await postJournalEntry(tx, {
      businessUnitId: unit.id,
      date: at,
      description: `Posting Potongan Payroll Periode ${p.period}`,
      referenceType: "PAYROLL_POST",
      referenceId: batch.id,
      createdById: p.actor.id,
      lines,
    });
  }

  const updated = await tx.payrollBatch.update({
    where: { id: batch.id },
    data: { status: "POSTED", totalAmount: t.kas, postedById: p.actor.id, postedAt: at },
    include: batchInclude,
  });

  const users = await tx.user.findMany({
    where: { memberId: { in: batch.items.filter((i) => i.actualDeductedAmount > 0 && i.status !== "SKIPPED").map((i) => i.memberId) } },
    select: { id: true, memberId: true },
  });
  for (const u of users) {
    const item = batch.items.find((i) => i.memberId === u.memberId);
    if (item) {
      await notifyUser(tx, {
        userId: u.id,
        title: `Potongan Payroll ${p.period} Diposting`,
        message: `Potongan gaji Rp ${item.actualDeductedAmount.toLocaleString("id-ID")} telah dibukukan (simpanan & cicilan).`,
      });
    }
  }

  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "POST_PAYROLL",
    entityType: "PayrollBatch",
    entityId: batch.id,
    details: { period: p.period, ...t },
  });
  return updated;
}
