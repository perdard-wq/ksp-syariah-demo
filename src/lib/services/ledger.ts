import { Prisma } from "@prisma/client";
import { COA_CODES, postJournalEntry } from "../accounting";
import { logAudit, notifyUser } from "../audit";
import type { AppRole, SessionUser } from "../roles";
import { resolveCashAccount } from "./cashAccounts";
import { badRequest, notFound, ServiceError } from "./errors";

type Tx = Prisma.TransactionClient;

export async function getKspUnit(tx: Tx) {
  const unit = await tx.businessUnit.findUnique({ where: { code: "KSP_SYARIAH" } });
  if (!unit) throw new ServiceError(500, "Unit Simpan Pinjam belum diinisialisasi (jalankan seed)");
  return unit;
}

/** Kirim notifikasi ke semua user aktif yang memiliki salah satu peran. */
export async function notifyRoles(tx: Tx, roles: AppRole[], title: string, message: string, excludeUserId?: string) {
  const users = await tx.user.findMany({
    where: { isActive: true, roles: { some: { role: { in: roles } } } },
    select: { id: true },
  });
  for (const u of users) {
    if (u.id === excludeUserId) continue;
    await notifyUser(tx, { userId: u.id, title, message });
  }
}

export const SAVING_COA = {
  POKOK: COA_CODES.SIMPANAN_POKOK,
  WAJIB: COA_CODES.SIMPANAN_WAJIB,
  SUKARELA: COA_CODES.SIMPANAN_SUKARELA,
} as const;

export type SavingType = keyof typeof SAVING_COA;

export async function recordSavingTransaction(
  tx: Tx,
  p: {
    actor: SessionUser;
    memberId: string;
    type: SavingType;
    direction: "DEPOSIT" | "WITHDRAW";
    amount: number;
    description: string;
    at?: Date;
    referenceNo?: string;
    cashAccountCode?: string;
  }
) {
  if (p.amount <= 0) throw badRequest("Nominal harus lebih dari nol");
  const at = p.at ?? new Date();
  const unit = await getKspUnit(tx);
  const cash = (await resolveCashAccount(tx, p.cashAccountCode)).code;
  const account = await tx.savingAccount.findUnique({
    where: { memberId_type: { memberId: p.memberId, type: p.type } },
    include: { member: true },
  });
  if (!account) throw notFound("Rekening simpanan anggota tidak ditemukan");
  if (p.direction === "WITHDRAW") {
    // Aturan Bendahara: Wajib (dan Pokok) hanya bisa diambil saat pensiun/pindah melalui proses Pegawai Keluar
    if (p.type !== "SUKARELA") {
      throw badRequest("Simpanan Pokok/Wajib hanya dapat dicairkan saat pegawai pindah/pensiun melalui menu Pegawai Keluar. Penarikan biasa hanya untuk Simpanan Sukarela.");
    }
    if (account.balance < p.amount) throw badRequest("Saldo simpanan tidak mencukupi untuk penarikan");
  }

  const newBalance = p.direction === "DEPOSIT" ? account.balance + p.amount : account.balance - p.amount;
  await tx.savingAccount.update({ where: { id: account.id }, data: { balance: newBalance } });

  const savingTx = await tx.savingTransaction.create({
    data: {
      savingAccountId: account.id,
      direction: p.direction,
      amount: p.amount,
      description: p.description,
      referenceNo: p.referenceNo,
      recordedById: p.actor.id,
      occurredAt: at,
    },
  });

  const coa = SAVING_COA[p.type];
  await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `${p.direction === "DEPOSIT" ? "Setoran" : "Penarikan"} Simpanan ${p.type} - ${account.member.fullName}`,
    referenceType: "SAVING_TX",
    referenceId: savingTx.id,
    createdById: p.actor.id,
    lines:
      p.direction === "DEPOSIT"
        ? [
            { accountCode: cash, debit: p.amount, memberId: p.memberId },
            { accountCode: coa, credit: p.amount, memberId: p.memberId },
          ]
        : [
            { accountCode: coa, debit: p.amount, memberId: p.memberId },
            { accountCode: cash, credit: p.amount, memberId: p.memberId },
          ],
  });

  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: `SAVING_${p.direction}`,
    entityType: "SavingTransaction",
    entityId: savingTx.id,
    details: { memberId: p.memberId, type: p.type, amount: p.amount },
  });

  return savingTx;
}

