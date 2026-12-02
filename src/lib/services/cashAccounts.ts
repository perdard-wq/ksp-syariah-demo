import { Prisma, PrismaClient } from "@prisma/client";
import { endOfPeriod } from "../accounting";
import { logAudit } from "../audit";
import { hasAnyRole, type SessionUser } from "../roles";
import { badRequest, forbidden, notFound } from "./errors";

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaClient;

const MANAGERS = ["BENDAHARA", "KETUA"] as const;

/** Saldo akun kas (debit − kredit) s.d. tanggal tertentu (default: semua). */
export async function cashBalance(db: Db, code: string, until?: Date) {
  const agg = await db.journalLine.aggregate({
    where: { account: { code }, ...(until ? { journalEntry: { date: { lte: until } } } : {}) },
    _sum: { debit: true, credit: true },
  });
  return (agg._sum.debit ?? 0) - (agg._sum.credit ?? 0);
}

export async function listCashAccounts(db: Db, opts: { includeInactive?: boolean } = {}) {
  const rows = await db.cashAccount.findMany({
    where: opts.includeInactive ? {} : { isActive: true },
    orderBy: [{ isDefault: "desc" }, { code: "asc" }],
    include: { reconciliations: { orderBy: { period: "desc" }, take: 1 } },
  });
  return Promise.all(rows.map(async (r) => ({ ...r, balance: await cashBalance(db, r.code), lastReconciliation: r.reconciliations[0] ?? null })));
}

/**
 * Tentukan rekening kas yang dipakai transaksi: kode yang dipilih (harus aktif),
 * atau rekening utama (isDefault) bila tidak dipilih.
 */
export async function resolveCashAccount(tx: Tx, code?: string | null) {
  if (code) {
    const acc = await tx.cashAccount.findUnique({ where: { code } });
    if (!acc || !acc.isActive) throw badRequest("Rekening kas/bank tidak ditemukan atau sudah nonaktif");
    return acc;
  }
  const def = (await tx.cashAccount.findFirst({ where: { isDefault: true, isActive: true } })) ?? (await tx.cashAccount.findFirst({ where: { isActive: true }, orderBy: { code: "asc" } }));
  if (!def) throw badRequest("Belum ada rekening kas/bank aktif");
  return def;
}

export interface CashAccountInput {
  label: string;
  kind: "TUNAI" | "BANK";
  bankName?: string | null;
  accountNumber?: string | null;
  isSyariah: boolean;
}

function clean(d: CashAccountInput, requireBankName = true) {
  const label = d.label.trim();
  if (label.length < 3) throw badRequest("Nama rekening minimal 3 karakter");
  // Rekening utama bawaan (1101) dibuat tanpa nama bank; nama bank hanya wajib saat menambah rekening baru
  if (requireBankName && d.kind === "BANK" && !d.bankName?.trim()) throw badRequest("Nama bank wajib diisi untuk rekening bank");
  return {
    label: label.slice(0, 80),
    kind: d.kind,
    bankName: d.kind === "BANK" ? d.bankName?.trim().slice(0, 60) || null : null,
    accountNumber: d.kind === "BANK" ? d.accountNumber?.trim().slice(0, 40) || null : null,
    // Kas tunai tidak menghasilkan bunga/bagi hasil
    isSyariah: d.kind === "TUNAI" ? true : d.isSyariah,
  };
}

/** Tambah rekening: dibuatkan akun COA 11xx baru (1102, 1103, …). */
export async function createCashAccount(tx: Tx, actor: SessionUser, d: CashAccountInput) {
  if (!hasAnyRole(actor, [...MANAGERS])) throw forbidden("Hanya Bendahara/Ketua yang dapat menambah rekening");
  const data = clean(d);
  const used = new Set((await tx.account.findMany({ where: { code: { startsWith: "11" } }, select: { code: true } })).map((a) => a.code));
  let code = "";
  for (let n = 1102; n <= 1199; n++) if (!used.has(String(n))) { code = String(n); break; }
  if (!code) throw badRequest("Jumlah rekening sudah maksimal");
  await tx.account.create({ data: { code, name: data.kind === "BANK" ? `Bank ${data.bankName} - ${data.label}` : `Kas Tunai - ${data.label}`, category: "ASSET", normalBalance: "DEBIT" } });
  const acc = await tx.cashAccount.create({ data: { code, ...data } });
  await logAudit(tx, { userId: actor.id, role: actor.roles.join(","), action: "CREATE_CASH_ACCOUNT", entityType: "CashAccount", entityId: code, details: data });
  return acc;
}

