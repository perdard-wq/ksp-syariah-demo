import { Prisma, PrismaClient } from "@prisma/client";
import { isCashAccountCode } from "../accounting";
import { summarizeMemberStatuses } from "../memberStatus";
import { calkPeriodKey, type CalkNoteView } from "../calk";
import { computeAllowance, listFixedAssets } from "./closing";

type Db = Prisma.TransactionClient | PrismaClient;

/**
 * Laporan keuangan lengkap koperasi (Permenkop UKM 2/2024 berbasis SAK EP + penyajian syariah PSAK 401):
 * Laporan Posisi Keuangan, Laporan Perhitungan Hasil Usaha, Laporan Perubahan Ekuitas, Laporan Arus Kas
 * (metode langsung), Laporan Sumber & Penggunaan Dana Kebajikan, dan Catatan atas Laporan Keuangan.
 */

export type ReportType = "BULAN" | "TW1" | "SEM1" | "TW3" | "TAHUN" | "TANGGAL";
export const REPORT_TYPES: Record<ReportType, { label: string; months: number | null; due: (y: number) => Date | null }> = {
  BULAN: { label: "Bulanan (internal)", months: null, due: () => null },
  TW1: { label: "Triwulan I (Jan–Mar)", months: 3, due: (y) => new Date(y, 3, 20) },
  SEM1: { label: "Triwulan II / Semester I (Jan–Jun)", months: 6, due: (y) => new Date(y, 6, 20) },
  TW3: { label: "Triwulan III (Jan–Sep)", months: 9, due: (y) => new Date(y, 9, 20) },
  TAHUN: { label: "Tahunan (Jan–Des)", months: 12, due: (y) => new Date(y + 1, 3, 30) },
  TANGGAL: { label: "Cut-off per tanggal", months: null, due: () => null },
};

const parseDay = (s: string | undefined) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
};

