import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { COA_CODES, postJournalEntry, type JournalLineInput } from "../accounting";
import { logAudit, notifyUser } from "../audit";
import { addMonths, computeFirstDueDate, generateInstallmentAmounts } from "../format";
import { hasAnyRole, onBehalfNote, type SessionUser } from "../roles";
import { getSettingNumber } from "../settings";
import { normalizeProductUrl, productUrlHost } from "../url";
import { resolveCashAccount } from "./cashAccounts";
import { badRequest, forbidden, notFound } from "./errors";
import { accountBalance, getKspUnit, notifyRoles } from "./ledger";
import { getLoanEligibility } from "./plafon";

type Tx = Prisma.TransactionClient;

function makeLoanNumber(prefix: "PT" | "PB", at: Date) {
  const ym = `${at.getFullYear()}${String(at.getMonth() + 1).padStart(2, "0")}`;
  return `${prefix}-${ym}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const pct = (amount: number, percent: number) => Math.round((amount * percent) / 100);

export interface ApplyLoanInput {
  actor: SessionUser;
  type: "CASH" | "GOODS";
  memberId?: string;
  amount: number; // Pribadi: nominal pinjaman. Barang: harga barang.
  tenorMonths: number;
  goodsName?: string;
  productUrl?: string;
  downPayment?: number;
  notes?: string;
  at?: Date;
}

/**
 * Pengajuan pinjaman.
 * Pinjaman (uang) : admin 2% dipotong saat cair; dana diterima = nominal − admin − pelunasan pinjaman lama (SOP Pasal 6.6).
 * Pembiayaan (barang dibelikan koperasi): kewajiban = nilai pembiayaan (harga − DP) + sisa pembiayaan lama, dicicil rata.
 *   Jasa 5% dari nilai pembiayaan dibayar SEKALI saat proses pembiayaan, TIDAK ditambahkan ke utang (SOP Pasal 6.4 & 6.7).
 */
export async function applyLoan(tx: Tx, d: ApplyLoanInput) {
  const at = d.at ?? new Date();
  const targetMemberId =
    d.memberId && hasAnyRole(d.actor, ["SEKRETARIS", "BENDAHARA"]) ? d.memberId : d.actor.memberId;
  if (!targetMemberId) throw badRequest("Akun Anda belum terhubung dengan data anggota");
  if (d.amount <= 0) throw badRequest("Nominal harus lebih dari nol");

  const member = await tx.member.findUnique({ where: { id: targetMemberId } });
  if (!member) throw notFound("Anggota tidak ditemukan");
  const elig = await getLoanEligibility(tx, targetMemberId, at);
  const rule = elig[d.type];
  if (rule.mode === "BLOCKED") throw badRequest(rule.reason ?? "Pengajuan tidak diizinkan");
  if (d.tenorMonths < 1 || d.tenorMonths > rule.maxTenor) {
    throw badRequest(
      `Tenor maksimal ${rule.maxTenor} bulan${member.contractEndDate ? " (dibatasi sisa masa kerja/kontrak)" : ""}`
    );
  }

  const unit = await getKspUnit(tx);
  const payoffEstimate = rule.renewal?.remaining ?? 0;
  const renewsLoanId = rule.renewal?.loanId ?? null;

  if (d.type === "CASH") {
    if (rule.maxAmount !== null && d.amount > rule.maxAmount) {
      const p = elig.plafon;
      throw badRequest(
        `Melebihi batas pinjaman ${rp(rule.maxAmount)} (SOP: ${p.group === "ASN" ? "ASN" : "PPNPN/outsourcing"} maks ${rp(p.maxNominalPlafon)}` +
          `${p.savingMultiplier > 0 ? `, dibatasi ${p.savingMultiplier}x simpanan` : ""}` +
          `${rule.mode === "NEW" && p.outstandingPrincipal + p.inProcessPrincipal > 0 ? `, dikurangi pinjaman berjalan ${rp(p.outstandingPrincipal + p.inProcessPrincipal)}` : ""})`
      );
    }
    const adminFeeAmount = pct(d.amount, rule.adminPercent);
    const received = d.amount - adminFeeAmount - payoffEstimate;
    if (received <= 0) {
      throw badRequest(
        `Nominal terlalu kecil: setelah admin ${rp(adminFeeAmount)} dan pelunasan pinjaman lama ${rp(payoffEstimate)} tidak ada dana yang diterima`
      );
    }
    const loanNumber = makeLoanNumber("PT", at);
    const loan = await tx.loan.create({
      data: {
        loanNumber,
        businessUnitId: unit.id,
        memberId: targetMemberId,
        type: "CASH",
        principalAmount: d.amount,
        remainingPrincipal: d.amount,
        adminFeePercent: rule.adminPercent,
        adminFeeAmount,
        disbursedAmount: received,
        payoffAmount: payoffEstimate,
        renewsLoanId,
        tenorMonths: d.tenorMonths,
        status: "DIAJUKAN",
        notes: d.notes,
        appliedAt: at,
      },
    });
    await logAudit(tx, {
      userId: d.actor.id,
      role: d.actor.roles.join(","),
      action: renewsLoanId ? "APPLY_CASH_LOAN_RENEWAL" : "APPLY_CASH_LOAN",
      entityType: "Loan",
      entityId: loan.id,
      details: { loanNumber, amount: d.amount, tenorMonths: d.tenorMonths, adminFeeAmount, renews: rule.renewal?.loanNumber },
    });
    await notifyRoles(
      tx,
      ["VERIFIKATUR"],
      `Pengajuan Baru ${loanNumber}`,
      `${member.fullName} mengajukan pinjaman ${rp(d.amount)}${renewsLoanId ? ` (pembaruan ${rule.renewal!.loanNumber})` : ""}.`
    );
    return loan;
  }

  // GOODS
  if (!d.goodsName || d.goodsName.trim().length < 2) throw badRequest("Nama/spesifikasi barang wajib diisi");
  let productUrl: string | null = null;
  if (d.productUrl && d.productUrl.trim()) {
    productUrl = normalizeProductUrl(d.productUrl);
    if (!productUrl) throw badRequest("Tautan barang tidak valid (harus diawali http:// atau https://)");
  }
  const dp = d.downPayment ?? 0;
  if (dp < 0 || dp >= d.amount) throw badRequest("Uang muka harus lebih kecil dari harga barang");
  const financed = d.amount - dp;
  if (rule.maxAmount !== null && financed > rule.maxAmount) {
    throw badRequest(`Melebihi batas pembiayaan ${rp(rule.maxAmount)} (SOP Pasal 4: ${elig.plafon.group === "ASN" ? "ASN maks Rp20 juta" : "PPNPN/outsourcing maks Rp10 juta"})`);
  }

  // SOP Pasal 6.7: jasa 5% dari nilai pembiayaan, dibayar sekali (tidak menambah utang)
  const adminFeeAmount = pct(financed, rule.adminPercent);
  const principal = financed + payoffEstimate;
  const loanNumber = makeLoanNumber("PB", at);
  const loan = await tx.loan.create({
    data: {
      loanNumber,
      businessUnitId: unit.id,
      memberId: targetMemberId,
      type: "GOODS",
      goodsName: d.goodsName.trim(),
      productUrl,
      goodsPrice: d.amount,
      marginPercent: 0,
      marginAmount: 0,
      deferredMarginRemaining: 0,
      downPayment: dp,
      principalAmount: principal,
      remainingPrincipal: principal,
      disbursedAmount: d.amount - dp,
      adminFeePercent: rule.adminPercent,
      adminFeeAmount,
      payoffAmount: payoffEstimate,
      renewsLoanId,
      tenorMonths: d.tenorMonths,
      status: "DIAJUKAN",
      notes: d.notes,
      appliedAt: at,
    },
  });
  await logAudit(tx, {
    userId: d.actor.id,
    role: d.actor.roles.join(","),
    action: renewsLoanId ? "APPLY_GOODS_LOAN_RENEWAL" : "APPLY_GOODS_LOAN",
    entityType: "Loan",
    entityId: loan.id,
    details: { loanNumber, goodsName: d.goodsName, goodsPrice: d.amount, adminFeeAmount, productUrl, renews: rule.renewal?.loanNumber },
  });
  await notifyRoles(
    tx,
    ["VERIFIKATUR"],
    `Pengajuan Baru ${loanNumber}`,
    `${member.fullName} mengajukan pembiayaan ${d.goodsName} (${rp(d.amount)})${renewsLoanId ? ` (pembaruan ${rule.renewal!.loanNumber})` : ""}.`
  );
  return loan;
}

export type LoanAction = "VERIFY" | "APPROVE" | "REJECT" | "DISBURSE" | "EARLY_PAYOFF" | "PAY_INSTALLMENT";

export interface TransitionInput {
  actor: SessionUser;
  loanId: string;
  action: LoanAction;
  rejectionReason?: string;
  transferRef?: string;
  supplierName?: string;
  purchaseReceiptNo?: string;
  paymentMethod?: "TUNAI" | "TRANSFER";
  /** VERIFY: pengesahan Subkoordinator Keuangan/Bendahara kantor bahwa sisa penghasilan mencukupi (SOP 3.9 & 5.4) */
  incomeConfirmed?: boolean;
  verificationNote?: string;
  /** DISBURSE pembiayaan: jasa diterima saat pencairan (TUNAI) atau dipotong gaji bulan pertama */
  serviceFeeMethod?: "TUNAI" | "POTONG_GAJI";
  /** rekening kas/bank untuk pencairan / penerimaan (default: rekening utama) */
  cashAccountCode?: string;
  at?: Date;
}

/** Jumlah yang harus dibayar untuk melunasi sekarang: sisa pokok + admin barang 5% yang belum terpotong. */
export function payoffQuote(loan: { type: string; remainingPrincipal: number; adminFeeAmount: number; adminFeePaidAt: Date | string | null }) {
  const pendingAdmin = loan.type === "GOODS" && loan.adminFeeAmount > 0 && !loan.adminFeePaidAt ? loan.adminFeeAmount : 0;
  return { remaining: loan.remainingPrincipal, pendingAdmin, total: loan.remainingPrincipal + pendingAdmin };
}

/**
 * Rekap payroll DRAFT yang sudah memuat cicilan anggota ini menjadi usang setelah pelunasan / bayar langsung.
 * Tandai agar Bendahara menghitung ulang sebelum daftar potongan dikirim ke bagian penggajian.
 */
async function markPayrollStale(tx: Tx, memberId: string, note: string) {
  const items = await tx.payrollDeductionItem.findMany({
    where: {
      memberId,
      batch: { status: "DRAFT" },
      OR: [{ cashLoanAmount: { gt: 0 } }, { goodsLoanAmount: { gt: 0 } }, { adminFeeAmount: { gt: 0 } }],
    },
    select: { batch: { select: { id: true, recalcNote: true } } },
  });
  for (const { batch } of items) {
    await tx.payrollBatch.update({
      where: { id: batch.id },
      data: { needsRecalc: true, recalcNote: [batch.recalcNote, note].filter(Boolean).join("; ").slice(-1000) },
    });
  }
}

/** Anggota mengajukan (atau membatalkan) pelunasan dipercepat dari Portal Anggota. */
export async function requestPayoff(tx: Tx, p: { actor: SessionUser; loanId: string; note?: string; cancel?: boolean }) {
  const loan = await tx.loan.findUnique({ where: { id: p.loanId }, include: { member: true } });
  if (!loan || !p.actor.memberId || loan.memberId !== p.actor.memberId) throw notFound("Pinjaman tidak ditemukan");
  if (loan.status !== "DICAIRKAN" || loan.remainingPrincipal <= 0) throw badRequest("Pinjaman tidak dalam status aktif");
  const quote = payoffQuote(loan);
  if (p.cancel) {
    if (!loan.payoffRequestedAt) throw badRequest("Tidak ada pengajuan pelunasan");
    const res = await tx.loan.update({ where: { id: loan.id }, data: { payoffRequestedAt: null, payoffRequestNote: null } });
    await logAudit(tx, { userId: p.actor.id, role: p.actor.roles.join(","), action: "CANCEL_PAYOFF_REQUEST", entityType: "Loan", entityId: loan.id, details: { loanNumber: loan.loanNumber } });
    return { loan: res, quote };
  }
  if (loan.payoffRequestedAt) throw badRequest("Pelunasan sudah diajukan, menunggu Bendahara");
  const note = p.note?.trim().slice(0, 300) || null;
  const res = await tx.loan.update({ where: { id: loan.id }, data: { payoffRequestedAt: new Date(), payoffRequestNote: note } });
  await logAudit(tx, { userId: p.actor.id, role: p.actor.roles.join(","), action: "REQUEST_PAYOFF", entityType: "Loan", entityId: loan.id, details: { loanNumber: loan.loanNumber, quote: quote.total } });
  await notifyRoles(
    tx,
    ["BENDAHARA"],
    `Pengajuan Pelunasan ${loan.loanNumber}`,
    `${loan.member.fullName} ingin melunasi ${loan.loanNumber} sebesar ${rp(quote.total)}${note ? ` (${note})` : ""}. Catat di Workflow Pinjaman setelah dana diterima.`
  );
  return { loan: res, quote };
}

/**
 * Tutup pinjaman yang masih berjalan (pelunasan oleh pembaruan / pencairan simpanan saat keluar):
 * batalkan cicilan tersisa, akui sisa margin tangguhan (skema lama), dan kembalikan baris jurnal yang diperlukan.
 */
export async function closeOutstandingLoan(
  tx: Tx,
  loan: { id: string; memberId: string; type: string; remainingPrincipal: number; deferredMarginRemaining: number; adminFeeAmount: number; adminFeePaidAt: Date | null },
  at: Date,
  collectPendingAdmin: boolean
): Promise<{ lines: JournalLineInput[]; settled: number }> {
  const ref = { memberId: loan.memberId, loanId: loan.id };
  const lines: JournalLineInput[] = [];
  let settled = 0;
  if (loan.remainingPrincipal > 0) {
    lines.push({ accountCode: loan.type === "CASH" ? COA_CODES.PIUTANG_TUNAI : COA_CODES.PIUTANG_MURABAHAH, credit: loan.remainingPrincipal, ...ref });
    settled += loan.remainingPrincipal;
  }
  if (loan.deferredMarginRemaining > 0) {
    lines.push(
      { accountCode: COA_CODES.MARGIN_TANGGUHAN, debit: loan.deferredMarginRemaining, ...ref },
      { accountCode: COA_CODES.PENDAPATAN_MARGIN_MURABAHAH, credit: loan.deferredMarginRemaining, ...ref }
    );
  }
  const pendingAdmin = collectPendingAdmin && loan.adminFeeAmount > 0 && !loan.adminFeePaidAt ? loan.adminFeeAmount : 0;
  if (pendingAdmin > 0) {
    lines.push({ accountCode: loan.type === "GOODS" ? COA_CODES.PENDAPATAN_JASA_PEMBIAYAAN : COA_CODES.PENDAPATAN_ADMIN, credit: pendingAdmin, ...ref });
    settled += pendingAdmin;
  }
  await tx.loanInstallment.updateMany({
    where: { loanId: loan.id, status: { in: ["PENDING", "PARTIAL"] } },
    data: { status: "CANCELLED" },
  });
  await tx.loan.update({
    where: { id: loan.id },
    data: {
      status: "LUNAS",
      remainingPrincipal: 0,
      deferredMarginRemaining: 0,
      ...(pendingAdmin > 0 ? { adminFeePaidAt: at } : {}),
    },
  });
  return { lines, settled };
}

export async function transitionLoan(tx: Tx, p: TransitionInput) {
  const { actor, action } = p;
  const at = p.at ?? new Date();
  const loan = await tx.loan.findUnique({
    where: { id: p.loanId },
    include: { member: { include: { user: true } }, installments: { orderBy: { installmentNo: "asc" } } },
  });
  if (!loan) throw notFound("Pinjaman tidak ditemukan");
  const cash = (await resolveCashAccount(tx, p.cashAccountCode)).code;

  if (loan.memberId === actor.memberId) {
    throw forbidden("Konflik kepentingan: Anda tidak dapat memproses pengajuan pinjaman milik sendiri");
  }

  const audit = (act: string, details: Record<string, unknown>, kuasa?: string | null) =>
    logAudit(tx, { userId: actor.id, role: actor.roles.join(","), action: act, entityType: "Loan", entityId: loan.id, details: kuasa ? { ...details, kuasa } : details });
  // Pemisahan tugas: satu orang hanya boleh mengerjakan SATU tahap (verifikasi / persetujuan / pencairan) pada pinjaman yang sama,
  // termasuk bila kewenangannya diperoleh melalui kuasa.
  const stepsBy = (uid: string) => [loan.verifiedById === uid && "verifikasi", loan.approvedById === uid && "persetujuan", loan.disbursedById === uid && "pencairan"].filter(Boolean);
  const notifyMember = async (title: string, message: string) => {
    if (loan.member.user) await notifyUser(tx, { userId: loan.member.user.id, title, message });
  };
  const typeLabel = loan.type === "CASH" ? "pinjaman" : "pembiayaan";

  if (action === "VERIFY") {
    if (!hasAnyRole(actor, ["VERIFIKATUR"])) throw forbidden("Hanya Verifikatur yang dapat memverifikasi pengajuan");
    if (loan.status !== "DIAJUKAN") throw badRequest("Status pinjaman harus DIAJUKAN");
    // SOP Pasal 3.9 & 5.4: formulir harus sudah disahkan Subkoordinator Keuangan/Bendahara KANTOR (pejabat kantor, bukan pengurus
    // koperasi) yang menghitung sisa penghasilan dikurangi cicilan. Verifikatur koperasi memastikan pengesahan itu sudah ada.
    if (!p.incomeConfirmed) throw badRequest("Konfirmasi wajib: formulir sudah disahkan Subkoordinator Keuangan/Bendahara kantor (sisa penghasilan setelah dikurangi cicilan mencukupi)");
    const note = `Pengesahan Subkoordinator Keuangan/Bendahara kantor sudah ada — diverifikasi ${actor.fullName}${p.verificationNote?.trim() ? `: ${p.verificationNote.trim().slice(0, 300)}` : ""}`;
    const kuasa = onBehalfNote(actor, ["VERIFIKATUR"]);
    const res = await tx.loan.update({ where: { id: loan.id }, data: { status: "TERVERIFIKASI", verifiedById: actor.id, verifiedAt: at, verificationNote: note, verifiedOnBehalf: kuasa } });
    await notifyMember(`Pengajuan ${loan.loanNumber} Terverifikasi`, "Pengajuan Anda lolos verifikasi dan menunggu persetujuan Ketua (atau Wakil Ketua/Sekretaris bila Ketua berhalangan).");
    await notifyRoles(tx, ["KETUA", "WAKIL_KETUA", "SEKRETARIS"], `Menunggu Persetujuan ${loan.loanNumber}`, `${loan.member.fullName} - ${typeLabel} ${rp(loan.principalAmount)} telah diverifikasi (pengesahan Subkoordinator Keuangan kantor sudah ada).`);
    await audit("VERIFY_LOAN", { loanNumber: loan.loanNumber, incomeConfirmed: true, note }, kuasa);
    return res;
  }

  if (action === "APPROVE") {
    // SOP Pasal 5.1–5.3: ditandatangani Ketua; bila berhalangan dapat diwakilkan kepada Wakil Ketua atau Sekretaris (tidak kepada pengurus lain)
    if (!hasAnyRole(actor, ["KETUA", "WAKIL_KETUA", "SEKRETARIS"])) throw forbidden("Persetujuan hanya oleh Ketua, atau Wakil Ketua/Sekretaris bila Ketua berhalangan");
    if (loan.status !== "TERVERIFIKASI") throw badRequest("Status pinjaman harus TERVERIFIKASI");
    if (loan.verifiedById === actor.id) throw forbidden("Pemisahan tugas: verifikatur tidak boleh menyetujui pengajuan yang sama");
    const kuasa = onBehalfNote(actor, ["KETUA", "WAKIL_KETUA", "SEKRETARIS"]);
    const res = await tx.loan.update({ where: { id: loan.id }, data: { status: "DISETUJUI", approvedById: actor.id, approvedAt: at, approvedOnBehalf: kuasa } });
    await notifyMember(`Pengajuan ${loan.loanNumber} Disetujui`, "Pengajuan Anda telah disetujui dan masuk antrean pencairan Bendahara.");
    await notifyRoles(tx, ["BENDAHARA"], `Siap Dicairkan ${loan.loanNumber}`, `${loan.member.fullName} - ${typeLabel} ${rp(loan.principalAmount)} menunggu pencairan.`);
    await audit("APPROVE_LOAN", { loanNumber: loan.loanNumber }, kuasa);
    return res;
  }

  if (action === "REJECT") {
    if (!hasAnyRole(actor, ["VERIFIKATUR", "KETUA", "WAKIL_KETUA", "SEKRETARIS"])) throw forbidden("Anda tidak berhak menolak pengajuan");
    if (!["DIAJUKAN", "TERVERIFIKASI"].includes(loan.status)) throw badRequest("Hanya pengajuan DIAJUKAN atau TERVERIFIKASI yang dapat ditolak");
    const reason = p.rejectionReason?.trim() || "Ditolak oleh pengurus";
    const res = await tx.loan.update({ where: { id: loan.id }, data: { status: "DITOLAK", rejectionReason: reason } });
    await notifyMember(`Pengajuan ${loan.loanNumber} Ditolak`, `Alasan: ${reason}`);
    await audit("REJECT_LOAN", { loanNumber: loan.loanNumber, reason }, onBehalfNote(actor, ["VERIFIKATUR", "KETUA", "WAKIL_KETUA", "SEKRETARIS"]));
    return res;
  }

  if (action === "DISBURSE") {
    if (!hasAnyRole(actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat mencatat pencairan");
    if (loan.status !== "DISETUJUI") throw badRequest("Status pinjaman harus DISETUJUI sebelum dicairkan");
    if (stepsBy(actor.id).length) throw forbidden(`Pemisahan tugas: Anda sudah melakukan ${stepsBy(actor.id).join(" & ")} atas pinjaman ini, pencairan harus oleh orang lain`);
    const kuasa = onBehalfNote(actor, ["BENDAHARA"]);

    const cutoffDay = await getSettingNumber("payrollCutoffDay", 20);
    const firstDue = computeFirstDueDate(at, cutoffDay);
    const lastDue = addMonths(firstDue, loan.tenorMonths - 1);
    if (loan.member.employmentType === "OUTSOURCING" || loan.member.contractEndDate) {
      if (!loan.member.contractEndDate || lastDue > loan.member.contractEndDate) {
        throw badRequest(
          `Cicilan terakhir (${lastDue.toLocaleDateString("id-ID")}) melewati akhir masa kerja/kontrak ${loan.member.contractEndDate?.toLocaleDateString("id-ID") ?? "(belum diisi)"}. Tolak dan minta pengajuan ulang dengan tenor lebih pendek.`
        );
      }
    }

    // Pembaruan: lunasi pinjaman lama dengan saldo TERKINI (bisa berubah karena payroll sejak pengajuan)
    const journalExtra: JournalLineInput[] = [];
    let payoff = 0;
    let oldLoanNumber: string | null = null;
    if (loan.renewsLoanId) {
      const old = await tx.loan.findUnique({ where: { id: loan.renewsLoanId } });
      if (old && old.status === "DICAIRKAN") {
        const closed = await closeOutstandingLoan(tx, old, at, true);
        journalExtra.push(...closed.lines);
        payoff = closed.settled;
        oldLoanNumber = old.loanNumber;
      }
    }

    let principal = loan.principalAmount;
    let adminFeeAmount = loan.adminFeeAmount;
    let disbursedAmount = loan.disbursedAmount;
    if (loan.type === "CASH") {
      disbursedAmount = principal - adminFeeAmount - payoff;
      if (disbursedAmount <= 0) throw badRequest(`Dana diterima menjadi ${rp(disbursedAmount)} setelah pelunasan pinjaman lama; pengajuan harus ditolak`);
    } else {
      // Pembiayaan: kewajiban = nilai pembiayaan (harga − DP) + sisa pembiayaan lama (saldo terkini).
      // Jasa 5% dari nilai pembiayaan dibayar sekali (SOP Pasal 6.4 & 6.7), tidak menambah utang; pendapatan 4104.
      const financed = loan.goodsPrice - loan.downPayment;
      adminFeeAmount = pct(financed, loan.adminFeePercent);
      principal = financed + payoff;
      disbursedAmount = financed;
    }
    const feeUpfront = loan.type === "GOODS" && p.serviceFeeMethod !== "POTONG_GAJI";

    // SOP Pasal 5.5: persetujuan/pencairan disesuaikan kondisi keuangan koperasi
    const available = await accountBalance(tx, cash);
    const netOut = disbursedAmount - (feeUpfront ? adminFeeAmount : 0);
    if (netOut > available) {
      throw badRequest(`Kas pada rekening yang dipilih tidak mencukupi: dibutuhkan ${rp(netOut)}, tersedia ${rp(available)}. Pilih rekening lain atau tunda pencairan.`);
    }

    const schedule = generateInstallmentAmounts(principal - loan.marginAmount, loan.marginAmount, loan.tenorMonths);
    const res = await tx.loan.update({
      where: { id: loan.id },
      data: {
        status: "DICAIRKAN",
        disbursedById: actor.id,
        disbursedAt: at,
        disbursedOnBehalf: kuasa,
        principalAmount: principal,
        remainingPrincipal: principal,
        adminFeeAmount,
        // pinjaman: admin dipotong dari dana; pembiayaan: jasa diterima saat pencairan, atau dipotong gaji bulan pertama
        adminFeePaidAt: loan.type === "CASH" || feeUpfront ? at : null,
        disbursedAmount,
        payoffAmount: payoff,
        transferRef: p.transferRef?.trim() || `TRF-${loan.loanNumber}`,
        supplierName:
          loan.type === "GOODS"
            ? p.supplierName?.trim() || loan.supplierName || (loan.productUrl ? `Toko online (${productUrlHost(loan.productUrl)})` : "Vendor Rekanan KSP")
            : null,
        purchaseReceiptNo: loan.type === "GOODS" ? p.purchaseReceiptNo?.trim() || `NOTA-${loan.loanNumber}` : null,
        installments: {
          create: schedule.map((row, idx) => ({
            installmentNo: idx + 1,
            dueDate: addMonths(firstDue, idx),
            principalPortion: row.principalPortion,
            marginPortion: row.marginPortion,
            amount: row.amount,
            status: "PENDING",
          })),
        },
      },
      include: { installments: true },
    });

    const ref = { memberId: loan.memberId, loanId: loan.id };
    const lines: JournalLineInput[] =
      loan.type === "CASH"
        ? [
            { accountCode: COA_CODES.PIUTANG_TUNAI, debit: principal, ...ref },
            { accountCode: cash, credit: disbursedAmount, ...ref },
            { accountCode: COA_CODES.PENDAPATAN_ADMIN, credit: adminFeeAmount, ...ref },
            ...journalExtra,
          ]
        : [
            { accountCode: COA_CODES.PIUTANG_MURABAHAH, debit: principal, ...ref },
            { accountCode: cash, credit: disbursedAmount, ...ref },
            ...(feeUpfront
              ? [
                  { accountCode: cash, debit: adminFeeAmount, ...ref },
                  { accountCode: COA_CODES.PENDAPATAN_JASA_PEMBIAYAAN, credit: adminFeeAmount, ...ref },
                ]
              : []),
            ...journalExtra,
          ];
    // Pengaman: pelunasan lama (termasuk admin barang lama yang belum terpotong) harus tercakup kewajiban baru
    const debit = lines.reduce((s, l) => s + (l.debit ?? 0), 0);
    const credit = lines.reduce((s, l) => s + (l.credit ?? 0), 0);
    if (debit !== credit) {
      throw new Error(`Jurnal pencairan tidak seimbang (D ${debit} / K ${credit})`);
    }
    await postJournalEntry(tx, {
      businessUnitId: loan.businessUnitId,
      date: at,
      description:
        (loan.type === "CASH"
          ? `Pencairan Pinjaman ${loan.loanNumber} (${loan.member.fullName})`
          : `Pembiayaan: Pembelian & Penyerahan Barang ${loan.loanNumber} (${loan.member.fullName})${feeUpfront ? ` + jasa ${rp(adminFeeAmount)} diterima` : ""}`) +
        (oldLoanNumber ? ` — pembaruan, melunasi ${oldLoanNumber}` : ""),
      referenceType: "LOAN_DISBURSE",
      referenceId: loan.id,
      createdById: actor.id,
      lines,
    });

    await notifyMember(
      `Dana ${loan.loanNumber} Telah Dicairkan`,
      loan.type === "CASH"
        ? `Dana ${rp(disbursedAmount)} ditransfer (admin ${rp(adminFeeAmount)}${payoff ? `, pelunasan ${oldLoanNumber} ${rp(payoff)}` : ""}). Cicilan pertama ${firstDue.toLocaleDateString("id-ID")}.`
        : `Barang ${loan.goodsName} telah dibelikan KSP${payoff ? ` (sisa ${oldLoanNumber} ${rp(payoff)} digabung)` : ""}. Total pembiayaan ${rp(principal)}; jasa ${rp(adminFeeAmount)} ${feeUpfront ? "sudah dibayar" : "dipotong dari gaji bulan pertama"}. Cicilan pertama ${firstDue.toLocaleDateString("id-ID")}.`
    );
    await audit("DISBURSE_LOAN", { loanNumber: loan.loanNumber, disbursedAmount, adminFeeAmount, payoff, oldLoanNumber, transferRef: p.transferRef }, kuasa);
    return res;
  }

  if (action === "PAY_INSTALLMENT") {
    // Pembayaran 1 cicilan tertua secara langsung (tunai/transfer) di luar payroll
    if (!hasAnyRole(actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat mencatat pembayaran angsuran");
    if (loan.status !== "DICAIRKAN") throw badRequest("Pinjaman tidak dalam status aktif");
    const inst = loan.installments.find((i) => i.status === "PENDING" || i.status === "PARTIAL");
    if (!inst) throw badRequest("Tidak ada angsuran yang belum dibayar");

    const pay = inst.amount - inst.paidAmount;
    const alreadyRealized = inst.amount > 0 ? Math.round((inst.marginPortion * inst.paidAmount) / inst.amount) : 0;
    const marginRealized = Math.min(inst.marginPortion - alreadyRealized, loan.deferredMarginRemaining);
    const pendingAdmin = loan.type === "GOODS" && loan.adminFeeAmount > 0 && !loan.adminFeePaidAt ? loan.adminFeeAmount : 0;
    const newRemaining = Math.max(0, loan.remainingPrincipal - pay);

    await tx.loanInstallment.update({ where: { id: inst.id }, data: { paidAmount: inst.amount, status: "PAID", paidAt: at } });
    const res = await tx.loan.update({
      where: { id: loan.id },
      data: {
        remainingPrincipal: newRemaining,
        deferredMarginRemaining: loan.deferredMarginRemaining - marginRealized,
        status: newRemaining === 0 ? "LUNAS" : "DICAIRKAN",
        ...(pendingAdmin ? { adminFeePaidAt: at } : {}),
      },
    });

    const ref = { memberId: loan.memberId, loanId: loan.id };
    const lines: JournalLineInput[] = [
      { accountCode: cash, debit: pay + pendingAdmin, ...ref },
      { accountCode: loan.type === "CASH" ? COA_CODES.PIUTANG_TUNAI : COA_CODES.PIUTANG_MURABAHAH, credit: pay, ...ref },
      { accountCode: COA_CODES.PENDAPATAN_JASA_PEMBIAYAAN, credit: pendingAdmin, ...ref },
    ];
    if (marginRealized > 0) {
      lines.push(
        { accountCode: COA_CODES.MARGIN_TANGGUHAN, debit: marginRealized, ...ref },
        { accountCode: COA_CODES.PENDAPATAN_MARGIN_MURABAHAH, credit: marginRealized, ...ref }
      );
    }
    await postJournalEntry(tx, {
      businessUnitId: loan.businessUnitId,
      date: at,
      description: `Angsuran #${inst.installmentNo} ${loan.loanNumber} dibayar langsung (${loan.member.fullName})${pendingAdmin ? " + admin" : ""}`,
      referenceType: "INSTALLMENT_PAY",
      referenceId: inst.id,
      createdById: actor.id,
      lines,
    });
    await markPayrollStale(tx, loan.memberId, `${loan.loanNumber} angsuran #${inst.installmentNo} dibayar langsung`);
    await notifyMember(`Angsuran #${inst.installmentNo} ${loan.loanNumber} Diterima`, `Pembayaran ${rp(pay + pendingAdmin)} telah dicatat. Sisa kewajiban ${rp(newRemaining)}.`);
    await audit("PAY_INSTALLMENT", { loanNumber: loan.loanNumber, installmentNo: inst.installmentNo, amount: pay, adminFee: pendingAdmin });
    return res;
  }

  // EARLY_PAYOFF — pelunasan penuh secara tunai
  if (!hasAnyRole(actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat mencatat pelunasan dipercepat");
  if (loan.status !== "DICAIRKAN" || loan.remainingPrincipal <= 0) throw badRequest("Pinjaman tidak dalam status aktif");
  const method = p.paymentMethod === "TUNAI" ? "Tunai" : "Transfer";
  const proof = p.transferRef?.trim().slice(0, 100) || "";
  if (method === "Transfer" && !proof) throw badRequest("Nomor bukti transfer wajib diisi untuk pelunasan via transfer");
  const closed = await closeOutstandingLoan(tx, loan, at, true);
  const paidOffRef = `${method}${proof ? ` • ${proof}` : ""}`;
  await tx.loan.update({ where: { id: loan.id }, data: { paidOffAt: at, paidOffRef, payoffRequestedAt: null } });
  await markPayrollStale(tx, loan.memberId, `${loan.loanNumber} dilunasi dipercepat`);
  await postJournalEntry(tx, {
    businessUnitId: loan.businessUnitId,
    date: at,
    description: `Pelunasan Dipercepat ${loan.loanNumber} (${loan.member.fullName}) - ${paidOffRef}`,
    referenceType: "INSTALLMENT_PAY",
    referenceId: loan.id,
    createdById: actor.id,
    lines: [{ accountCode: cash, debit: closed.settled, memberId: loan.memberId, loanId: loan.id }, ...closed.lines],
  });
  const res = await tx.loan.findUniqueOrThrow({ where: { id: loan.id } });
  await notifyMember(`${loan.loanNumber} Lunas`, `Pelunasan dipercepat sebesar ${rp(closed.settled)} telah dicatat.`);
  await audit("EARLY_PAYOFF_LOAN", { loanNumber: loan.loanNumber, payoffAmount: closed.settled, paidOffRef });
  return res;
}