export async function updateCashAccount(
  tx: Tx,
  actor: SessionUser,
  code: string,
  d: Partial<CashAccountInput> & { isDefault?: boolean; isActive?: boolean }
) {
  if (!hasAnyRole(actor, [...MANAGERS])) throw forbidden("Hanya Bendahara/Ketua yang dapat mengubah rekening");
  const cur = await tx.cashAccount.findUnique({ where: { code } });
  if (!cur) throw notFound("Rekening tidak ditemukan");
  const data = clean({
    label: d.label ?? cur.label,
    kind: (d.kind ?? cur.kind) as "TUNAI" | "BANK",
    bankName: d.bankName !== undefined ? d.bankName : cur.bankName,
    accountNumber: d.accountNumber !== undefined ? d.accountNumber : cur.accountNumber,
    isSyariah: d.isSyariah ?? cur.isSyariah,
  }, false);
  let isActive = d.isActive ?? cur.isActive;
  let isDefault = d.isDefault ?? cur.isDefault;
  if (!isActive) {
    if (cur.isDefault || isDefault) throw badRequest("Rekening utama tidak dapat dinonaktifkan. Jadikan rekening lain sebagai utama terlebih dahulu.");
    const bal = await cashBalance(tx, code);
    if (bal !== 0) throw badRequest(`Saldo rekening masih Rp ${bal.toLocaleString("id-ID")}. Pindahkan dulu saldonya (Mutasi Antar Rekening) sebelum dinonaktifkan.`);
    isDefault = false;
  }
  if (isDefault && !cur.isDefault) {
    if (!isActive) isActive = true;
    await tx.cashAccount.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
  }
  if (!isDefault && cur.isDefault && d.isDefault === false) throw badRequest("Pilih rekening lain sebagai utama; rekening utama tidak bisa dikosongkan");
  const res = await tx.cashAccount.update({ where: { code }, data: { ...data, isActive, isDefault } });
  const accName = data.kind === "TUNAI" ? `Kas Tunai - ${data.label}` : data.bankName ? `Bank ${data.bankName} - ${data.label}` : data.label;
  await tx.account.update({ where: { code }, data: { name: accName } });
  await logAudit(tx, { userId: actor.id, role: actor.roles.join(","), action: "UPDATE_CASH_ACCOUNT", entityType: "CashAccount", entityId: code, details: { from: cur, to: res } });
  return res;
}

/**
 * Rekonsiliasi bank: bandingkan saldo rekening koran akhir bulan dengan saldo buku (akun 11xx).
 * Selisih ditindaklanjuti dengan transaksi Buku Kas (mis. biaya admin / bagi hasil yang belum dicatat).
 */
export async function saveReconciliation(
  tx: Tx,
  actor: SessionUser,
  p: { code: string; period: string; statementBalance: number; note?: string }
) {
  if (!hasAnyRole(actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat mencatat rekonsiliasi bank");
  if (!/^\d{4}-\d{2}$/.test(p.period)) throw badRequest("Periode tidak valid");
  if (endOfPeriod(p.period) > new Date(Date.now() + 31 * 86400000)) throw badRequest("Periode rekonsiliasi belum berjalan");
  const acc = await tx.cashAccount.findUnique({ where: { code: p.code } });
  if (!acc) throw notFound("Rekening tidak ditemukan");
  const ledgerBalance = await cashBalance(tx, p.code, endOfPeriod(p.period));
  const difference = p.statementBalance - ledgerBalance;
  const note = p.note?.trim().slice(0, 300) || null;
  if (difference !== 0 && !note) throw badRequest("Ada selisih: jelaskan penyebabnya di catatan (mis. biaya admin bank belum dicatat)");
  const rec = await tx.bankReconciliation.upsert({
    where: { cashAccountCode_period: { cashAccountCode: p.code, period: p.period } },
    update: { statementBalance: p.statementBalance, ledgerBalance, difference, note, recordedById: actor.id, createdAt: new Date() },
    create: { cashAccountCode: p.code, period: p.period, statementBalance: p.statementBalance, ledgerBalance, difference, note, recordedById: actor.id },
  });
  await logAudit(tx, { userId: actor.id, role: actor.roles.join(","), action: "BANK_RECONCILIATION", entityType: "CashAccount", entityId: p.code, details: { period: p.period, statementBalance: p.statementBalance, ledgerBalance, difference, note } });
  return rec;
}
