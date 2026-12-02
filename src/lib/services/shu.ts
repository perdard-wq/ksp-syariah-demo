import { Prisma, PrismaClient } from "@prisma/client";
import { COA_CODES, postJournalEntry, type JournalLineInput } from "../accounting";
import { logAudit } from "../audit";
import { hasAnyRole, type SessionUser } from "../roles";
import { getSettingNumber, SHU_ALLOCATION_KEYS } from "../settings";
import { resolveCashAccount } from "./cashAccounts";
import { badRequest, forbidden } from "./errors";
import { getKspUnit } from "./ledger";

type Db = Prisma.TransactionClient | PrismaClient;

/** Bagi `total` sesuai bobot dengan metode sisa terbesar, sehingga jumlahnya tepat sama dengan total. */
export function distributeProportionally(total: number, weights: number[]): number[] {
  const sumW = weights.reduce((s, w) => s + w, 0);
  if (total <= 0 || sumW <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sumW);
  const floors = raw.map(Math.floor);
  let rest = total - floors.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
  for (const o of order) {
    if (rest <= 0) break;
    floors[o.i] += 1;
    rest -= 1;
  }
  return floors;
}

export interface ShuAllocation {
  key: string;
  label: string;
  percent: number;
  amount: number;
  accountCode: string;
}

export interface ShuMemberRow {
  memberId: string;
  memberNumber: string;
  fullName: string;
  savingBase: number;
  financingBase: number;
  savingServiceShare: number;
  loanServiceShare: number;
  totalShare: number;
  paidAt?: string | null;
  paidMethod?: string | null;
}

export interface ShuReport {
  year: number;
  status: "SIMULASI" | "DITETAPKAN";
  finalizedAt: string | null;
  ratDecisionNo?: string | null;
  ratDecisionDate?: string | null;
  revenues: Array<{ code: string; name: string; amount: number }>;
  expenses: Array<{ code: string; name: string; amount: number }>;
  totalRevenue: number;
  totalExpense: number;
  netShu: number;
  percentTotal: number;
  allocations: ShuAllocation[];
  distribution: ShuMemberRow[];
  notes: string[];
}

function yearRange(year: number) {
  return { start: new Date(year, 0, 1, 0, 0, 0, 0), end: new Date(year, 11, 31, 23, 59, 59, 999) };
}

