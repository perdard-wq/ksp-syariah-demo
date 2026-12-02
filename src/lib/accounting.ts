import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { ServiceError } from "./services/errors";

export const COA_CODES = {
  KAS_BANK: "1101",
  PIUTANG_TUNAI: "1201",
  PIUTANG_MURABAHAH: "1202",
  PIUTANG_KANTOR: "1203",
  PENYISIHAN_PIUTANG: "1209",
  ASET_TETAP: "1301",
  AKUM_PENYUSUTAN: "1302",
  DANA_NON_HALAL: "2108",
  BEBAN_PENYISIHAN: "5103",
  BEBAN_PENYUSUTAN: "5104",
  SIMPANAN_SUKARELA: "2101",
  MARGIN_TANGGUHAN: "2102",
  DANA_SOSIAL: "2103",
  UTANG_SHU_ANGGOTA: "2104",
  DANA_PENGURUS: "2105",
  DANA_PENDIDIKAN: "2106",
  DANA_PEMBANGUNAN: "2107",
  SIMPANAN_POKOK: "3101",
  SIMPANAN_WAJIB: "3102",
  LABA_DITAHAN_PEMBIAYAAN: "3201",
  CADANGAN_KOPERASI: "3202",
  EKUITAS_SALDO_AWAL: "3301",
  PENDAPATAN_MARGIN_MURABAHAH: "4101",
  PENDAPATAN_LAIN: "4102",
  PENDAPATAN_ADMIN: "4103",
  PENDAPATAN_JASA_PEMBIAYAAN: "4104",
  PENDAPATAN_PEMULIHAN: "4105",
  LABA_PELEPASAN_ASET: "4106",
  RUGI_PELEPASAN_ASET: "5105",
  BEBAN_OPERASIONAL: "5101",
  BEBAN_ADMIN_BANK: "5102",
} as const;