/** Saldo akun menurut saldo normalnya (DEBIT: debit−kredit; KREDIT: kredit−debit), opsional per anggota. */
export async function accountBalance(tx: Tx, code: string, memberId?: string) {
  const acc = await tx.account.findUnique({ where: { code } });
  if (!acc) return 0;
  const agg = await tx.journalLine.aggregate({
    where: { accountId: acc.id, ...(memberId ? { memberId } : {}) },
    _sum: { debit: true, credit: true },
  });
  const d = agg._sum.debit ?? 0;
  const c = agg._sum.credit ?? 0;
  return acc.normalBalance === "DEBIT" ? d - c : c - d;
}

const rpx = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

/**
 * Kategori Buku Kas -> akun lawan & arah yang diizinkan.
 * Prinsip: kas masuk ≠ selalu pendapatan, kas keluar ≠ selalu beban.
 * - Dana Sosial / Dana Pengurus / Dana Pendidikan / Dana Pembangunan adalah dana titipan (liabilitas):
 *   penyalurannya MENGURANGI dana tsb, bukan beban, dan tidak boleh melebihi saldonya.
 * - Pembelian peralatan/aset dicatat sebagai Aset Tetap (1301), bukan beban.
 * - Pembayaran SHU anggota TIDAK lewat Buku Kas, tetapi menu SHU (per anggota, mengurangi Utang SHU 2104).
 * - Bagi hasil bank SYARIAH = pendapatan (4102); bunga bank KONVENSIONAL = dana non-halal (2108, Dana Kebajikan),
 *   tidak boleh menjadi pendapatan/SHU dan hanya boleh disalurkan untuk kepentingan umum.
 * - Mutasi antar rekening hanya memindahkan saldo (Dr rekening tujuan, Cr rekening asal).
 */
export const CASH_CATEGORIES = {
  SALDO_AWAL: { accountCode: COA_CODES.EKUITAS_SALDO_AWAL, directions: ["IN"], label: "Saldo Awal Kas", fund: false },
  OPERASIONAL: { accountCode: COA_CODES.BEBAN_OPERASIONAL, directions: ["OUT"], label: "Biaya Operasional / ATK", fund: false },
  ADMIN_BANK: { accountCode: COA_CODES.BEBAN_ADMIN_BANK, directions: ["OUT"], label: "Biaya Admin Bank", fund: false },
  BAGI_HASIL_BANK: { accountCode: COA_CODES.PENDAPATAN_LAIN, directions: ["IN"], label: "Bagi Hasil / Bunga dari Bank", fund: false },
  PENDAPATAN_LAIN: { accountCode: COA_CODES.PENDAPATAN_LAIN, directions: ["IN"], label: "Pendapatan Lain (halal)", fund: false },
  NON_HALAL_KELUAR: { accountCode: COA_CODES.DANA_NON_HALAL, directions: ["OUT"], label: "Penyaluran Dana Non-Halal (kepentingan umum)", fund: true },
  MUTASI_ANTAR_REKENING: { accountCode: COA_CODES.KAS_BANK, directions: ["OUT"], label: "Mutasi Antar Rekening", fund: false },
  BEBAN_LAIN: { accountCode: COA_CODES.BEBAN_OPERASIONAL, directions: ["OUT"], label: "Beban Lain-lain", fund: false },
  DANA_SOSIAL_MASUK: { accountCode: COA_CODES.DANA_SOSIAL, directions: ["IN"], label: "Penerimaan Dana Sosial / Infaq", fund: true },
  DANA_SOSIAL_KELUAR: { accountCode: COA_CODES.DANA_SOSIAL, directions: ["OUT"], label: "Penyaluran Dana Sosial / Qardhul Hasan", fund: true },
  DANA_PENGURUS_KELUAR: { accountCode: COA_CODES.DANA_PENGURUS, directions: ["OUT"], label: "Penyaluran Dana Pengurus & Pengelola", fund: true },
  DANA_PENDIDIKAN_KELUAR: { accountCode: COA_CODES.DANA_PENDIDIKAN, directions: ["OUT"], label: "Penggunaan Dana Pendidikan", fund: true },
  DANA_PEMBANGUNAN_KELUAR: { accountCode: COA_CODES.DANA_PEMBANGUNAN, directions: ["OUT"], label: "Penggunaan Dana Pembangunan Daerah Kerja", fund: true },
  ASET_TETAP_BELI: { accountCode: COA_CODES.ASET_TETAP, directions: ["OUT"], label: "Pembelian Aset Tetap / Peralatan", fund: false },
} as const;

