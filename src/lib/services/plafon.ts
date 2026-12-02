import { Prisma, PrismaClient } from "@prisma/client";
import { addMonths, computeFirstDueDate } from "../format";
import { getSettingNumber } from "../settings";

type Db = Prisma.TransactionClient | PrismaClient;

export const IN_PROCESS_STATUSES = ["DIAJUKAN", "TERVERIFIKASI", "DISETUJUI"];
export const ACTIVE_STATUSES = [...IN_PROCESS_STATUSES, "DICAIRKAN"];

export interface CashPlafonInfo {
  memberId: string;
  totalSaving: number;
  savingMultiplier: number;
  plafonBySaving: number;
  maxNominalPlafon: number;
  effectivePlafon: number;
  outstandingPrincipal: number; // sisa pokok pinjaman pribadi yang sudah cair
  inProcessPrincipal: number; // pengajuan pribadi yang belum cair
  remainingPlafon: number;
  basis: "SIMPANAN" | "NOMINAL";
  /** kelompok pegawai menurut SOP: ASN (PNS/CPNS/PPPK) atau NON_ASN (PPNPN/outsourcing) */
  group: "ASN" | "NON_ASN";
}

/** SOP Pasal 3 & 4: batas berbeda untuk ASN (PNS, CPNS, PPPK) dan non-ASN (PPNPN, outsourcing). */
export const isNonAsn = (employmentType: string | null | undefined) => employmentType === "PPNPN" || employmentType === "OUTSOURCING";

/**
 * Sisa plafon pinjaman (uang) = plafon nominal kelompok pegawai (SOP: ASN Rp15 jt, PPNPN/outsourcing Rp7,5 jt)
 * − sisa pokok pinjaman berjalan. Kelipatan simpanan hanya dipakai bila pengurus mengisinya (> 0).
 */
export async function computeCashPlafon(db: Db, memberId: string): Promise<CashPlafonInfo> {
  const member = await db.member.findUnique({ where: { id: memberId }, select: { employmentType: true } });
  const group = isNonAsn(member?.employmentType) ? "NON_ASN" : "ASN";
  const [multiplier, maxNominal] = await Promise.all([
    getSettingNumber("cashLoanSavingMultiplier", 0),
    group === "ASN" ? getSettingNumber("maxCashLoanPlafon", 15000000) : getSettingNumber("maxCashLoanPlafonNonAsn", 7500000),
  ]);
  const [savings, cashLoans] = await Promise.all([
    db.savingAccount.findMany({ where: { memberId } }),
    db.loan.findMany({
      where: { memberId, type: "CASH", status: { in: ACTIVE_STATUSES } },
      select: { status: true, principalAmount: true, remainingPrincipal: true },
    }),
  ]);
  const totalSaving = savings.reduce((s, a) => s + a.balance, 0);
  const plafonBySaving = multiplier > 0 ? Math.round(totalSaving * multiplier) : maxNominal;
  const effectivePlafon = Math.min(plafonBySaving, maxNominal);
  const outstandingPrincipal = cashLoans.filter((l) => l.status === "DICAIRKAN").reduce((s, l) => s + l.remainingPrincipal, 0);
  const inProcessPrincipal = cashLoans.filter((l) => l.status !== "DICAIRKAN").reduce((s, l) => s + l.principalAmount, 0);
  return {
    memberId,
    totalSaving,
    savingMultiplier: multiplier,
    plafonBySaving,
    maxNominalPlafon: maxNominal,
    effectivePlafon,
    outstandingPrincipal,
    inProcessPrincipal,
    remainingPlafon: Math.max(0, effectivePlafon - outstandingPrincipal - inProcessPrincipal),
    basis: plafonBySaving < maxNominal ? "SIMPANAN" : "NOMINAL",
    group,
  };
}

/** Nominal simpanan wajib bulanan anggota: sesuai jabatan, atau default bila jabatan belum diisi. */
export async function resolveMandatorySaving(db: Db, positionCode: string | null | undefined): Promise<number> {
  if (positionCode) {
    const grade = await db.positionGrade.findUnique({ where: { code: positionCode } });
    if (grade) return grade.mandatorySaving;
  }
  return getSettingNumber("defaultMandatorySaving", 150000);
}