/** Daftar COA lengkap (dipakai seed). Akun 2103-2107 & 3202 juga dibuat oleh migrasi SQL. */
export const CHART_OF_ACCOUNTS = [
  { code: "1101", name: "Kas & Bank Koperasi", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1201", name: "Piutang Pembiayaan Tunai", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1202", name: "Piutang Pembiayaan Barang", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1203", name: "Piutang Pinjaman Kantor", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1209", name: "Penyisihan Piutang Tak Tertagih", category: "ASSET", normalBalance: "CREDIT" },
  { code: "1301", name: "Aset Tetap / Peralatan Kantor", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1302", name: "Akumulasi Penyusutan Aset Tetap", category: "ASSET", normalBalance: "CREDIT" },
  { code: "2101", name: "Simpanan Sukarela Anggota", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2102", name: "Margin Tangguhan (skema lama, data impor)", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2103", name: "Dana Sosial & Kebajikan / Qardhul Hasan", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2104", name: "Utang Pembagian SHU Anggota", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2105", name: "Dana Pengurus & Pengelola (Alokasi SHU)", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2106", name: "Dana Pendidikan Perkoperasian", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2107", name: "Dana Pembangunan Daerah Kerja", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2108", name: "Dana Kebajikan - Penerimaan Non-Halal", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "3101", name: "Simpanan Pokok Anggota", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3102", name: "Simpanan Wajib Anggota", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3201", name: "Laba Ditahan Pembiayaan", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3202", name: "Cadangan Koperasi (Alokasi SHU)", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3301", name: "Ekuitas Saldo Awal / Penyeimbang", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "4101", name: "Pendapatan Margin (skema lama, data impor)", category: "REVENUE", normalBalance: "CREDIT" },
  { code: "4102", name: "Pendapatan Bagi Hasil Bank Syariah / Lain-lain", category: "REVENUE", normalBalance: "CREDIT" },
  { code: "4103", name: "Pendapatan Administrasi Pinjaman", category: "REVENUE", normalBalance: "CREDIT" },
  { code: "4104", name: "Pendapatan Jasa Pembiayaan", category: "REVENUE", normalBalance: "CREDIT" },
  { code: "4105", name: "Pendapatan Pemulihan Piutang Dihapusbukukan", category: "REVENUE", normalBalance: "CREDIT" },
  { code: "4106", name: "Keuntungan Pelepasan Aset Tetap", category: "REVENUE", normalBalance: "CREDIT" },
  { code: "5101", name: "Beban Operasional & ATK", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "5102", name: "Beban Administrasi Bank", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "5103", name: "Beban Penyisihan Piutang", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "5104", name: "Beban Penyusutan Aset Tetap", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "5105", name: "Kerugian Pelepasan Aset Tetap", category: "EXPENSE", normalBalance: "DEBIT" },
] as const;

/** Akun kas & setara kas = semua akun 11xx (satu per rekening kas/bank). */
export const isCashAccountCode = (code: string) => /^11\d\d$/.test(code);

/** Akhir bulan (23:59:59.999 waktu lokal) untuk periode YYYY-MM. */
export function endOfPeriod(period: string) {
  const [y, m] = period.split("-").map(Number);
  return new Date(y, m, 0, 23, 59, 59, 999);
}

/** Periode terakhir yang dikunci (tutup buku), atau null. */
export async function getLockedThrough(tx: Prisma.TransactionClient): Promise<string | null> {
  const last = await tx.bookLock.findFirst({ orderBy: { period: "desc" } });
  return last?.period ?? null;
}

export interface JournalLineInput {
  accountCode: string;
  debit?: number;
  credit?: number;
  memberId?: string;
  loanId?: string;
}

function makeEntryNumber(date: Date): string {
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  return `JRN-${ymd}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function postJournalEntry(
  tx: Prisma.TransactionClient,
  params: {
    businessUnitId: string;
    date?: Date;
    description: string;
    referenceType: string;
    referenceId?: string;
    createdById?: string;
    lines: JournalLineInput[];
  }
) {
  for (const l of params.lines) {
    if ((l.debit ?? 0) < 0 || (l.credit ?? 0) < 0) {
      throw new Error(`Nominal jurnal negatif pada akun ${l.accountCode}`);
    }
  }
  const totalDebit = params.lines.reduce((s, l) => s + (l.debit ?? 0), 0);
  const totalCredit = params.lines.reduce((s, l) => s + (l.credit ?? 0), 0);

  if (totalDebit !== totalCredit) {
    throw new Error(
      `Jurnal tidak seimbang: Debit (${totalDebit}) !== Kredit (${totalCredit})`
    );
  }
  if (totalDebit === 0) {
    return null;
  }

  // Kunci periode: jurnal tidak boleh masuk ke bulan yang sudah ditutup (kecuali jurnal penutup SHU akhir tahun
  // dan pembatalannya oleh Ketua, yang memang bertanggal 31 Desember tahun buku)
  const entryDate = params.date ?? new Date();
  const locked = await getLockedThrough(tx);
  const lockExempt = params.referenceType === "SHU_CLOSING" || params.referenceType === "SHU_CLOSING_REVERSAL";
  if (locked && !lockExempt && entryDate <= endOfPeriod(locked)) {
    const [ly, lm] = locked.split("-").map(Number);
    throw new ServiceError(
      400,
      `Buku sudah dikunci sampai ${new Date(ly, lm - 1, 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" })}. ` +
        `Transaksi bertanggal ${entryDate.toLocaleDateString("id-ID")} tidak dapat dicatat. Catat dengan tanggal di bulan berjalan, atau minta Ketua membuka kunci.`
    );
  }

  const codes = [...new Set(params.lines.map((l) => l.accountCode))];
  const accounts = await tx.account.findMany({
    where: { code: { in: codes } },
  });
  const accountByCode = new Map(accounts.map((a) => [a.code, a]));

  for (const code of codes) {
    if (!accountByCode.has(code)) {
      throw new Error(`Kode akun COA tidak ditemukan: ${code}`);
    }
  }

  const date = params.date ?? new Date();

  return tx.journalEntry.create({
    data: {
      entryNumber: makeEntryNumber(date),
      businessUnitId: params.businessUnitId,
      date,
      description: params.description,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      createdById: params.createdById,
      lines: {
        create: params.lines
          .filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0)
          .map((l) => ({
            accountId: accountByCode.get(l.accountCode)!.id,
            debit: l.debit ?? 0,
            credit: l.credit ?? 0,
            memberId: l.memberId,
            loanId: l.loanId,
          })),
      },
    },
    include: { lines: true },
  });
}
