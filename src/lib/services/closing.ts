import { Prisma, PrismaClient } from "@prisma/client";
import { COA_CODES, endOfPeriod, getLockedThrough, postJournalEntry, type JournalLineInput } from "../accounting";
import { logAudit } from "../audit";
import { hasAnyRole, type SessionUser } from "../roles";
import { getSettingNumber } from "../settings";
import { badRequest, forbidden, notFound } from "./errors";
import { resolveCashAccount } from "./cashAccounts";
import { accountBalance, getKspUnit } from "./ledger";

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaClient;

const DAY = 86_400_000;
const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
export const periodOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const monthIndex = (period: string) => { const [y, m] = period.split("-").map(Number); return y * 12 + (m - 1); };

// ---------------------------------------------------------------------------
// Kolektibilitas & penyisihan piutang (SAK EP: berbasis risiko kredit; PSAK 413 untuk piutang syariah mulai 2027)
// ---------------------------------------------------------------------------
export const KOLEKTIBILITAS = [
  { key: "LANCAR", label: "Lancar", maxDays: 0, setting: "penyisihanLancarPercent", fallback: 1 },
  { key: "DPK", label: "Dalam Perhatian Khusus (1–90 hari)", maxDays: 90, setting: "penyisihanDpkPercent", fallback: 5 },
  { key: "KURANG_LANCAR", label: "Kurang Lancar (91–120 hari)", maxDays: 120, setting: "penyisihanKurangLancarPercent", fallback: 15 },
  { key: "DIRAGUKAN", label: "Diragukan (121–180 hari)", maxDays: 180, setting: "penyisihanDiragukanPercent", fallback: 50 },
  { key: "MACET", label: "Macet (> 180 hari)", maxDays: Infinity, setting: "penyisihanMacetPercent", fallback: 100 },
] as const;
export type KolKey = (typeof KOLEKTIBILITAS)[number]["key"];

export function classify(daysOverdue: number) {
  return KOLEKTIBILITAS.find((k) => daysOverdue <= k.maxDays)!;
}

export interface AllowanceRow {
  kind: "ANGGOTA" | "KANTOR";
  id: string;
  loanNumber: string;
  borrower: string;
  type: string;
  remaining: number;
  daysOverdue: number;
  kol: KolKey;
  kolLabel: string;
  rate: number;
  allowance: number;
}

/** Hitung kolektibilitas tiap pinjaman aktif per tanggal & penyisihan yang dibutuhkan. */
export async function computeAllowance(db: Db, asOf: Date) {
  const rates: Record<string, number> = {};
  for (const k of KOLEKTIBILITAS) rates[k.key] = await getSettingNumber(k.setting, k.fallback);

  const loans = await db.loan.findMany({
    where: { status: "DICAIRKAN", remainingPrincipal: { gt: 0 } },
    include: {
      member: { select: { fullName: true, memberNumber: true } },
      installments: { where: { status: { in: ["PENDING", "PARTIAL"] }, dueDate: { lt: asOf } }, orderBy: { dueDate: "asc" }, take: 1 },
    },
  });
  const office = await db.officeLoan.findMany({ where: { status: "DICAIRKAN", remainingAmount: { gt: 0 } } });

  const rows: AllowanceRow[] = [];
  for (const l of loans) {
    const oldest = l.installments[0];
    const days = oldest ? Math.floor((asOf.getTime() - oldest.dueDate.getTime()) / DAY) : 0;
    const k = classify(Math.max(0, days));
    rows.push({
      kind: "ANGGOTA", id: l.id, loanNumber: l.loanNumber, borrower: `${l.member.memberNumber} — ${l.member.fullName}`,
      type: l.type === "CASH" ? "Pinjaman" : "Pembiayaan", remaining: l.remainingPrincipal, daysOverdue: Math.max(0, days),
      kol: k.key, kolLabel: k.label, rate: rates[k.key], allowance: Math.round((l.remainingPrincipal * rates[k.key]) / 100),
    });
  }
  for (const o of office) {
    const days = o.dueDate && o.dueDate < asOf ? Math.floor((asOf.getTime() - o.dueDate.getTime()) / DAY) : 0;
    const k = classify(Math.max(0, days));
    rows.push({
      kind: "KANTOR", id: o.id, loanNumber: o.loanNumber, borrower: o.officeUnit, type: "Kantor", remaining: o.remainingAmount,
      daysOverdue: Math.max(0, days), kol: k.key, kolLabel: k.label, rate: rates[k.key], allowance: Math.round((o.remainingAmount * rates[k.key]) / 100),
    });
  }
  const summary = KOLEKTIBILITAS.map((k) => {
    const r = rows.filter((x) => x.kol === k.key);
    return { key: k.key, label: k.label, rate: rates[k.key], count: r.length, outstanding: r.reduce((s, x) => s + x.remaining, 0), allowance: r.reduce((s, x) => s + x.allowance, 0) };
  });
  return { asOf: asOf.toISOString(), rows, summary, required: rows.reduce((s, x) => s + x.allowance, 0) };
}