export type CashCategory = keyof typeof CASH_CATEGORIES;

export async function recordCashTransaction(
  tx: Tx,
  p: {
    actor: SessionUser;
    direction: "IN" | "OUT";
    category: CashCategory;
    amount: number;
    description: string;
    referenceNo?: string;
    at?: Date;
    /** rekening kas/bank yang dipakai (default: rekening utama) */
    cashAccountCode?: string;
    /** khusus MUTASI_ANTAR_REKENING: rekening tujuan */
    targetCashAccountCode?: string;
    /** khusus ASET_TETAP_BELI: masa manfaat (bulan) & nilai sisa */
    usefulLifeMonths?: number;
    residualValue?: number;
  }
) {
  const cat = CASH_CATEGORIES[p.category];
  if (!(cat.directions as readonly string[]).includes(p.direction)) {
    throw badRequest(`Kategori ${cat.label} hanya untuk kas ${cat.directions.join("/") === "IN" ? "MASUK" : "KELUAR"}`);
  }
  if (p.amount <= 0) throw badRequest("Nominal harus lebih dari nol");
  const at = p.at ?? new Date();
  const unit = await getKspUnit(tx);
  const cashAcc = await resolveCashAccount(tx, p.cashAccountCode);
  const cash = cashAcc.code;

  // Akun lawan: sebagian besar tetap per kategori; beberapa ditentukan oleh rekening yang dipakai
  let counter: string = cat.accountCode;
  let label: string = cat.label;
  if (p.category === "BAGI_HASIL_BANK") {
    if (cashAcc.kind !== "BANK") throw badRequest("Bagi hasil/bunga hanya dari rekening bank");
    counter = cashAcc.isSyariah ? COA_CODES.PENDAPATAN_LAIN : COA_CODES.DANA_NON_HALAL;
    label = cashAcc.isSyariah ? "Bagi Hasil Bank Syariah" : "Bunga Bank Konvensional (dana non-halal)";
  }
  if (p.category === "MUTASI_ANTAR_REKENING") {
    const target = await resolveCashAccount(tx, p.targetCashAccountCode || "__none__").catch(() => null);
    if (!target || !p.targetCashAccountCode) throw badRequest("Pilih rekening tujuan mutasi");
    if (target.code === cash) throw badRequest("Rekening asal dan tujuan tidak boleh sama");
    counter = target.code;
    label = `Mutasi ke ${target.label}`;
  }
  if (cat.fund && p.direction === "OUT") {
    const saldo = await accountBalance(tx, counter);
    if (p.amount > saldo) throw badRequest(`Saldo ${cat.label.replace(/^(Penyaluran|Penggunaan) /, "")} tidak mencukupi (tersedia ${rpx(saldo)})`);
  }
  if (p.direction === "OUT") {
    const available = await accountBalance(tx, cash);
    if (p.amount > available) throw badRequest(`Saldo ${cashAcc.label} tidak mencukupi (tersedia ${rpx(available)})`);
  }
  if (p.category === "ASET_TETAP_BELI") {
    if (!p.usefulLifeMonths || p.usefulLifeMonths < 12 || p.usefulLifeMonths > 600) throw badRequest("Isi masa manfaat aset (12–600 bulan)");
    if ((p.residualValue ?? 0) < 0 || (p.residualValue ?? 0) >= p.amount) throw badRequest("Nilai sisa harus ≥ 0 dan lebih kecil dari harga perolehan");
  }

  const description = p.description.trim();
  const cashTx = await tx.cashTransaction.create({
    data: {
      businessUnitId: unit.id,
      direction: p.direction,
      category: p.category,
      accountCode: counter,
      cashAccountCode: cash,
      amount: p.amount,
      description,
      referenceNo: p.referenceNo?.trim() || null,
      recordedById: p.actor.id,
      occurredAt: at,
    },
  });

  if (p.category === "ASET_TETAP_BELI") {
    await tx.fixedAsset.create({
      data: { name: description.slice(0, 150), acquiredAt: at, cost: p.amount, residualValue: p.residualValue ?? 0, usefulLifeMonths: p.usefulLifeMonths!, cashTransactionId: cashTx.id },
    });
  }

  await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `Buku Kas (${label}): ${description}`,
    referenceType: "CASH_TX",
    referenceId: cashTx.id,
    createdById: p.actor.id,
    lines:
      p.direction === "IN"
        ? [
            { accountCode: cash, debit: p.amount },
            { accountCode: counter, credit: p.amount },
          ]
        : [
            { accountCode: counter, debit: p.amount },
            { accountCode: cash, credit: p.amount },
          ],
  });

  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: `CASH_${p.direction}`,
    entityType: "CashTransaction",
    entityId: cashTx.id,
    details: { category: p.category, amount: p.amount, cashAccount: cash, counter },
  });

  return cashTx;
}