export async function computeShu(db: Db, year: number): Promise<ShuReport> {
  const { start, end } = yearRange(year);
  const notes: string[] = [];

  // 1. SHU bersih = pendapatan (4xxx) - beban (5xxx), jurnal penutup SHU dikecualikan
  const lines = await db.journalLine.findMany({
    where: {
      journalEntry: { date: { gte: start, lte: end }, referenceType: { notIn: ["SHU_CLOSING", "SHU_CLOSING_REVERSAL"] } },
      account: { category: { in: ["REVENUE", "EXPENSE"] } },
    },
    include: { account: true },
  });
  const perAcc = new Map<string, { code: string; name: string; category: string; amount: number }>();
  for (const l of lines) {
    const e = perAcc.get(l.account.code) ?? { code: l.account.code, name: l.account.name, category: l.account.category, amount: 0 };
    e.amount += l.account.category === "REVENUE" ? l.credit - l.debit : l.debit - l.credit;
    perAcc.set(l.account.code, e);
  }
  const accs = [...perAcc.values()].sort((a, b) => a.code.localeCompare(b.code));
  const revenues = accs.filter((a) => a.category === "REVENUE").map(({ code, name, amount }) => ({ code, name, amount }));
  const expenses = accs.filter((a) => a.category === "EXPENSE").map(({ code, name, amount }) => ({ code, name, amount }));
  const totalRevenue = revenues.reduce((s, r) => s + r.amount, 0);
  const totalExpense = expenses.reduce((s, r) => s + r.amount, 0);
  const netShu = totalRevenue - totalExpense;

  // 2. Alokasi pos SHU sesuai AD/ART (persentase dari Pengaturan)
  const percents = await Promise.all(SHU_ALLOCATION_KEYS.map((k) => getSettingNumber(k.key, k.fallback)));
  const percentTotal = Math.round(percents.reduce((s, p) => s + p, 0) * 100) / 100;
  if (percentTotal !== 100) notes.push(`Total persentase alokasi SHU = ${percentTotal}% (seharusnya 100%). Periksa menu Pengaturan.`);
  const positive = Math.max(0, netShu);
  const amounts = distributeProportionally(positive, percents);
  const allocations: ShuAllocation[] = SHU_ALLOCATION_KEYS.map((k, i) => ({
    key: k.key,
    label: k.label,
    percent: percents[i],
    amount: amounts[i],
    accountCode: k.accountCode,
  }));
  if (netShu <= 0) notes.push("SHU bersih tahun ini nol/negatif sehingga tidak ada yang dibagikan.");

  // 3. Dasar pembagian per anggota
  const members = await db.member.findMany({
    where: { joinDate: { lte: end } },
    include: {
      savingAccounts: { include: { transactions: { where: { occurredAt: { lte: end } } } } },
      loans: {
        include: { installments: { where: { paidAt: { gte: start, lte: end } } } },
      },
    },
    orderBy: { memberNumber: "asc" },
  });

  const bases = members.map((m) => {
    // Saldo simpanan per 31 Des dari histori transaksi (bukan saldo hari ini)
    let savingBase = 0;
    for (const acc of m.savingAccounts) {
      for (const t of acc.transactions) savingBase += t.direction === "WITHDRAW" ? -t.amount : t.amount;
    }
    // Partisipasi pembiayaan = biaya administrasi yang dibayar tahun ini
    // (+ skema lama: laba ditahan tunai & margin murabahah yang dibayar tahun ini)
    let financingBase = 0;
    for (const loan of m.loans) {
      if (loan.adminFeePaidAt && loan.adminFeePaidAt >= start && loan.adminFeePaidAt <= end) {
        financingBase += loan.adminFeeAmount;
      }
      if (loan.type === "CASH" && loan.disbursedAt && loan.disbursedAt >= start && loan.disbursedAt <= end) {
        financingBase += loan.retainedProfitAmount;
      }
      if (loan.marginAmount > 0) {
        for (const inst of loan.installments) {
          financingBase += inst.amount > 0 ? Math.round((inst.marginPortion * inst.paidAmount) / inst.amount) : 0;
        }
      }
    }
    return { m, savingBase: Math.max(0, savingBase), financingBase };
  });

  const poolSaving = allocations.find((a) => a.key === "shuSavingServicePercent")!.amount;
  const poolLoan = allocations.find((a) => a.key === "shuLoanServicePercent")!.amount;
  const savingShares = distributeProportionally(poolSaving, bases.map((b) => b.savingBase));
  const loanShares = distributeProportionally(poolLoan, bases.map((b) => b.financingBase));
  if (poolLoan > 0 && bases.every((b) => b.financingBase === 0)) {
    notes.push("Tidak ada partisipasi pembiayaan tahun ini; porsi Jasa Pinjaman dialihkan ke Cadangan saat penetapan.");
  }

  const distribution: ShuMemberRow[] = bases.map((b, i) => ({
    memberId: b.m.id,
    memberNumber: b.m.memberNumber,
    fullName: b.m.fullName,
    savingBase: b.savingBase,
    financingBase: b.financingBase,
    savingServiceShare: savingShares[i],
    loanServiceShare: loanShares[i],
    totalShare: savingShares[i] + loanShares[i],
  }));

  const finalized = await db.shuDistribution.findUnique({ where: { year } });
  if (finalized) {
    notes.unshift(`SHU ${year} sudah DITETAPKAN pada ${finalized.finalizedAt.toLocaleDateString("id-ID")}. Angka di bawah adalah hasil penetapan.`);
    const shares = await db.shuMemberShare.findMany({ where: { distributionId: finalized.id }, include: { member: true } });
    return {
      year,
      status: "DITETAPKAN",
      finalizedAt: finalized.finalizedAt.toISOString(),
      ratDecisionNo: finalized.ratDecisionNo,
      ratDecisionDate: finalized.ratDecisionDate?.toISOString() ?? null,
      revenues,
      expenses,
      totalRevenue: finalized.totalRevenue,
      totalExpense: finalized.totalExpense,
      netShu: finalized.netShu,
      percentTotal,
      allocations: JSON.parse(finalized.allocationsJson) as ShuAllocation[],
      distribution: shares
        .sort((a, b) => a.member.memberNumber.localeCompare(b.member.memberNumber))
        .map((s) => ({
          memberId: s.memberId,
          memberNumber: s.member.memberNumber,
          fullName: s.member.fullName,
          savingBase: s.savingBase,
          financingBase: s.financingBase,
          savingServiceShare: s.savingServiceShare,
          loanServiceShare: s.loanServiceShare,
          totalShare: s.totalShare,
          paidAt: s.paidAt?.toISOString() ?? null,
          paidMethod: s.paidMethod,
        })),
      notes,
    };
  }

  return {
    year,
    status: "SIMULASI",
    finalizedAt: null,
    revenues,
    expenses,
    totalRevenue,
    totalExpense,
    netShu,
    percentTotal,
    allocations,
    distribution,
    notes,
  };
}