// ---------------------------------------------------------------------------
// Penyusutan aset tetap (garis lurus, mulai bulan berikutnya setelah perolehan)
// ---------------------------------------------------------------------------
function depreciationTarget(a: { acquiredAt: Date; cost: number; residualValue: number; usefulLifeMonths: number }, period: string) {
  const months = monthIndex(period) - monthIndex(periodOf(a.acquiredAt));
  if (months <= 0) return 0;
  const base = a.cost - a.residualValue;
  return Math.min(base, Math.round((base * Math.min(months, a.usefulLifeMonths)) / a.usefulLifeMonths));
}

export async function listFixedAssets(db: Db, period?: string) {
  const assets = await db.fixedAsset.findMany({ where: { status: "AKTIF" }, include: { depreciations: true }, orderBy: { acquiredAt: "asc" } });
  return assets.map((a) => {
    const accumulated = a.depreciations.reduce((s, d) => s + d.amount, 0);
    return {
      id: a.id, name: a.name, acquiredAt: a.acquiredAt, cost: a.cost, residualValue: a.residualValue, usefulLifeMonths: a.usefulLifeMonths,
      accumulated, bookValue: a.cost - accumulated,
      monthly: Math.round((a.cost - a.residualValue) / a.usefulLifeMonths),
      pendingForPeriod: period ? Math.max(0, depreciationTarget(a, period) - accumulated) : 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Proses akhir bulan: penyusutan + penyesuaian penyisihan (idempoten)
// ---------------------------------------------------------------------------
export async function runMonthEnd(tx: Tx, p: { actor: SessionUser; period: string; now?: Date }) {
  if (!hasAnyRole(p.actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat menjalankan proses akhir bulan");
  if (!/^\d{4}-\d{2}$/.test(p.period)) throw badRequest("Periode tidak valid");
  const now = p.now ?? new Date();
  if (monthIndex(p.period) > monthIndex(periodOf(now))) throw badRequest("Periode belum berjalan");
  const locked = await getLockedThrough(tx);
  if (locked && monthIndex(p.period) <= monthIndex(locked)) throw badRequest(`Periode ${p.period} sudah dikunci`);
  const end = endOfPeriod(p.period);
  const at = end < now ? end : now;
  const unit = await getKspUnit(tx);

  // 1. Penyusutan
  const assets = await tx.fixedAsset.findMany({ where: { status: "AKTIF", acquiredAt: { lte: end } }, include: { depreciations: true } });
  let depTotal = 0;
  const depItems: Array<{ assetId: string; amount: number }> = [];
  for (const a of assets) {
    if (a.depreciations.some((d) => d.period === p.period)) continue;
    const amount = depreciationTarget(a, p.period) - a.depreciations.reduce((s, d) => s + d.amount, 0);
    if (amount > 0) { depItems.push({ assetId: a.id, amount }); depTotal += amount; }
  }
  let depJournalId: string | null = null;
  if (depTotal > 0) {
    const je = await postJournalEntry(tx, {
      businessUnitId: unit.id, date: at, description: `Penyusutan aset tetap periode ${p.period} (${depItems.length} aset)`,
      referenceType: "DEPRECIATION", referenceId: p.period, createdById: p.actor.id,
      lines: [{ accountCode: COA_CODES.BEBAN_PENYUSUTAN, debit: depTotal }, { accountCode: COA_CODES.AKUM_PENYUSUTAN, credit: depTotal }],
    });
    depJournalId = je?.id ?? null;
    for (const d of depItems) await tx.fixedAssetDepreciation.create({ data: { assetId: d.assetId, period: p.period, amount: d.amount, journalEntryId: depJournalId } });
  }

  // 2. Penyisihan piutang: sesuaikan saldo 1209 ke kebutuhan per akhir periode
  const allowance = await computeAllowance(tx, end);
  const current = await accountBalance(tx, COA_CODES.PENYISIHAN_PIUTANG);
  const delta = allowance.required - current;
  if (delta !== 0) {
    await postJournalEntry(tx, {
      businessUnitId: unit.id, date: at,
      description: delta > 0 ? `Penambahan penyisihan piutang periode ${p.period}` : `Pemulihan penyisihan piutang periode ${p.period}`,
      referenceType: "ALLOWANCE", referenceId: p.period, createdById: p.actor.id,
      lines: delta > 0
        ? [{ accountCode: COA_CODES.BEBAN_PENYISIHAN, debit: delta }, { accountCode: COA_CODES.PENYISIHAN_PIUTANG, credit: delta }]
        : [{ accountCode: COA_CODES.PENYISIHAN_PIUTANG, debit: -delta }, { accountCode: COA_CODES.BEBAN_PENYISIHAN, credit: -delta }],
    });
  }

  await logAudit(tx, {
    userId: p.actor.id, role: p.actor.roles.join(","), action: "MONTH_END_PROCESS", entityType: "Period", entityId: p.period,
    details: { depreciation: depTotal, assets: depItems.length, allowanceRequired: allowance.required, allowanceBefore: current, allowanceAdjustment: delta },
  });
  return { period: p.period, depreciation: depTotal, depreciatedAssets: depItems.length, allowanceRequired: allowance.required, allowanceAdjustment: delta };
}

// ---------------------------------------------------------------------------
// Hapus buku pinjaman macet (Ketua): dibebankan ke penyisihan; kekurangan langsung ke beban
// ---------------------------------------------------------------------------
export async function writeOffLoan(tx: Tx, p: { actor: SessionUser; loanId: string; reason: string; now?: Date }) {
  if (!hasAnyRole(p.actor, ["KETUA"])) throw forbidden("Hapus buku hanya dapat diputuskan Ketua");
  const reason = p.reason.trim();
  if (reason.length < 10) throw badRequest("Alasan/dasar keputusan hapus buku wajib diisi (min. 10 karakter)");
  const now = p.now ?? new Date();
  const loan = await tx.loan.findUnique({ where: { id: p.loanId }, include: { member: true } });
  if (!loan) throw notFound("Pinjaman tidak ditemukan");
  if (loan.memberId === p.actor.memberId) throw forbidden("Konflik kepentingan: tidak dapat menghapus buku pinjaman milik sendiri");
  if (loan.status !== "DICAIRKAN" || loan.remainingPrincipal <= 0) throw badRequest("Pinjaman tidak dalam status aktif");
  if (loan.deferredMarginRemaining > 0) throw badRequest("Pinjaman skema margin lama tidak dapat dihapus buku dari aplikasi; hubungi pengembang");
  const row = (await computeAllowance(tx, now)).rows.find((r) => r.id === loan.id);
  if (!row || row.kol !== "MACET") throw badRequest("Hanya pinjaman berkolektibilitas MACET (tunggakan > 180 hari) yang dapat dihapus buku");

  const amount = loan.remainingPrincipal;
  const allow = Math.max(0, await accountBalance(tx, COA_CODES.PENYISIHAN_PIUTANG));
  const fromAllowance = Math.min(allow, amount);
  const ref = { memberId: loan.memberId, loanId: loan.id };
  const lines: JournalLineInput[] = [
    { accountCode: COA_CODES.PENYISIHAN_PIUTANG, debit: fromAllowance, ...ref },
    { accountCode: COA_CODES.BEBAN_PENYISIHAN, debit: amount - fromAllowance, ...ref },
    { accountCode: loan.type === "CASH" ? COA_CODES.PIUTANG_TUNAI : COA_CODES.PIUTANG_MURABAHAH, credit: amount, ...ref },
  ];
  await postJournalEntry(tx, {
    businessUnitId: loan.businessUnitId, date: now, description: `Hapus buku ${loan.loanNumber} (${loan.member.fullName}): ${reason}`,
    referenceType: "WRITE_OFF", referenceId: loan.id, createdById: p.actor.id, lines,
  });
  await tx.loanInstallment.updateMany({ where: { loanId: loan.id, status: { in: ["PENDING", "PARTIAL"] } }, data: { status: "CANCELLED" } });
  const res = await tx.loan.update({ where: { id: loan.id }, data: { status: "DIHAPUSBUKUKAN", remainingPrincipal: 0, writtenOffAt: now, writtenOffAmount: amount } });
  await logAudit(tx, {
    userId: p.actor.id, role: p.actor.roles.join(","), action: "WRITE_OFF_LOAN", entityType: "Loan", entityId: loan.id,
    details: { loanNumber: loan.loanNumber, amount, fromAllowance, reason },
  });
  return { loan: res, amount, fromAllowance, note: `Hak tagih tetap ada; bila kelak dibayar, catat sebagai Pendapatan Lain. ${rp(amount)} dihapus buku.` };
}

// ---------------------------------------------------------------------------
// Kunci / buka kunci periode (tutup buku bulanan)
// ---------------------------------------------------------------------------
export async function lockPeriod(tx: Tx, p: { actor: SessionUser; period: string; note?: string; now?: Date }) {
  if (!hasAnyRole(p.actor, ["BENDAHARA", "KETUA"])) throw forbidden("Hanya Bendahara/Ketua yang dapat mengunci periode");
  if (!/^\d{4}-\d{2}$/.test(p.period)) throw badRequest("Periode tidak valid");
  const now = p.now ?? new Date();
  if (endOfPeriod(p.period) >= now) throw badRequest("Hanya bulan yang sudah berakhir yang dapat dikunci");
  const locked = await getLockedThrough(tx);
  if (locked && monthIndex(p.period) <= monthIndex(locked)) throw badRequest(`Buku sudah terkunci sampai ${locked}`);
  const draft = await tx.payrollBatch.findFirst({ where: { status: "DRAFT", period: { lte: p.period } } });
  if (draft) throw badRequest(`Payroll ${draft.period} masih DRAFT. Posting atau hapus dulu sebelum mengunci.`);
  await tx.bookLock.create({ data: { period: p.period, lockedById: p.actor.id, note: p.note?.trim().slice(0, 300) || null } });
  await logAudit(tx, { userId: p.actor.id, role: p.actor.roles.join(","), action: "LOCK_PERIOD", entityType: "Period", entityId: p.period, details: { note: p.note } });
  return { lockedThrough: p.period };
}

export async function unlockPeriod(tx: Tx, p: { actor: SessionUser; reason: string }) {
  if (!hasAnyRole(p.actor, ["KETUA"])) throw forbidden("Buka kunci periode hanya oleh Ketua");
  const reason = p.reason.trim();
  if (reason.length < 10) throw badRequest("Alasan buka kunci wajib diisi (min. 10 karakter)");
  const last = await tx.bookLock.findFirst({ orderBy: { period: "desc" } });
  if (!last) throw badRequest("Tidak ada periode yang terkunci");
  await tx.bookLock.delete({ where: { period: last.period } });
  await logAudit(tx, { userId: p.actor.id, role: p.actor.roles.join(","), action: "UNLOCK_PERIOD", entityType: "Period", entityId: last.period, details: { reason } });
  return { unlocked: last.period, lockedThrough: await getLockedThrough(tx) };
}

// ---------------------------------------------------------------------------
// Pemulihan pinjaman yang sudah dihapus buku (hak tagih tetap ada):
// kas masuk dicatat sebagai pendapatan pemulihan (4105), tidak menghidupkan kembali piutang.
// ---------------------------------------------------------------------------
export async function recoverWrittenOff(
  tx: Tx,
  p: { actor: SessionUser; loanId: string; amount: number; method: "TUNAI" | "TRANSFER"; referenceNo?: string; cashAccountCode?: string; now?: Date }
) {
  if (!hasAnyRole(p.actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat mencatat penerimaan pemulihan");
  const now = p.now ?? new Date();
  const loan = await tx.loan.findUnique({ where: { id: p.loanId }, include: { member: true } });
  if (!loan) throw notFound("Pinjaman tidak ditemukan");
  if (loan.status !== "DIHAPUSBUKUKAN") throw badRequest("Hanya pinjaman berstatus DIHAPUSBUKUKAN yang dapat dicatat pemulihannya");
  const outstanding = loan.writtenOffAmount - loan.recoveredAmount;
  if (!Number.isInteger(p.amount) || p.amount <= 0) throw badRequest("Nominal pemulihan harus lebih dari nol");
  if (p.amount > outstanding) throw badRequest(`Melebihi sisa yang dihapus buku (${rp(outstanding)})`);
  const ref = p.referenceNo?.trim().slice(0, 100) || "";
  if (p.method === "TRANSFER" && !ref) throw badRequest("Nomor bukti transfer wajib diisi");
  const cash = (await resolveCashAccount(tx, p.cashAccountCode)).code;

  await postJournalEntry(tx, {
    businessUnitId: loan.businessUnitId, date: now,
    description: `Pemulihan pinjaman dihapus buku ${loan.loanNumber} (${loan.member.fullName}) — ${p.method === "TUNAI" ? "Tunai" : "Transfer"}${ref ? ` • ${ref}` : ""}`,
    referenceType: "WRITE_OFF_RECOVERY", referenceId: loan.id, createdById: p.actor.id,
    lines: [
      { accountCode: cash, debit: p.amount, memberId: loan.memberId, loanId: loan.id },
      { accountCode: COA_CODES.PENDAPATAN_PEMULIHAN, credit: p.amount, memberId: loan.memberId, loanId: loan.id },
    ],
  });
  const res = await tx.loan.update({ where: { id: loan.id }, data: { recoveredAmount: { increment: p.amount } } });
  await logAudit(tx, {
    userId: p.actor.id, role: p.actor.roles.join(","), action: "WRITE_OFF_RECOVERY", entityType: "Loan", entityId: loan.id,
    details: { loanNumber: loan.loanNumber, amount: p.amount, method: p.method, referenceNo: ref, remaining: outstanding - p.amount },
  });
  return { loan: res, remaining: outstanding - p.amount };
}

// ---------------------------------------------------------------------------
// Pelepasan aset tetap (dijual atau dihapus karena rusak/hilang):
// Dr Kas (harga jual) + Dr Akumulasi penyusutan aset ini, Cr Aset tetap (harga perolehan);
// selisih → Keuntungan (4106) atau Kerugian (5105) pelepasan aset.
// ---------------------------------------------------------------------------
export async function disposeAsset(
  tx: Tx,
  p: { actor: SessionUser; assetId: string; price: number; note: string; cashAccountCode?: string; now?: Date }
) {
  if (!hasAnyRole(p.actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat mencatat pelepasan aset");
  const now = p.now ?? new Date();
  const note = p.note.trim();
  if (note.length < 5) throw badRequest("Keterangan pelepasan wajib diisi (mis. dijual ke siapa, atau rusak/hilang)");
  if (!Number.isInteger(p.price) || p.price < 0) throw badRequest("Harga jual harus angka ≥ 0 (isi 0 bila dihapus karena rusak/hilang)");
  const asset = await tx.fixedAsset.findUnique({ where: { id: p.assetId }, include: { depreciations: true } });
  if (!asset) throw notFound("Aset tidak ditemukan");
  if (asset.status !== "AKTIF") throw badRequest("Aset sudah tidak aktif");

  const accumulated = asset.depreciations.reduce((s, d) => s + d.amount, 0);
  const bookValue = asset.cost - accumulated;
  const gain = p.price - bookValue;
  const unit = await getKspUnit(tx);
  const lines: JournalLineInput[] = [
    { accountCode: COA_CODES.AKUM_PENYUSUTAN, debit: accumulated },
    { accountCode: COA_CODES.ASET_TETAP, credit: asset.cost },
  ];
  if (p.price > 0) lines.push({ accountCode: (await resolveCashAccount(tx, p.cashAccountCode)).code, debit: p.price });
  if (gain > 0) lines.push({ accountCode: COA_CODES.LABA_PELEPASAN_ASET, credit: gain });
  if (gain < 0) lines.push({ accountCode: COA_CODES.RUGI_PELEPASAN_ASET, debit: -gain });
  await postJournalEntry(tx, {
    businessUnitId: unit.id, date: now,
    description: `${p.price > 0 ? "Penjualan" : "Penghapusan"} aset tetap: ${asset.name} — ${note}`,
    referenceType: "ASSET_DISPOSAL", referenceId: asset.id, createdById: p.actor.id, lines,
  });
  const res = await tx.fixedAsset.update({ where: { id: asset.id }, data: { status: "DILEPAS", disposedAt: now, disposalPrice: p.price, disposalNote: note.slice(0, 300) } });
  await logAudit(tx, {
    userId: p.actor.id, role: p.actor.roles.join(","), action: "DISPOSE_ASSET", entityType: "FixedAsset", entityId: asset.id,
    details: { name: asset.name, cost: asset.cost, accumulated, bookValue, price: p.price, gain, note },
  });
  return { asset: res, bookValue, gain };
}