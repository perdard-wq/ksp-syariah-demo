import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";

interface Bal {
  code: string;
  name: string;
  category: string;
  normalBalance: string;
  debit: number;
  credit: number;
  balance: number;
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "SEKRETARIS", "VERIFIKATUR"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const periodParam = req.nextUrl.searchParams.get("period");
  const now = new Date();
  const period =
    periodParam && /^\d{4}-\d{2}$/.test(periodParam)
      ? periodParam
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const format = req.nextUrl.searchParams.get("format");

  const [y, m] = period.split("-").map(Number);
  const startOfMonth = new Date(y, m - 1, 1, 0, 0, 0, 0);
  const endOfMonth = new Date(y, m, 0, 23, 59, 59, 999);
  const startOfYear = new Date(y, 0, 1, 0, 0, 0, 0);

  const [accounts, cumulativeLines, journals] = await Promise.all([
    prisma.account.findMany({ orderBy: { code: "asc" } }),
    prisma.journalLine.findMany({
      where: { journalEntry: { date: { lte: endOfMonth } } },
      include: { account: true, journalEntry: { select: { date: true, referenceType: true } } },
    }),
    prisma.journalEntry.findMany({
      where: { date: { gte: startOfMonth, lte: endOfMonth } },
      include: { lines: { include: { account: true } } },
      orderBy: { date: "asc" },
    }),
  ]);

  const calc = (lines: typeof cumulativeLines): Bal[] => {
    const map = new Map<string, Bal>();
    for (const a of accounts) {
      map.set(a.code, { code: a.code, name: a.name, category: a.category, normalBalance: a.normalBalance, debit: 0, credit: 0, balance: 0 });
    }
    for (const l of lines) {
      const e = map.get(l.account.code);
      if (!e) continue;
      e.debit += l.debit;
      e.credit += l.credit;
    }
    // Aset & beban: debit − kredit (akun kontra-aset seperti penyisihan/akumulasi penyusutan menjadi negatif)
    for (const e of map.values()) e.balance = e.category === "ASSET" || e.category === "EXPENSE" ? e.debit - e.credit : e.credit - e.debit;
    return [...map.values()];
  };

  // Laba rugi: jurnal penutup SHU dikecualikan supaya pendapatan/beban tidak tampil nol/negatif
  // Jurnal penutup SHU (dan pembatalannya) bukan pendapatan/beban operasional
  const plLines = cumulativeLines.filter((l) => l.journalEntry.referenceType !== "SHU_CLOSING" && l.journalEntry.referenceType !== "SHU_CLOSING_REVERSAL");
  const neracaAccounts = calc(cumulativeLines);
  const monthAccounts = calc(plLines.filter((l) => l.journalEntry.date >= startOfMonth));
  const ytdAccounts = calc(plLines.filter((l) => l.journalEntry.date >= startOfYear));

  // SHU belum dibagi = saldo kumulatif pendapatan - beban (setelah penutupan, menjadi 0)
  const unclosedRevenue = neracaAccounts.filter((a) => a.category === "REVENUE").reduce((s, a) => s + a.balance, 0);
  const unclosedExpense = neracaAccounts.filter((a) => a.category === "EXPENSE").reduce((s, a) => s + a.balance, 0);
  const shuBerjalan = unclosedRevenue - unclosedExpense;

  const assets = neracaAccounts.filter((a) => a.category === "ASSET");
  const liabilities = neracaAccounts.filter((a) => a.category === "LIABILITY");
  const equity = [
    ...neracaAccounts.filter((a) => a.category === "EQUITY"),
    { code: "SHU", name: "SHU Tahun Berjalan (belum dibagi)", category: "EQUITY", normalBalance: "CREDIT", debit: 0, credit: 0, balance: shuBerjalan },
  ];
  const totalAssets = assets.reduce((s, a) => s + a.balance, 0);
  const totalLiabilities = liabilities.reduce((s, a) => s + a.balance, 0);
  const totalEquity = equity.reduce((s, a) => s + a.balance, 0);

  const pl = (rows: Bal[]) => {
    const revenues = rows.filter((a) => a.category === "REVENUE");
    const expenses = rows.filter((a) => a.category === "EXPENSE");
    const totalRevenue = revenues.reduce((s, r) => s + r.balance, 0);
    const totalExpense = expenses.reduce((s, e) => s + e.balance, 0);
    return { revenues, expenses, totalRevenue, totalExpense, shu: totalRevenue - totalExpense };
  };
  const phuMonth = pl(monthAccounts);
  const phuYtd = pl(ytdAccounts);