export function reportRange(type: ReportType, year: number, month?: number, fromStr?: string, toStr?: string) {
  if (type === "TANGGAL") {
    // Cut-off bebas: posisi keuangan per akhir hari "to"; arus/PHU untuk rentang from..to
    const to = parseDay(toStr) ?? new Date();
    const from = parseDay(fromStr) ?? new Date(to.getFullYear(), 0, 1);
    const toEnd = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59, 999);
    const fmt = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
    return { from, to: toEnd, title: `Cut-off ${fmt(to)} (periode ${fmt(from)} – ${fmt(to)})` };
  }
  if (type === "BULAN") {
    const m = month ?? 1;
    return { from: new Date(year, m - 1, 1), to: new Date(year, m, 0, 23, 59, 59, 999), title: new Date(year, m - 1, 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" }) };
  }
  const months = REPORT_TYPES[type].months!;
  return { from: new Date(year, 0, 1), to: new Date(year, months, 0, 23, 59, 59, 999), title: `${REPORT_TYPES[type].label} ${year}` };
}

/** Jadwal laporan wajib setahun sesuai kategori usaha koperasi (KUK). */
export function reportingSchedule(year: number, kuk: number) {
  const types: ReportType[] = kuk >= 3 ? ["TW1", "SEM1", "TW3", "TAHUN"] : ["SEM1", "TAHUN"];
  return types.map((t) => ({ type: t, label: REPORT_TYPES[t].label, periodYear: year, due: REPORT_TYPES[t].due(year)!.toISOString() }));
}

const MEMBER_REF_TYPES = new Set(["PAYROLL_POST", "LOAN_DISBURSE", "INSTALLMENT_PAY", "MEMBER_EXIT", "SAVING_TX", "SHU_PAYMENT"]);

// Klasifikasi arus kas per akun lawan (metode langsung)
type Activity = "OPERASI" | "INVESTASI" | "PENDANAAN";
const CF_GROUPS: Array<{ key: string; activity: Activity; match: (c: string) => boolean; inLabel: string; outLabel: string }> = [
  // Aset tetap (termasuk laba/rugi pelepasannya) dicek lebih dulu agar hasil penjualan aset masuk aktivitas investasi
  { key: "ASET", activity: "INVESTASI", match: (c) => ["1301", "1302", "4106", "5105"].includes(c), inLabel: "Penerimaan dari penjualan aset tetap", outLabel: "Pembelian aset tetap" },
  { key: "PINJAMAN", activity: "OPERASI", match: (c) => ["1201", "1202"].includes(c), inLabel: "Penerimaan angsuran & pelunasan pinjaman anggota", outLabel: "Pencairan pinjaman anggota" },
  { key: "KANTOR", activity: "OPERASI", match: (c) => c === "1203", inLabel: "Penerimaan pembayaran pinjaman kantor", outLabel: "Pencairan pinjaman kantor" },
  { key: "SUKARELA", activity: "OPERASI", match: (c) => c === "2101", inLabel: "Penerimaan simpanan sukarela", outLabel: "Penarikan simpanan sukarela" },
  { key: "PENDAPATAN", activity: "OPERASI", match: (c) => c.startsWith("4") || c === "2102", inLabel: "Penerimaan pendapatan (admin, margin, bagi hasil)", outLabel: "Pengembalian pendapatan" },
  { key: "BEBAN", activity: "OPERASI", match: (c) => c.startsWith("5"), inLabel: "Pengembalian beban", outLabel: "Pembayaran beban operasional" },
  { key: "KEBAJIKAN", activity: "OPERASI", match: (c) => c === "2103" || c === "2108", inLabel: "Penerimaan dana kebajikan & non-halal", outLabel: "Penyaluran dana kebajikan & non-halal" },
  { key: "DANA_SHU", activity: "OPERASI", match: (c) => ["2105", "2106", "2107"].includes(c), inLabel: "Penerimaan dana pengurus/pendidikan/pembangunan", outLabel: "Penggunaan dana pengurus/pendidikan/pembangunan" },
  { key: "MODAL", activity: "PENDANAAN", match: (c) => c === "3101" || c === "3102", inLabel: "Penerimaan simpanan pokok & wajib", outLabel: "Pengembalian simpanan pokok & wajib (anggota keluar)" },
  { key: "SHU", activity: "PENDANAAN", match: (c) => c === "2104", inLabel: "Penerimaan terkait SHU", outLabel: "Pembayaran SHU kepada anggota" },
  { key: "EKUITAS_LAIN", activity: "PENDANAAN", match: (c) => c.startsWith("3"), inLabel: "Penerimaan modal / saldo awal", outLabel: "Pengeluaran ekuitas lain" },
];
const cfGroupOf = (code: string) => CF_GROUPS.find((g) => g.match(code)) ?? { key: "LAIN", activity: "OPERASI" as Activity, inLabel: "Penerimaan lain", outLabel: "Pengeluaran lain", match: () => true };

interface Line { code: string; name: string; category: string; debit: number; credit: number; memberId: string | null; date: Date; referenceType: string; entryId: string }

export async function buildFinancialStatements(db: Db, p: { type: ReportType; year: number; month?: number; from?: string; to?: string }) {
  const { from, to, title } = reportRange(p.type, p.year, p.month, p.from, p.to);
  if (from > to) throw new Error("Tanggal awal tidak boleh setelah tanggal cut-off");
  const [accounts, rawLines, settings, cashAccounts] = await Promise.all([
    db.account.findMany({ orderBy: { code: "asc" } }),
    db.journalLine.findMany({
      where: { journalEntry: { date: { lte: to } } },
      select: { debit: true, credit: true, memberId: true, account: { select: { code: true, name: true, category: true } }, journalEntry: { select: { id: true, date: true, referenceType: true } } },
    }),
    db.cooperativeSetting.findMany({ where: { key: { in: ["coopName", "coopAddress", "coopLegalNumber", "kategoriUsahaKoperasi"] } } }),
    db.cashAccount.findMany({ orderBy: { code: "asc" } }),
  ]);
  const setting = (k: string) => settings.find((s) => s.key === k)?.value ?? "";
  const lines: Line[] = rawLines.map((l) => ({
    code: l.account.code, name: l.account.name, category: l.account.category, debit: l.debit, credit: l.credit, memberId: l.memberId,
    date: l.journalEntry.date, referenceType: l.journalEntry.referenceType, entryId: l.journalEntry.id,
  }));
  const before = lines.filter((l) => l.date < from);
  const inPeriod = lines.filter((l) => l.date >= from);
  const accName = (c: string) => accounts.find((a) => a.code === c)?.name ?? c;
  // Saldo bertanda menurut kelompok: aset = debit − kredit (kontra-aset menjadi negatif); lainnya = kredit − debit
  const signed = (cat: string, d: number, c: number) => (cat === "ASSET" || cat === "EXPENSE" ? d - c : c - d);
  const balances = (ls: Line[]) => {
    const m = new Map<string, number>();
    for (const l of ls) m.set(l.code, (m.get(l.code) ?? 0) + signed(l.category, l.debit, l.credit));
    return m;
  };
  const closingBal = balances(lines);
  const openingBal = balances(before);
  const unclosed = (ls: Line[]) => ls.filter((l) => l.category === "REVENUE" || l.category === "EXPENSE").reduce((s, l) => s + (l.category === "REVENUE" ? l.credit - l.debit : -(l.debit - l.credit)), 0);

  // ---- 1. Laporan Posisi Keuangan --------------------------------------------------
  const row = (code: string) => ({ code, name: accName(code), balance: closingBal.get(code) ?? 0, opening: openingBal.get(code) ?? 0 });
  const cashRows = accounts.filter((a) => isCashAccountCode(a.code)).map((a) => row(a.code)).filter((r) => r.balance !== 0 || r.opening !== 0 || cashAccounts.some((c) => c.code === r.code && c.isActive));
  const asetGroups = [
    { label: "Kas dan setara kas", rows: cashRows },
    { label: "Piutang pinjaman", rows: ["1201", "1202", "1203", "1209"].map(row) },
    { label: "Aset tetap", rows: ["1301", "1302"].map(row) },
  ];
  const knownAsset = new Set(asetGroups.flatMap((g) => g.rows.map((r) => r.code)));
  const otherAssets = accounts.filter((a) => a.category === "ASSET" && !knownAsset.has(a.code)).map((a) => row(a.code)).filter((r) => r.balance !== 0);
  if (otherAssets.length) asetGroups.push({ label: "Aset lain", rows: otherAssets });
  const liabOrder = ["2101", "2104", "2105", "2106", "2107", "2103", "2108", "2102"];
  const liabRows = [...liabOrder, ...accounts.filter((a) => a.category === "LIABILITY" && !liabOrder.includes(a.code)).map((a) => a.code)].map(row);
  const shuClosing = unclosed(lines);
  const shuOpening = unclosed(before);
  const equityRows = [
    ...accounts.filter((a) => a.category === "EQUITY").map((a) => row(a.code)),
    { code: "SHU", name: "SHU tahun berjalan / belum dibagi", balance: shuClosing, opening: shuOpening },
  ];
  const sum = (rs: Array<{ balance: number }>) => rs.reduce((s, r) => s + r.balance, 0);
  const totalAssets = asetGroups.reduce((s, g) => s + sum(g.rows), 0);
  const totalLiabilities = sum(liabRows);
  const totalEquity = sum(equityRows);
  const posisiKeuangan = {
    asOf: to.toISOString(),
    asetGroups: asetGroups.map((g) => ({ ...g, total: sum(g.rows) })),
    liabilities: liabRows, totalLiabilities, equity: equityRows, totalEquity, totalAssets,
    balanced: totalAssets === totalLiabilities + totalEquity,
  };

  // ---- 2. Laporan Perhitungan Hasil Usaha (anggota vs non-anggota) ------------------
  const isShuClosing = (rt: string) => rt === "SHU_CLOSING" || rt === "SHU_CLOSING_REVERSAL";
  const plLines = inPeriod.filter((l) => !isShuClosing(l.referenceType) && (l.category === "REVENUE" || l.category === "EXPENSE"));
  const revMap = new Map<string, { code: string; name: string; anggota: number; nonAnggota: number }>();
  const expMap = new Map<string, { code: string; name: string; amount: number }>();
  for (const l of plLines) {
    if (l.category === "REVENUE") {
      const e = revMap.get(l.code) ?? { code: l.code, name: l.name, anggota: 0, nonAnggota: 0 };
      const amt = l.credit - l.debit;
      const isMember = !!l.memberId || MEMBER_REF_TYPES.has(l.referenceType.replace(/_REVERSAL$/, ""));
      if (isMember) e.anggota += amt; else e.nonAnggota += amt;
      revMap.set(l.code, e);
    } else {
      const e = expMap.get(l.code) ?? { code: l.code, name: l.name, amount: 0 };
      e.amount += l.debit - l.credit;
      expMap.set(l.code, e);
    }
  }
  const revenues = [...revMap.values()].sort((a, b) => a.code.localeCompare(b.code));
  const expenses = [...expMap.values()].sort((a, b) => a.code.localeCompare(b.code));
  const revAnggota = revenues.reduce((s, r) => s + r.anggota, 0);
  const revNon = revenues.reduce((s, r) => s + r.nonAnggota, 0);
  const totalExpense = expenses.reduce((s, e) => s + e.amount, 0);
  const shu = revAnggota + revNon - totalExpense;
  const phu = { revenues, expenses, revAnggota, revNonAnggota: revNon, totalRevenue: revAnggota + revNon, totalExpense, shu, otherComprehensiveIncome: 0, totalComprehensive: shu };

  // ---- 3. Laporan Perubahan Ekuitas ---------------------------------------------------
  const eqRows = accounts.filter((a) => a.category === "EQUITY").map((a) => {
    const ls = inPeriod.filter((l) => l.code === a.code);
    const inc = ls.reduce((s, l) => s + l.credit, 0);
    const dec = ls.reduce((s, l) => s + l.debit, 0);
    return { code: a.code, name: a.name, opening: openingBal.get(a.code) ?? 0, increase: inc, decrease: dec, closing: closingBal.get(a.code) ?? 0 };
  });
  const shuAllocated = shuClosing - shuOpening - shu; // penutupan SHU ke pos alokasi (negatif)
  eqRows.push({ code: "SHU", name: "SHU belum dibagi", opening: shuOpening, increase: shu > 0 ? shu : 0, decrease: (shu < 0 ? -shu : 0) + (shuAllocated < 0 ? -shuAllocated : 0), closing: shuClosing });
  const perubahanEkuitas = { rows: eqRows, totalOpening: eqRows.reduce((s, r) => s + r.opening, 0), totalClosing: eqRows.reduce((s, r) => s + r.closing, 0) };

  // ---- 4. Laporan Arus Kas (metode langsung) -----------------------------------------
  const byEntry = new Map<string, Line[]>();
  for (const l of inPeriod) { const a = byEntry.get(l.entryId) ?? []; a.push(l); byEntry.set(l.entryId, a); }
  const cfAgg = new Map<string, { activity: Activity; label: string; amount: number }>();
  for (const ls of byEntry.values()) {
    if (!ls.some((l) => isCashAccountCode(l.code))) continue;
    const perGroup = new Map<string, number>();
    for (const l of ls) {
      if (isCashAccountCode(l.code)) continue;
      const g = cfGroupOf(l.code);
      perGroup.set(g.key, (perGroup.get(g.key) ?? 0) + (l.credit - l.debit));
    }
    for (const [key, amt] of perGroup) {
      if (amt === 0) continue;
      const g = CF_GROUPS.find((x) => x.key === key) ?? cfGroupOf("9999");
      const label = amt > 0 ? g.inLabel : g.outLabel;
      const k = `${g.activity}|${label}`;
      const e = cfAgg.get(k) ?? { activity: g.activity, label, amount: 0 };
      e.amount += amt;
      cfAgg.set(k, e);
    }
  }
  const cfRows = [...cfAgg.values()];
  const act = (a: Activity) => ({ rows: cfRows.filter((r) => r.activity === a).sort((x, y) => y.amount - x.amount), total: cfRows.filter((r) => r.activity === a).reduce((s, r) => s + r.amount, 0) });
  const cashOpening = [...openingBal].filter(([c]) => isCashAccountCode(c)).reduce((s, [, v]) => s + v, 0);
  const cashClosing = [...closingBal].filter(([c]) => isCashAccountCode(c)).reduce((s, [, v]) => s + v, 0);
  const operasi = act("OPERASI"), investasi = act("INVESTASI"), pendanaan = act("PENDANAAN");
  const arusKas = { operasi, investasi, pendanaan, netChange: operasi.total + investasi.total + pendanaan.total, cashOpening, cashClosing, perAccount: cashRows };

  // ---- 5. Laporan Sumber & Penggunaan Dana Kebajikan ---------------------------------
  const kebLines = inPeriod.filter((l) => l.code === "2103" || l.code === "2108");
  const kebSum = (pred: (l: Line) => boolean, f: (l: Line) => number) => kebLines.filter(pred).reduce((s, l) => s + f(l), 0);
  const danaKebajikan = {
    opening: (openingBal.get("2103") ?? 0) + (openingBal.get("2108") ?? 0),
    sources: [
      { label: "Infak, sedekah & dana sosial dari anggota/pihak lain", amount: kebSum((l) => l.code === "2103" && !isShuClosing(l.referenceType) && l.referenceType !== "SHU_ARREAR_TRANSFER", (l) => l.credit) },
      { label: "SHU tahun lalu yang tidak diambil (dialihkan berdasarkan keputusan RAT)", amount: kebSum((l) => l.code === "2103" && l.referenceType === "SHU_ARREAR_TRANSFER", (l) => l.credit) },
      // alokasi SHU bersih (penetapan dikurangi pembatalannya)
      { label: "Alokasi SHU untuk dana sosial", amount: kebSum((l) => l.code === "2103" && isShuClosing(l.referenceType), (l) => l.credit - l.debit) },
      { label: "Pendapatan non-halal (bunga bank konvensional, denda, dll.)", amount: kebSum((l) => l.code === "2108", (l) => l.credit) },
    ],
    uses: [
      { label: "Penyaluran dana sosial / qardhul hasan", amount: kebSum((l) => l.code === "2103" && !isShuClosing(l.referenceType), (l) => l.debit) },
      { label: "Penyaluran dana non-halal untuk kepentingan umum", amount: kebSum((l) => l.code === "2108", (l) => l.debit) },
    ],
    closing: (closingBal.get("2103") ?? 0) + (closingBal.get("2108") ?? 0),
    nonHalalBalance: closingBal.get("2108") ?? 0,
  };

  // ---- 6. Catatan atas Laporan Keuangan ----------------------------------------------
  const allowance = await computeAllowance(db, to);
  const assets = await listFixedAssets(db);
  const officers = await db.user.findMany({
    where: { isActive: true, memberId: { not: null }, roles: { some: { role: { in: ["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "VERIFIKATUR", "PENGAWAS"] } } } },
    include: { roles: true, member: { select: { id: true, fullName: true, memberNumber: true } } },
  });
  const ROLE_LABEL: Record<string, string> = { KETUA: "Ketua", WAKIL_KETUA: "Wakil Ketua", SEKRETARIS: "Sekretaris", BENDAHARA: "Bendahara", VERIFIKATUR: "Verifikatur", PENGAWAS: "Pengawas" };
  const memberBal = (memberId: string, codes: string[], cat: "ASSET" | "OTHER") =>
    lines.filter((l) => l.memberId === memberId && codes.includes(l.code)).reduce((s, l) => s + (cat === "ASSET" ? l.debit - l.credit : l.credit - l.debit), 0);
  const relatedParties = officers.map((u) => ({
    name: u.member!.fullName, memberNumber: u.member!.memberNumber,
    position: u.roles.map((r) => ROLE_LABEL[r.role]).filter(Boolean).join(", "),
    loanOutstanding: memberBal(u.member!.id, ["1201", "1202"], "ASSET"),
    savings: memberBal(u.member!.id, ["3101", "3102", "2101"], "OTHER"),
  }));
  const [writeOffs, shuDist, recs, memberCount, disposals, recoveries, arrearBatches] = await Promise.all([
    db.loan.findMany({ where: { writtenOffAt: { gte: from, lte: to } }, select: { loanNumber: true, writtenOffAmount: true, writtenOffAt: true } }),
    db.shuDistribution.findMany({ where: { finalizedAt: { gte: from, lte: to } }, select: { year: true, netShu: true, ratDecisionNo: true, ratDecisionDate: true } }),
    db.bankReconciliation.findMany({ where: { period: `${to.getFullYear()}-${String(to.getMonth() + 1).padStart(2, "0")}` }, include: { cashAccount: true } }),
    db.member.findMany({ select: { status: true, exitReason: true, exitDate: true, contractEndDate: true, plannedExitReason: true, employmentType: true } }),
    db.fixedAsset.findMany({ where: { disposedAt: { gte: from, lte: to } }, select: { name: true, cost: true, disposalPrice: true, disposedAt: true, disposalNote: true } }),
    db.journalEntry.findMany({ where: { referenceType: "WRITE_OFF_RECOVERY", date: { gte: from, lte: to } }, select: { description: true, lines: { select: { debit: true } } } }),
    db.shuArrearBatch.findMany({ where: { approvalStatus: "DISETUJUI", ratDecisionDate: { gte: from, lte: to } }, select: { year: true, total: true, basisType: true, ratDecisionNo: true, ratDecisionDate: true, _count: { select: { items: true } } } }),
  ]);
  const calk = {
    general: { name: setting("coopName"), address: setting("coopAddress"), legal: setting("coopLegalNumber"), kuk: Number(setting("kategoriUsahaKoperasi") || 1), membersText: summarizeMemberStatuses(memberCount, to).text },
    basis: [
      "Laporan keuangan disusun berdasarkan Standar Akuntansi Keuangan Entitas Privat (SAK EP) sesuai Peraturan Menteri Koperasi dan UKM Nomor 2 Tahun 2024 tentang Kebijakan Akuntansi Koperasi, dengan penyajian transaksi syariah mengacu pada PSAK Syariah yang relevan (PSAK 401 Penyajian Laporan Keuangan Syariah).",
      "Mata uang penyajian Rupiah. Tahun buku 1 Januari s.d. 31 Desember. Dasar pengukuran biaya historis dengan dasar akrual, kecuali laporan arus kas.",
      "Laporan arus kas disajikan dengan metode langsung dan dikelompokkan dalam aktivitas operasi, investasi, dan pendanaan.",
    ],
    policies: [
      "Kas dan setara kas meliputi kas tunai dan saldo seluruh rekening bank koperasi.",
      "Simpanan pokok dan simpanan wajib tidak dapat diambil selama yang bersangkutan masih menjadi anggota, sehingga disajikan sebagai ekuitas. Simpanan sukarela dapat ditarik sewaktu-waktu dan disajikan sebagai liabilitas.",
      "Piutang pinjaman (pinjaman uang) dan pembiayaan (barang yang dibelikan koperasi) dicatat sebesar sisa pokok, dikurangi penyisihan piutang tak tertagih yang dihitung berdasarkan kolektibilitas (umur tunggakan) dengan persentase yang ditetapkan pengurus.",
      "Biaya administrasi pinjaman (2%) diakui sebagai pendapatan saat pinjaman dicairkan; jasa pembiayaan (5% dari nilai pembiayaan) diakui saat diterima, sekali pada proses pembiayaan, sesuai SOP Simpan Pinjam koperasi.",
      "Aset tetap diukur dengan model biaya dan disusutkan dengan metode garis lurus selama masa manfaat, dimulai bulan berikutnya setelah perolehan.",
      "Dana sosial/infak dan penerimaan non-halal (bunga bank konvensional) bukan pendapatan koperasi; disajikan sebagai Dana Kebajikan (liabilitas) dan dilaporkan dalam Laporan Sumber dan Penggunaan Dana Kebajikan.",
      "Sisa Hasil Usaha dibagi berdasarkan keputusan Rapat Anggota Tahunan sesuai Anggaran Dasar/Anggaran Rumah Tangga.",
      "Pendapatan dipisahkan antara partisipasi anggota dan non-anggota.",
    ],
    cashAccounts: cashAccounts.map((c) => ({ code: c.code, label: c.label, kind: c.kind, bankName: c.bankName, accountNumber: c.accountNumber, isSyariah: c.isSyariah, balance: closingBal.get(c.code) ?? 0 })),
    allowance: { summary: allowance.summary, required: allowance.required, booked: -(closingBal.get("1209") ?? 0) },
    fixedAssets: assets,
    relatedParties,
    events: [
      ...shuDist.map((d) => `SHU tahun buku ${d.year} sebesar Rp ${d.netShu.toLocaleString("id-ID")} ditetapkan berdasarkan keputusan RAT No. ${d.ratDecisionNo ?? "-"}${d.ratDecisionDate ? ` tanggal ${d.ratDecisionDate.toLocaleDateString("id-ID")}` : ""}.`),
      ...arrearBatches.map((b) => `SHU tertunda tahun buku ${b.year} sebesar Rp ${b.total.toLocaleString("id-ID")} untuk ${b._count.items} anggota/eks-anggota diakui sebagai utang SHU berdasarkan ${b.basisType === "BERITA_ACARA" ? "berita acara yang disetujui Pengawas" : "keputusan RAT"} No. ${b.ratDecisionNo} tanggal ${b.ratDecisionDate.toLocaleDateString("id-ID")}${b.basisType === "BERITA_ACARA" ? " (akan dimintakan pengesahan RAT berikutnya)" : ""}.`),
      ...writeOffs.map((w) => `Pinjaman ${w.loanNumber} sebesar Rp ${w.writtenOffAmount.toLocaleString("id-ID")} dihapusbukukan pada ${w.writtenOffAt!.toLocaleDateString("id-ID")}; hak tagih tetap ada.`),
      ...recoveries.map((r) => `${r.description.split(" — ")[0]} sebesar Rp ${r.lines.reduce((s, l) => s + l.debit, 0).toLocaleString("id-ID")}.`),
      ...disposals.map((d) => `Aset tetap ${d.name} (harga perolehan Rp ${d.cost.toLocaleString("id-ID")}) ${d.disposalPrice > 0 ? `dijual Rp ${d.disposalPrice.toLocaleString("id-ID")}` : "dihapus"} pada ${d.disposedAt!.toLocaleDateString("id-ID")}: ${d.disposalNote ?? ""}.`),
    ],
    reconciliations: recs.map((r) => ({ account: r.cashAccount.label, statementBalance: r.statementBalance, ledgerBalance: r.ledgerBalance, difference: r.difference, note: r.note })),
  };

  // Penyesuaian narasi CALK oleh pengurus: catatan periode ini mengalahkan catatan "semua periode"
  const periodKey = calkPeriodKey(p);
  const noteRows = await db.calkNote.findMany({ where: { periodKey: { in: [periodKey, "*"] } } });
  const notes: Record<string, CalkNoteView> = {};
  for (const n of noteRows.sort((x, y) => (x.periodKey === "*" ? -1 : 1) - (y.periodKey === "*" ? -1 : 1))) {
    notes[n.section] = { mode: n.mode === "GANTI" ? "GANTI" : "TAMBAH", text: n.text, reason: n.reason, scope: n.periodKey === "*" ? "SEMUA" : "PERIODE", updatedByName: n.updatedByName, updatedAt: n.updatedAt.toISOString() };
  }
  const calkWithNotes = { ...calk, periodKey, notes };

  // Penanda tangan (Pasal 7: laporan ditandatangani pengurus)
  const signers = await db.user.findMany({
    where: { isActive: true, roles: { some: { role: { in: ["KETUA", "BENDAHARA"] } } } },
    include: { roles: true },
  });
  const signer = (r: string) => signers.find((u) => u.roles.some((x) => x.role === r))?.fullName ?? "";

  return {
    type: p.type, title, from: from.toISOString(), to: to.toISOString(), generatedAt: new Date().toISOString(),
    entity: { name: setting("coopName"), address: setting("coopAddress"), legal: setting("coopLegalNumber") },
    posisiKeuangan, phu, perubahanEkuitas, arusKas, danaKebajikan, calk: calkWithNotes,
    signers: { ketua: signer("KETUA"), bendahara: signer("BENDAHARA") },
    checks: {
      balanced: posisiKeuangan.balanced,
      cashFlowMatches: arusKas.netChange === cashClosing - cashOpening,
      equityMatches: perubahanEkuitas.totalClosing === totalEquity,
    },
  };
}