/** Tukar debit/kredit seluruh baris jurnal asal → jurnal balik (koreksi) yang dapat ditelusuri. */
async function postReversalJournal(tx: Tx, p: { referenceType: string; referenceId: string; newReferenceId: string; actor: SessionUser; at: Date; description: string }) {
  const orig = await tx.journalEntry.findFirst({
    where: { referenceType: p.referenceType, referenceId: p.referenceId },
    include: { lines: { include: { account: true } } },
  });
  if (!orig) throw badRequest("Jurnal asal tidak ditemukan; transaksi ini tidak dapat dikoreksi dari aplikasi");
  return postJournalEntry(tx, {
    businessUnitId: orig.businessUnitId,
    date: p.at,
    description: `${p.description} [membalik ${orig.entryNumber}]`,
    referenceType: `${p.referenceType}_REVERSAL`,
    referenceId: p.newReferenceId,
    createdById: p.actor.id,
    lines: orig.lines.map((l) => ({
      accountCode: l.account.code,
      debit: l.credit,
      credit: l.debit,
      memberId: l.memberId ?? undefined,
      loanId: l.loanId ?? undefined,
    })),
  });
}

function checkReason(reason: string) {
  const r = reason.trim();
  if (r.length < 5) throw badRequest("Alasan koreksi wajib diisi (min. 5 karakter)");
  return r.slice(0, 300);
}

/**
 * Koreksi transaksi Buku Kas: transaksi asal TIDAK dihapus. Dibuat transaksi & jurnal balik
 * yang menunjuk ke transaksi asal, lalu Bendahara mencatat ulang transaksi yang benar bila perlu.
 */
export async function reverseCashTransaction(tx: Tx, p: { actor: SessionUser; id: string; reason: string; at?: Date }) {
  const reason = checkReason(p.reason);
  const at = p.at ?? new Date();
  const orig = await tx.cashTransaction.findUnique({ where: { id: p.id } });
  if (!orig) throw notFound("Transaksi kas tidak ditemukan");
  if (orig.reversalOfId) throw badRequest("Transaksi koreksi tidak dapat dikoreksi lagi");
  if (orig.reversedAt) throw badRequest("Transaksi ini sudah dikoreksi");

  // Membalik penerimaan dana titipan (Dana Sosial / non-halal) tidak boleh membuat saldo dana negatif
  const FUND_ACCOUNTS: string[] = [COA_CODES.DANA_SOSIAL, COA_CODES.DANA_NON_HALAL];
  if (orig.direction === "IN" && FUND_ACCOUNTS.includes(orig.accountCode)) {
    const saldo = await accountBalance(tx, orig.accountCode);
    if (orig.amount > saldo) throw badRequest(`Saldo dana tinggal ${rpx(saldo)}; sebagian sudah disalurkan sehingga penerimaan ini tidak dapat dibalik`);
  }
  // Membalik kas masuk / mutasi tidak boleh membuat saldo rekening negatif
  const drained = orig.direction === "IN" ? orig.cashAccountCode : orig.category === "MUTASI_ANTAR_REKENING" ? orig.accountCode : null;
  if (drained) {
    const saldo = await accountBalance(tx, drained);
    if (orig.amount > saldo) throw badRequest(`Saldo rekening tinggal ${rpx(saldo)}; transaksi ini tidak dapat dibalik`);
  }
  // Pembelian aset tetap: aset ikut dibatalkan, kecuali sudah disusutkan
  if (orig.category === "ASET_TETAP_BELI") {
    const asset = await tx.fixedAsset.findUnique({ where: { cashTransactionId: orig.id }, include: { depreciations: true } });
    if (asset?.depreciations.length) throw badRequest("Aset ini sudah disusutkan; koreksi pembelian tidak dapat dilakukan dari aplikasi");
    if (asset) await tx.fixedAsset.update({ where: { id: asset.id }, data: { status: "DIBATALKAN" } });
  }

  await tx.cashTransaction.update({ where: { id: orig.id }, data: { reversedAt: at, reversalReason: reason } });
  const rev = await tx.cashTransaction.create({
    data: {
      businessUnitId: orig.businessUnitId,
      direction: orig.direction === "IN" ? "OUT" : "IN",
      category: orig.category,
      accountCode: orig.accountCode,
      cashAccountCode: orig.cashAccountCode,
      amount: orig.amount,
      description: `KOREKSI: ${reason} (membatalkan "${orig.description}")`,
      referenceNo: orig.referenceNo,
      recordedById: p.actor.id,
      occurredAt: at,
      reversalOfId: orig.id,
    },
  });
  await postReversalJournal(tx, { referenceType: "CASH_TX", referenceId: orig.id, newReferenceId: rev.id, actor: p.actor, at, description: `Koreksi Buku Kas: ${reason}` });
  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "REVERSE_CASH_TX",
    entityType: "CashTransaction",
    entityId: orig.id,
    details: { reversalId: rev.id, amount: orig.amount, category: orig.category, reason },
  });
  return rev;
}