/**
 * Penetapan SHU (setelah tutup buku/RAT): jurnal penutup pendapatan & beban ke pos-pos alokasi,
 * dan bagian anggota dicatat sebagai Utang SHU Anggota (2104) per anggota.
 */
export async function finalizeShu(
  tx: Prisma.TransactionClient,
  p: { actor: SessionUser; year: number; ratDecisionNo: string; ratDecisionDate: Date; now?: Date }
) {
  const { end } = yearRange(p.year);
  const now = p.now ?? new Date();
  if (now <= end) throw badRequest(`SHU ${p.year} baru dapat ditetapkan setelah tutup buku 31 Desember ${p.year}`);
  if (await tx.shuDistribution.findUnique({ where: { year: p.year } })) throw badRequest(`SHU ${p.year} sudah ditetapkan`);
  if (await tx.shuArrearBatch.findUnique({ where: { year: p.year } })) throw badRequest(`SHU ${p.year} sudah dicatat sebagai SHU tertunda (hasil RAT); tidak dapat ditetapkan dua kali`);
  // Pembagian SHU hanya sah berdasarkan keputusan Rapat Anggota, bukan persentase kebiasaan
  const ratDecisionNo = p.ratDecisionNo.trim();
  if (ratDecisionNo.length < 3) throw badRequest("Nomor keputusan Rapat Anggota (RAT) wajib diisi");
  if (Number.isNaN(p.ratDecisionDate.getTime()) || p.ratDecisionDate <= end || p.ratDecisionDate > now) {
    throw badRequest(`Tanggal keputusan RAT harus setelah 31 Desember ${p.year} dan tidak di masa depan`);
  }

  const r = await computeShu(tx, p.year);
  if (r.percentTotal !== 100) throw badRequest("Total persentase alokasi SHU harus 100%");
  if (r.netShu <= 0) throw badRequest("SHU bersih nol/negatif; tidak ada yang dapat ditetapkan");

  const unit = await getKspUnit(tx);
  const lines: JournalLineInput[] = [];
  for (const rev of r.revenues) {
    if (rev.amount > 0) lines.push({ accountCode: rev.code, debit: rev.amount });
    else if (rev.amount < 0) lines.push({ accountCode: rev.code, credit: -rev.amount });
  }
  for (const exp of r.expenses) {
    if (exp.amount > 0) lines.push({ accountCode: exp.code, credit: exp.amount });
    else if (exp.amount < 0) lines.push({ accountCode: exp.code, debit: -exp.amount });
  }

  let reserveExtra = 0;
  const loanPool = r.allocations.find((a) => a.key === "shuLoanServicePercent")!.amount;
  const savingPool = r.allocations.find((a) => a.key === "shuSavingServicePercent")!.amount;
  const sumLoan = r.distribution.reduce((s, d) => s + d.loanServiceShare, 0);
  const sumSaving = r.distribution.reduce((s, d) => s + d.savingServiceShare, 0);
  reserveExtra += loanPool - sumLoan + (savingPool - sumSaving);

  for (const a of r.allocations) {
    if (a.accountCode === COA_CODES.UTANG_SHU_ANGGOTA) continue; // dicatat per anggota di bawah
    const amount = a.key === "shuReservePercent" ? a.amount + reserveExtra : a.amount;
    if (amount > 0) lines.push({ accountCode: a.accountCode, credit: amount });
  }
  for (const d of r.distribution) {
    if (d.totalShare > 0) lines.push({ accountCode: COA_CODES.UTANG_SHU_ANGGOTA, credit: d.totalShare, memberId: d.memberId });
  }

  const je = await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: end,
    description: `Penetapan & Alokasi SHU Tahun Buku ${p.year}`,
    referenceType: "SHU_CLOSING",
    createdById: p.actor.id,
    lines,
  });

  const dist = await tx.shuDistribution.create({
    data: {
      year: p.year,
      ratDecisionNo,
      ratDecisionDate: p.ratDecisionDate,
      totalRevenue: r.totalRevenue,
      totalExpense: r.totalExpense,
      netShu: r.netShu,
      allocationsJson: JSON.stringify(r.allocations),
      journalEntryId: je?.id,
      finalizedById: p.actor.id,
      shares: {
        create: r.distribution.map((d) => ({
          memberId: d.memberId,
          savingBase: d.savingBase,
          financingBase: d.financingBase,
          savingServiceShare: d.savingServiceShare,
          loanServiceShare: d.loanServiceShare,
          totalShare: d.totalShare,
        })),
      },
    },
  });

  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "FINALIZE_SHU",
    entityType: "ShuDistribution",
    entityId: dist.id,
    details: { year: p.year, netShu: r.netShu, ratDecisionNo, ratDecisionDate: p.ratDecisionDate.toISOString() },
  });
  return dist;
}