  // Neraca saldo (trial balance) kumulatif s/d akhir periode
  const trialBalance = neracaAccounts
    .filter((a) => a.debit !== 0 || a.credit !== 0)
    .map((a) => {
      const net = a.debit - a.credit;
      return { code: a.code, name: a.name, category: a.category, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
    });
  const tbDebit = trialBalance.reduce((s, r) => s + r.debit, 0);
  const tbCredit = trialBalance.reduce((s, r) => s + r.credit, 0);

  // Kas & setara kas = semua rekening 11xx; mutasi antar rekening saling meniadakan
  const cashLines = cumulativeLines.filter((l) => /^11\d\d$/.test(l.account.code) && l.journalEntry.date >= startOfMonth);
  const cashIn = cashLines.reduce((s, l) => s + l.debit, 0);
  const cashOut = cashLines.reduce((s, l) => s + l.credit, 0);
  const cashClosing = assets.filter((a) => /^11\d\d$/.test(a.code)).reduce((s, a) => s + a.balance, 0);

  if (format === "xlsx") {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        ...trialBalance.map((r) => ({ Kode: r.code, "Nama Akun": r.name, Debit: r.debit, Kredit: r.credit })),
        { Kode: "", "Nama Akun": "TOTAL", Debit: tbDebit, Kredit: tbCredit },
      ]),
      "Neraca_Saldo"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        ...assets.map((a) => ({ Pos: "Aset", Kode: a.code, Akun: a.name, Saldo: a.balance })),
        { Pos: "Aset", Kode: "", Akun: "TOTAL ASET", Saldo: totalAssets },
        ...liabilities.map((a) => ({ Pos: "Liabilitas", Kode: a.code, Akun: a.name, Saldo: a.balance })),
        ...equity.map((a) => ({ Pos: "Ekuitas", Kode: a.code, Akun: a.name, Saldo: a.balance })),
        { Pos: "", Kode: "", Akun: "TOTAL LIABILITAS + EKUITAS", Saldo: totalLiabilities + totalEquity },
      ]),
      "Neraca"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        ...phuMonth.revenues.map((r) => ({
          Tipe: "Pendapatan", Kode: r.code, Akun: r.name, "Bulan Ini": r.balance,
          "Kumulatif Tahun Berjalan": phuYtd.revenues.find((x) => x.code === r.code)?.balance ?? 0,
        })),
        ...phuMonth.expenses.map((e) => ({
          Tipe: "Beban", Kode: e.code, Akun: e.name, "Bulan Ini": e.balance,
          "Kumulatif Tahun Berjalan": phuYtd.expenses.find((x) => x.code === e.code)?.balance ?? 0,
        })),
        { Tipe: "SHU", Kode: "", Akun: "Sisa Hasil Usaha", "Bulan Ini": phuMonth.shu, "Kumulatif Tahun Berjalan": phuYtd.shu },
      ]),
      "LabaRugi_PHU"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        journals.flatMap((j) =>
          j.lines.map((l) => ({
            Tanggal: j.date.toLocaleDateString("id-ID"),
            "No Jurnal": j.entryNumber,
            Keterangan: j.description,
            "Kode Akun": l.account.code,
            "Nama Akun": l.account.name,
            Debit: l.debit,
            Kredit: l.credit,
          }))
        )
      ),
      "Jurnal_Umum"
    );
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Laporan_Bulanan_${period}.xlsx"`,
      },
    });
  }

  const strip = ({ code, name, category, balance }: Bal) => ({ code, name, category, balance });
  return NextResponse.json({
    period,
    neraca: {
      assets: assets.map(strip),
      liabilities: liabilities.map(strip),
      equity: equity.map(strip),
      totalAssets,
      totalLiabilities,
      totalEquity,
      isBalanced: totalAssets === totalLiabilities + totalEquity,
    },
    phu: {
      revenues: phuMonth.revenues.map(strip),
      expenses: phuMonth.expenses.map(strip),
      totalRevenue: phuMonth.totalRevenue,
      totalExpense: phuMonth.totalExpense,
      shuBulanIni: phuMonth.shu,
    },
    phuYtd: {
      revenues: phuYtd.revenues.map(strip),
      expenses: phuYtd.expenses.map(strip),
      totalRevenue: phuYtd.totalRevenue,
      totalExpense: phuYtd.totalExpense,
      shu: phuYtd.shu,
    },
    trialBalance: { rows: trialBalance, totalDebit: tbDebit, totalCredit: tbCredit },
    cashFlow: { cashIn, cashOut, netCashFlow: cashIn - cashOut, closingBalance: cashClosing },
    journals,
  });
}