/** Jumlah cicilan maksimal agar cicilan terakhir tidak melewati akhir kontrak. */
export function maxTenorWithinContract(at: Date, cutoffDay: number, contractEnd: Date): number {
  const firstDue = computeFirstDueDate(at, cutoffDay);
  let n = 0;
  while (n < 120 && addMonths(firstDue, n) <= contractEnd) n++;
  return n;
}

export type EligibilityMode = "NEW" | "RENEWAL" | "BLOCKED";

export interface TypeEligibility {
  mode: EligibilityMode;
  reason?: string;
  maxTenor: number;
  adminPercent: number;
  renewal?: {
    loanId: string;
    loanNumber: string;
    remaining: number; // perkiraan pelunasan (dihitung ulang saat pencairan)
    paidCount: number;
    tenorMonths: number;
  };
  /** Pribadi: nominal maksimal yang boleh diajukan. Barang: null (tidak memakai plafon). */
  maxAmount: number | null;
}

export interface LoanEligibility {
  memberId: string;
  memberStatus: string;
  employmentType: string;
  contractEndDate: string | null;
  monthly: { mandatorySaving: number; voluntarySaving: number; positionName: string | null };
  plafon: CashPlafonInfo;
  CASH: TypeEligibility;
  GOODS: TypeEligibility;
}

/**
 * Aturan pengajuan — Contoh kebijakan simpan pinjam (referensi) sebagai acuan:
 * - Pasal 3.3/4.3: minimal 1 bulan menjadi anggota dan sudah membayar simpanan pokok & wajib.
 * - Pasal 3.4–3.5: pinjaman ASN maks Rp15 jt, PPNPN/outsourcing maks Rp7,5 jt, lunas maks 12 bulan.
 * - Pasal 4.4–4.5: pembiayaan ASN maks Rp20 jt/12 bln, PPNPN/outsourcing maks Rp10 jt/15 bln.
 * - Pasal 3.7/4.7: pinjaman/pembiayaan ulang setelah ≥ 6 / ≥ 8 angsuran; sisa lama dilunasi.
 * - Pasal 3.10/4.10: tenor memperhitungkan sisa masa kerja (akhir kontrak/pensiun bila diisi).
 * - Maks 1 pinjaman + 1 pembiayaan aktif (termasuk yang masih diproses).
 */