/**
 * Pembayaran SHU anggota yang sudah ditetapkan (mengurangi Utang SHU 2104 per anggota — BUKAN beban):
 * - SUKARELA: dikreditkan ke Simpanan Sukarela (Dr 2104, Cr 2101), tanpa kas keluar;
 * - KAS: dibayar tunai/transfer (Dr 2104, Cr 1101).
 * Hanya bagian yang belum dibayar; `memberIds` opsional untuk membayar sebagian anggota.
 */
export async function payShu(
  tx: Prisma.TransactionClient,
  p: { actor: SessionUser; year: number; method: "SUKARELA" | "KAS"; memberIds?: string[]; referenceNo?: string; at?: Date; cashAccountCode?: string }
) {
  const at = p.at ?? new Date();
  const cash = (await resolveCashAccount(tx, p.cashAccountCode)).code;
  const dist = await tx.shuDistribution.findUnique({ where: { year: p.year } });
  if (!dist) throw badRequest(`SHU ${p.year} belum ditetapkan`);
  const unpaid = await tx.shuMemberShare.findMany({
    where: { distributionId: dist.id, paidAt: null, totalShare: { gt: 0 }, ...(p.memberIds?.length ? { memberId: { in: p.memberIds } } : {}) },
    include: { member: true },
  });
  // Anggota yang sudah keluar tidak lagi punya simpanan → SHU-nya dibayar tunai/transfer
  const shares = p.method === "SUKARELA" ? unpaid.filter((s) => s.member.status !== "INACTIVE") : unpaid;
  const skippedInactive = unpaid.length - shares.length;
  if (!shares.length) throw badRequest(skippedInactive ? "Sisa SHU milik anggota yang sudah keluar; bayarkan secara tunai/transfer" : "Tidak ada SHU anggota yang belum dibayarkan");
  const ref = p.referenceNo?.trim() || null;
  if (p.method === "KAS" && !ref) throw badRequest("No. bukti transfer/kuitansi wajib diisi untuk pembayaran SHU tunai/transfer");

  const lines: JournalLineInput[] = [];
  let total = 0;
  for (const s of shares) {
    lines.push({ accountCode: COA_CODES.UTANG_SHU_ANGGOTA, debit: s.totalShare, memberId: s.memberId });
    if (p.method === "SUKARELA") {
      const acc = await tx.savingAccount.upsert({
        where: { memberId_type: { memberId: s.memberId, type: "SUKARELA" } },
        update: { balance: { increment: s.totalShare } },
        create: { memberId: s.memberId, type: "SUKARELA", balance: s.totalShare },
      });
      await tx.savingTransaction.create({
        data: { savingAccountId: acc.id, direction: "DEPOSIT", amount: s.totalShare, description: `SHU Tahun Buku ${p.year} dikreditkan ke Simpanan Sukarela`, recordedById: p.actor.id, occurredAt: at },
      });
      lines.push({ accountCode: COA_CODES.SIMPANAN_SUKARELA, credit: s.totalShare, memberId: s.memberId });
    }
    total += s.totalShare;
  }
  if (p.method === "KAS") lines.push({ accountCode: cash, credit: total });

  const unit = await getKspUnit(tx);
  await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `Pembayaran SHU ${p.year} ke ${shares.length} anggota (${p.method === "SUKARELA" ? "ke Simpanan Sukarela" : `Tunai/Transfer${ref ? ` • ${ref}` : ""}`})`,
    referenceType: "SHU_PAYMENT",
    referenceId: dist.id,
    createdById: p.actor.id,
    lines,
  });
  await tx.shuMemberShare.updateMany({ where: { id: { in: shares.map((s) => s.id) } }, data: { paidAt: at, paidMethod: p.method } });
  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "PAY_SHU",
    entityType: "ShuDistribution",
    entityId: dist.id,
    details: { year: p.year, method: p.method, members: shares.length, total, referenceNo: ref },
  });
  return { count: shares.length, total, skippedInactive };
}