/** Koreksi transaksi simpanan yang dicatat manual (bukan dari payroll/migrasi/keluar). */
export async function reverseSavingTransaction(tx: Tx, p: { actor: SessionUser; id: string; reason: string; at?: Date }) {
  const reason = checkReason(p.reason);
  const at = p.at ?? new Date();
  const orig = await tx.savingTransaction.findUnique({ where: { id: p.id }, include: { savingAccount: { include: { member: true } } } });
  if (!orig) throw notFound("Transaksi simpanan tidak ditemukan");
  if (orig.reversalOfId) throw badRequest("Transaksi koreksi tidak dapat dikoreksi lagi");
  if (orig.reversedAt) throw badRequest("Transaksi ini sudah dikoreksi");
  if (orig.direction !== "DEPOSIT" && orig.direction !== "WITHDRAW") throw badRequest("Saldo awal migrasi dikoreksi lewat menu Migrasi Saldo");
  const hasOwnJournal = await tx.journalEntry.count({ where: { referenceType: "SAVING_TX", referenceId: orig.id } });
  if (!hasOwnJournal) throw badRequest("Transaksi ini berasal dari proses otomatis (payroll/pegawai keluar) dan tidak dapat dikoreksi satu per satu");

  const acc = orig.savingAccount;
  const delta = orig.direction === "DEPOSIT" ? -orig.amount : orig.amount;
  if (acc.balance + delta < 0) throw badRequest(`Saldo simpanan ${acc.type} anggota tinggal ${rpx(acc.balance)}; setoran ini sudah terpakai sehingga tidak dapat dibalik`);

  await tx.savingAccount.update({ where: { id: acc.id }, data: { balance: acc.balance + delta } });
  await tx.savingTransaction.update({ where: { id: orig.id }, data: { reversedAt: at, reversalReason: reason } });
  const rev = await tx.savingTransaction.create({
    data: {
      savingAccountId: acc.id,
      direction: orig.direction === "DEPOSIT" ? "WITHDRAW" : "DEPOSIT",
      amount: orig.amount,
      description: `KOREKSI: ${reason} (membatalkan "${orig.description}")`,
      referenceNo: orig.referenceNo,
      recordedById: p.actor.id,
      occurredAt: at,
      reversalOfId: orig.id,
    },
  });
  await postReversalJournal(tx, {
    referenceType: "SAVING_TX",
    referenceId: orig.id,
    newReferenceId: rev.id,
    actor: p.actor,
    at,
    description: `Koreksi Simpanan ${acc.type} - ${acc.member.fullName}: ${reason}`,
  });
  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "REVERSE_SAVING_TX",
    entityType: "SavingTransaction",
    entityId: orig.id,
    details: { reversalId: rev.id, memberId: acc.memberId, type: acc.type, amount: orig.amount, reason },
  });
  return rev;
}
