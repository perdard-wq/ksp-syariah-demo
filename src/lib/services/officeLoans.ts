import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { COA_CODES, postJournalEntry } from "../accounting";
import { logAudit } from "../audit";
import { addMonths } from "../format";
import { hasAnyRole, onBehalfNote, type SessionUser } from "../roles";
import { getSettingNumber } from "../settings";
import { resolveCashAccount } from "./cashAccounts";
import { badRequest, forbidden, notFound } from "./errors";
import { accountBalance, getKspUnit, notifyRoles } from "./ledger";

type Tx = Prisma.TransactionClient;
const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

/**
 * Pinjaman Kantor — dana koperasi dipinjam unit kerja untuk keperluan dinas.
 * Alur: diajukan (Sekretaris/Bendahara/Ketua) → disetujui (Ketua/Wakil) → dicairkan (Bendahara)
 *       → dibayar bebas kapan saja (nominal sukarela) sampai lunas, paling lambat jatuh tempo.
 * Tanpa biaya admin, tidak lewat potongan gaji, tidak masuk SHU.
 * Jurnal: cair D 1203 / K 1101; bayar D 1101 / K 1203.
 */
export async function createOfficeLoan(
  tx: Tx,
  p: { actor: SessionUser; officeUnit: string; purpose: string; responsibleName: string; responsiblePhone?: string; amount: number; tenorMonths: number; notes?: string; at?: Date }
) {
  if (!hasAnyRole(p.actor, ["SEKRETARIS", "BENDAHARA", "KETUA", "WAKIL_KETUA"])) throw forbidden("Hanya pengurus yang dapat mencatat pengajuan pinjaman kantor");
  const maxTenor = await getSettingNumber("maxOfficeTenorMonths", 12);
  if (p.amount <= 0) throw badRequest("Nominal harus lebih dari nol");
  if (p.tenorMonths < 1 || p.tenorMonths > maxTenor) throw badRequest(`Jangka waktu pinjaman kantor 1–${maxTenor} bulan`);
  const at = p.at ?? new Date();
  const ym = `${at.getFullYear()}${String(at.getMonth() + 1).padStart(2, "0")}`;
  const loan = await tx.officeLoan.create({
    data: {
      loanNumber: `PK-${ym}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      officeUnit: p.officeUnit.trim(),
      purpose: p.purpose.trim(),
      responsibleName: p.responsibleName.trim(),
      responsiblePhone: p.responsiblePhone?.trim() || null,
      principalAmount: p.amount,
      remainingAmount: p.amount,
      tenorMonths: p.tenorMonths,
      notes: p.notes?.trim() || null,
      appliedAt: at,
      appliedById: p.actor.id,
    },
  });
  await logAudit(tx, { userId: p.actor.id, role: p.actor.roles.join(","), action: "APPLY_OFFICE_LOAN", entityType: "OfficeLoan", entityId: loan.id, details: { loanNumber: loan.loanNumber, officeUnit: loan.officeUnit, amount: p.amount } });
  await notifyRoles(tx, ["KETUA", "WAKIL_KETUA"], `Pinjaman Kantor ${loan.loanNumber}`, `${loan.officeUnit} mengajukan ${rp(p.amount)} untuk ${loan.purpose}. Menunggu persetujuan.`, p.actor.id);
  return loan;
}

export type OfficeLoanAction = "APPROVE" | "REJECT" | "DISBURSE" | "PAY";

export async function transitionOfficeLoan(
  tx: Tx,
  p: { actor: SessionUser; id: string; action: OfficeLoanAction; amount?: number; note?: string; rejectionReason?: string; transferRef?: string; at?: Date; cashAccountCode?: string }
) {
  const at = p.at ?? new Date();
  const cash = (await resolveCashAccount(tx, p.cashAccountCode)).code;
  const loan = await tx.officeLoan.findUnique({ where: { id: p.id } });
  if (!loan) throw notFound("Pinjaman kantor tidak ditemukan");
  const audit = (action: string, details: Record<string, unknown>, kuasa?: string | null) =>
    logAudit(tx, { userId: p.actor.id, role: p.actor.roles.join(","), action, entityType: "OfficeLoan", entityId: loan.id, details: { loanNumber: loan.loanNumber, ...details, ...(kuasa ? { kuasa } : {}) } });

  if (p.action === "APPROVE" || p.action === "REJECT") {
    if (!hasAnyRole(p.actor, ["KETUA", "WAKIL_KETUA"])) throw forbidden("Hanya Ketua/Wakil Ketua yang dapat menyetujui atau menolak pinjaman kantor");
    if (loan.status !== "DIAJUKAN") throw badRequest("Status harus DIAJUKAN");
    if (loan.appliedById === p.actor.id) throw forbidden("Konflik kepentingan: pengaju tidak boleh menyetujui pengajuannya sendiri");
    if (p.action === "APPROVE") {
      const kuasa = onBehalfNote(p.actor, ["KETUA", "WAKIL_KETUA"]);
      const res = await tx.officeLoan.update({ where: { id: loan.id }, data: { status: "DISETUJUI", approvedById: p.actor.id, approvedAt: at, approvedOnBehalf: kuasa } });
      await notifyRoles(tx, ["BENDAHARA"], `Pinjaman Kantor ${loan.loanNumber} Disetujui`, `${loan.officeUnit} ${rp(loan.principalAmount)} siap dicairkan.`);
      await audit("APPROVE_OFFICE_LOAN", {}, kuasa);
      return res;
    }
    const reason = p.rejectionReason?.trim() || "Ditolak pengurus";
    const res = await tx.officeLoan.update({ where: { id: loan.id }, data: { status: "DITOLAK", rejectionReason: reason } });
    await audit("REJECT_OFFICE_LOAN", { reason }, onBehalfNote(p.actor, ["KETUA", "WAKIL_KETUA"]));
    return res;
  }

  if (!hasAnyRole(p.actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat mencatat pencairan/pembayaran pinjaman kantor");
  const unit = await getKspUnit(tx);

  if (p.action === "DISBURSE") {
    if (loan.status !== "DISETUJUI") throw badRequest("Status harus DISETUJUI sebelum dicairkan");
    if (loan.approvedById === p.actor.id) throw forbidden("Pemisahan tugas: penyetuju tidak boleh mencairkan pinjaman kantor yang sama");
    const kuasa = onBehalfNote(p.actor, ["BENDAHARA"]);
    const available = await accountBalance(tx, cash);
    if (loan.principalAmount > available) {
      throw badRequest(`Kas pada rekening yang dipilih tidak mencukupi (tersedia Rp ${available.toLocaleString("id-ID")})`);
    }
    const dueDate = addMonths(at, loan.tenorMonths);
    const res = await tx.officeLoan.update({
      where: { id: loan.id },
      data: { status: "DICAIRKAN", disbursedById: p.actor.id, disbursedAt: at, disbursedOnBehalf: kuasa, dueDate, transferRef: p.transferRef?.trim() || null },
    });
    await postJournalEntry(tx, {
      businessUnitId: unit.id,
      date: at,
      description: `Pencairan Pinjaman Kantor ${loan.loanNumber} — ${loan.officeUnit} (${loan.purpose})`,
      referenceType: "OFFICE_LOAN_DISBURSE",
      referenceId: loan.id,
      createdById: p.actor.id,
      lines: [
        { accountCode: COA_CODES.PIUTANG_KANTOR, debit: loan.principalAmount },
        { accountCode: cash, credit: loan.principalAmount },
      ],
    });
    await audit("DISBURSE_OFFICE_LOAN", { amount: loan.principalAmount, dueDate }, kuasa);
    return res;
  }

  // PAY — pembayaran bebas (nominal sukarela)
  if (loan.status !== "DICAIRKAN") throw badRequest("Pinjaman kantor tidak dalam status aktif");
  const amount = Math.round(p.amount ?? 0);
  if (amount <= 0) throw badRequest("Nominal pembayaran harus lebih dari nol");
  if (amount > loan.remainingAmount) throw badRequest(`Nominal melebihi sisa pinjaman ${rp(loan.remainingAmount)}`);
  const payment = await tx.officeLoanPayment.create({
    data: { officeLoanId: loan.id, amount, paidAt: at, note: p.note?.trim() || null, recordedById: p.actor.id },
  });
  const remaining = loan.remainingAmount - amount;
  const res = await tx.officeLoan.update({
    where: { id: loan.id },
    data: { remainingAmount: remaining, ...(remaining === 0 ? { status: "LUNAS", settledAt: at } : {}) },
  });
  await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `Pembayaran Pinjaman Kantor ${loan.loanNumber} — ${loan.officeUnit}${remaining === 0 ? " (LUNAS)" : ""}`,
    referenceType: "OFFICE_LOAN_PAY",
    referenceId: payment.id,
    createdById: p.actor.id,
    lines: [
      { accountCode: cash, debit: amount },
      { accountCode: COA_CODES.PIUTANG_KANTOR, credit: amount },
    ],
  });
  await audit("PAY_OFFICE_LOAN", { amount, remaining });
  return res;
}