/**
 * Pembatalan penetapan SHU (mis. RAT mengubah keputusan atau ada salah input sebelum dibayarkan).
 * Hanya Ketua, alasan wajib; ditolak bila ada SHU anggota yang sudah dibayarkan.
 * Jurnal penutup dibalik pada TANGGAL ASLINYA sehingga angka tahun buku kembali seperti sebelum penetapan.
 */
export async function cancelShu(tx: Prisma.TransactionClient, p: { actor: SessionUser; year: number; reason: string }) {
  if (!hasAnyRole(p.actor, ["KETUA"])) throw forbidden("Pembatalan penetapan SHU hanya oleh Ketua");
  const reason = p.reason.trim();
  if (reason.length < 10) throw badRequest("Alasan pembatalan wajib diisi (min. 10 karakter), mis. nomor keputusan RAT perubahan");
  const dist = await tx.shuDistribution.findUnique({ where: { year: p.year }, include: { shares: true } });
  if (!dist) throw badRequest(`SHU ${p.year} belum ditetapkan`);
  const paid = dist.shares.filter((s) => s.paidAt).length;
  if (paid > 0) throw badRequest(`${paid} anggota sudah menerima pembayaran SHU ${p.year}; penetapan tidak dapat dibatalkan dari aplikasi`);

  const je = dist.journalEntryId
    ? await tx.journalEntry.findUnique({ where: { id: dist.journalEntryId }, include: { lines: { include: { account: true } } } })
    : null;
  if (je) {
    await postJournalEntry(tx, {
      businessUnitId: je.businessUnitId,
      date: je.date,
      description: `Pembatalan penetapan SHU ${p.year}: ${reason} [membalik ${je.entryNumber}]`,
      referenceType: "SHU_CLOSING_REVERSAL",
      referenceId: dist.id,
      createdById: p.actor.id,
      lines: je.lines.map((l) => ({ accountCode: l.account.code, debit: l.credit, credit: l.debit, memberId: l.memberId ?? undefined })),
    });
  }
  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "CANCEL_SHU",
    entityType: "ShuDistribution",
    entityId: dist.id,
    details: { year: p.year, reason, netShu: dist.netShu, ratDecisionNo: dist.ratDecisionNo, members: dist.shares.length, journal: je?.entryNumber },
  });
  await tx.shuDistribution.delete({ where: { id: dist.id } });
  return { year: p.year, reversedJournal: je?.entryNumber ?? null };
}