export async function getLoanEligibility(db: Db, memberId: string, at: Date = new Date()): Promise<LoanEligibility> {
  const member = await db.member.findUnique({ where: { id: memberId }, include: { position: true, savingAccounts: true } });
  if (!member) throw new Error("Anggota tidak ditemukan");
  const nonAsn = isNonAsn(member.employmentType);

  const [cutoffDay, maxCashTenor, maxGoodsTenor, cashAdmin, goodsAdmin, renewCash, renewGoods, goodsPlafon, minMonths, plafon, mandatory] = await Promise.all([
    getSettingNumber("payrollCutoffDay", 20),
    getSettingNumber("maxCashTenorMonths", 12),
    nonAsn ? getSettingNumber("maxGoodsTenorNonAsnMonths", 15) : getSettingNumber("maxGoodsTenorMonths", 12),
    getSettingNumber("cashLoanAdminPercent", 2),
    getSettingNumber("goodsLoanAdminPercent", 5),
    getSettingNumber("renewalMinInstallmentsCash", 6),
    getSettingNumber("renewalMinInstallmentsGoods", 8),
    nonAsn ? getSettingNumber("maxGoodsPlafonNonAsn", 10000000) : getSettingNumber("maxGoodsPlafonAsn", 20000000),
    getSettingNumber("minMembershipMonths", 1),
    computeCashPlafon(db, memberId),
    resolveMandatorySaving(db, member.positionCode),
  ]);

  // Syarat keanggotaan (SOP Pasal 3.3 & 4.3)
  let membershipReason: string | null = null;
  const eligibleFrom = new Date(member.joinDate);
  eligibleFrom.setMonth(eligibleFrom.getMonth() + minMonths);
  const bal = (t: string) => member.savingAccounts.find((s) => s.type === t)?.balance ?? 0;
  if (at < eligibleFrom) membershipReason = `Belum ${minMonths} bulan menjadi anggota (bisa mengajukan mulai ${eligibleFrom.toLocaleDateString("id-ID")})`;
  else if (bal("POKOK") <= 0) membershipReason = "Simpanan pokok belum dibayar";
  else if (bal("WAJIB") <= 0) membershipReason = "Simpanan wajib belum dibayar";

  const loans = await db.loan.findMany({
    where: { memberId, status: { in: ACTIVE_STATUSES } },
    include: { installments: { select: { status: true } } },
    orderBy: { appliedAt: "asc" },
  });

  let contractLimit = Infinity;
  let contractReason: string | null = null;
  if (member.employmentType === "OUTSOURCING" && !member.contractEndDate) {
    contractLimit = 0;
    contractReason = "Tanggal akhir kontrak pegawai outsourcing belum diisi Sekretaris";
  } else if (member.contractEndDate) {
    // Sisa masa kerja (akhir kontrak / pensiun) membatasi tenor untuk semua jenis pegawai
    contractLimit = maxTenorWithinContract(at, cutoffDay, member.contractEndDate);
    if (contractLimit <= 0) contractReason = "Sisa masa kerja/kontrak tidak cukup untuk cicilan apa pun";
  }

  const build = (type: "CASH" | "GOODS"): TypeEligibility => {
    const settingTenor = type === "CASH" ? maxCashTenor : maxGoodsTenor;
    const maxTenor = Math.max(0, Math.min(settingTenor, contractLimit));
    const adminPercent = type === "CASH" ? cashAdmin : goodsAdmin;
    const base = { maxTenor, adminPercent };
    const label = type === "CASH" ? "pinjaman" : "pembiayaan";

    if (member.status !== "ACTIVE") return { ...base, mode: "BLOCKED", reason: "Hanya anggota berstatus AKTIF yang dapat mengajukan", maxAmount: 0 };
    if (membershipReason) return { ...base, mode: "BLOCKED", reason: membershipReason, maxAmount: 0 };
    if (contractReason) return { ...base, mode: "BLOCKED", reason: contractReason, maxAmount: 0 };

    const sameType = loans.filter((l) => l.type === type);
    const inProcess = sameType.find((l) => IN_PROCESS_STATUSES.includes(l.status));
    if (inProcess) {
      return { ...base, mode: "BLOCKED", reason: `Masih ada pengajuan ${label} ${inProcess.loanNumber} yang sedang diproses`, maxAmount: 0 };
    }
    const running = sameType.find((l) => l.status === "DICAIRKAN");
    if (!running) {
      return { ...base, mode: "NEW", maxAmount: type === "CASH" ? plafon.remainingPlafon : goodsPlafon };
    }
    const paidCount = running.installments.filter((i) => i.status === "PAID").length;
    const needed = Math.min(type === "CASH" ? renewCash : renewGoods, running.tenorMonths);
    if (paidCount < needed) {
      return {
        ...base,
        mode: "BLOCKED",
        reason: `Masih ada ${label} ${running.loanNumber} berjalan. ${label === "pinjaman" ? "Pinjaman" : "Pembiayaan"} ulang bisa diajukan setelah ${needed} kali angsuran (saat ini ${paidCount}).`,
        maxAmount: 0,
      };
    }
    return {
      ...base,
      mode: "RENEWAL",
      renewal: {
        loanId: running.id,
        loanNumber: running.loanNumber,
        remaining: running.remainingPrincipal,
        paidCount,
        tenorMonths: running.tenorMonths,
      },
      // Pinjaman lama dilunasi oleh pinjaman baru, jadi plafon dihitung tanpa sisa pinjaman lama
      maxAmount: type === "CASH" ? Math.max(0, plafon.effectivePlafon - plafon.inProcessPrincipal) : goodsPlafon,
    };
  };

  return {
    memberId,
    memberStatus: member.status,
    employmentType: member.employmentType,
    contractEndDate: member.contractEndDate?.toISOString() ?? null,
    monthly: { mandatorySaving: mandatory, voluntarySaving: member.monthlyVoluntarySaving, positionName: member.position?.name ?? null },
    plafon,
    CASH: build("CASH"),
    GOODS: build("GOODS"),
  };
}
