import { Prisma, PrismaClient } from "@prisma/client";
import { buildFinancialStatements } from "./statements";
import { odsStatus } from "./ods";
import { EXIT_REASON_INFO } from "../memberStatus";
import { KINERJA_PARAM_KEY, PARAM_DEFS, TARGET_DEFS, describeRule, gradeRule, mergeParams, type KinerjaParams, type Rule } from "../kinerjaParams";

type Db = PrismaClient | Prisma.TransactionClient;

export type { KinerjaStatus } from "../kinerjaParams";
import type { KinerjaStatus } from "../kinerjaParams";
export type Indicator = {
  key: string;
  aspect: string;
  label: string;
  value: number | null;
  unit: "pct" | "days" | "months" | "count" | "text";
  display?: string;
  status: KinerjaStatus;
  target: string;
  formula: string;
  note?: string;
  /** ambang yang dipakai (untuk grafik zona) */
  rule?: Rule;
  scaleMin?: number;
  scaleMax?: number;
};

export async function loadKinerjaParams(db: Db): Promise<KinerjaParams> {
  const row = await db.cooperativeSetting.findUnique({ where: { key: KINERJA_PARAM_KEY } });
  try {
    return mergeParams(row ? JSON.parse(row.value) : null);
  } catch {
    return mergeParams(null);
  }
}

/**
 * Aspek mengikuti pola penilaian kesehatan KSP (permodalan, kualitas aktiva produktif, efisiensi,
 * likuiditas, kemandirian & pertumbuhan, jatidiri koperasi) ditambah layanan & kepatuhan.
 * Ambang batas = ACUAN INTERNAL aplikasi (dapat disesuaikan pengurus), bukan hasil penilaian kesehatan resmi.
 */
export const KINERJA_ASPECTS = ["Permodalan", "Kualitas Pinjaman", "Efisiensi", "Likuiditas", "Rentabilitas & Pertumbuhan", "Jatidiri Koperasi", "Layanan & Kepatuhan"] as const;

const pct = (a: number, b: number) => (b ? (a / b) * 100 : null);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const DAY = 86400000;

function grade(v: number | null, good: (x: number) => boolean, fair: (x: number) => boolean): KinerjaStatus {
  if (v === null || !Number.isFinite(v)) return "NA";
  return good(v) ? "BAIK" : fair(v) ? "CUKUP" : "PERHATIAN";
}

export async function buildKinerja(db: Db, p: { year: number; now?: Date; params?: KinerjaParams }) {
  const params = p.params ?? (await loadKinerjaParams(db));
  const now = p.now ?? new Date();
  const { year } = p;
  const yearStart = new Date(year, 0, 1);
  const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);
  const asOf = year < now.getFullYear() ? yearEnd : now;
  const monthsElapsed = Math.max(1, asOf.getMonth() + 1);
  const annualize = 12 / monthsElapsed;

  // ---- Laporan keuangan s.d. tanggal acuan -------------------------------------------
  const fs = await buildFinancialStatements(db, { type: "TANGGAL", year, from: ymd(yearStart), to: ymd(asOf) });
  const pk = fs.posisiKeuangan;
  const rowsAll = [...pk.asetGroups.flatMap((g) => g.rows), ...pk.liabilities, ...pk.equity];
  const bal = (code: string) => rowsAll.find((r) => r.code === code)?.balance ?? 0;
  const openingOf = (rows: Array<{ opening: number }>) => rows.reduce((s, r) => s + r.opening, 0);
  const totalAssets = pk.totalAssets;
  const assetsOpening = openingOf(pk.asetGroups.flatMap((g) => g.rows));
  const equity = pk.totalEquity;
  const cash = pk.asetGroups[0]?.total ?? 0;
  const piutangAnggota = bal("1201") + bal("1202");
  const penyisihan = Math.abs(bal("1209"));
  const danaAnggota = bal("2101") + bal("3101") + bal("3102");
  const liabilities = pk.totalLiabilities;
  const { totalRevenue, totalExpense, shu, revAnggota } = fs.phu;

  // ---- Kualitas pinjaman: umur tunggakan per pinjaman aktif ---------------------------
  const activeLoans = await db.loan.findMany({
    where: { status: "DICAIRKAN", remainingPrincipal: { gt: 0 }, disbursedAt: { lte: asOf } },
    select: { id: true, memberId: true, remainingPrincipal: true },
  });
  const overdue = await db.loanInstallment.groupBy({
    by: ["loanId"],
    where: { loanId: { in: activeLoans.map((l) => l.id) }, status: { in: ["PENDING", "PARTIAL"] }, dueDate: { lt: asOf } },
    _min: { dueDate: true },
  });
  const oldestDue = new Map(overdue.map((o) => [o.loanId, o._min.dueDate]));
  const buckets = { lancar: 0, d1_30: 0, d31_90: 0, d90: 0 };
  const bucketCount = { lancar: 0, d1_30: 0, d31_90: 0, d90: 0 };
  for (const l of activeLoans) {
    const due = oldestDue.get(l.id);
    const days = due ? Math.floor((asOf.getTime() - due.getTime()) / DAY) : 0;
    const k = days <= 0 ? "lancar" : days <= 30 ? "d1_30" : days <= 90 ? "d31_90" : "d90";
    buckets[k] += l.remainingPrincipal;
    bucketCount[k] += 1;
  }
  const outstanding = Object.values(buckets).reduce((s, v) => s + v, 0);
  const npl = buckets.d90;

  // Ketertagihan angsuran yang jatuh tempo tahun ini s.d. tanggal acuan
  const dueAgg = await db.loanInstallment.aggregate({
    where: { dueDate: { gte: yearStart, lte: asOf }, status: { not: "CANCELLED" } },
    _sum: { amount: true, paidAmount: true },
  });
  const dueAmt = dueAgg._sum.amount ?? 0;
  const paidAmt = Math.min(dueAgg._sum.paidAmount ?? 0, dueAmt);

  // ---- Penyaluran & layanan -----------------------------------------------------------
  const disbursed = await db.loan.findMany({
    where: { disbursedAt: { gte: yearStart, lte: asOf } },
    select: { principalAmount: true, appliedAt: true, disbursedAt: true },
  });
  const avgProcessDays = disbursed.length
    ? disbursed.reduce((s, l) => s + Math.max(0, (l.disbursedAt!.getTime() - l.appliedAt.getTime()) / DAY), 0) / disbursed.length
    : null;

  // ---- Anggota ------------------------------------------------------------------------
  const [activeMembers, membersAtStart, joined, exited] = await Promise.all([
    db.member.count({ where: { status: { in: ["ACTIVE", "LEAVE"] }, joinDate: { lte: asOf } } }),
    db.member.count({ where: { joinDate: { lt: yearStart }, OR: [{ exitDate: null }, { exitDate: { gte: yearStart } }] } }),
    db.member.count({ where: { joinDate: { gte: yearStart, lte: asOf } } }),
    db.member.count({ where: { exitDate: { gte: yearStart, lte: asOf } } }),
  ]);
  const exitRows = await db.member.groupBy({ by: ["exitReason"], where: { exitDate: { gte: yearStart, lte: asOf } }, _count: true });
  const exitNote = exitRows.length
    ? ` (${exitRows.map((r) => `${(EXIT_REASON_INFO[(r.exitReason ?? "LAINNYA") as keyof typeof EXIT_REASON_INFO] ?? EXIT_REASON_INFO.LAINNYA).label.toLowerCase()} ${r._count}`).join(", ")})`
    : "";
  const borrowers = new Set(activeLoans.map((l) => l.memberId)).size;

  // ---- Seri bulanan: penyaluran, pendapatan, beban ------------------------------------
  const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, penyaluran: 0, pendapatan: 0, beban: 0 }));
  for (const l of disbursed) months[l.disbursedAt!.getMonth()].penyaluran += l.principalAmount;
  const plLines = await db.journalLine.findMany({
    where: {
      journalEntry: { date: { gte: yearStart, lte: asOf }, referenceType: { notIn: ["SHU_CLOSING", "SHU_CLOSING_REVERSAL"] } },
      account: { category: { in: ["REVENUE", "EXPENSE"] } },
    },
    select: { debit: true, credit: true, account: { select: { category: true } }, journalEntry: { select: { date: true } } },
  });
  for (const l of plLines) {
    const m = months[l.journalEntry.date.getMonth()];
    if (l.account.category === "REVENUE") m.pendapatan += l.credit - l.debit;
    else m.beban += l.debit - l.credit;
  }

  // ---- Kepatuhan ------------------------------------------------------------------------
  const lastLock = await db.bookLock.findFirst({ orderBy: { period: "desc" }, select: { period: true } });
  const expectedLock = new Date(asOf.getFullYear(), asOf.getMonth() - 1, 1); // bulan lalu seharusnya sudah ditutup
  const lockLag = lastLock
    ? (expectedLock.getFullYear() - Number(lastLock.period.slice(0, 4))) * 12 + (expectedLock.getMonth() + 1 - Number(lastLock.period.slice(5, 7)))
    : null;
  const ods = await odsStatus(db, year, now);
  const odsLate = ods.schedule.filter((s) => s.status === "TERLAMBAT").length;
  const odsDone = ods.schedule.filter((s) => s.status.startsWith("DISAMPAIKAN")).length;
  const odsDue = ods.schedule.filter((s) => s.status !== "PERIODE_BERJALAN").length;
  const prevShu = await db.shuDistribution.findUnique({ where: { year: year - 1 }, select: { year: true } });

  // ---- Indikator ------------------------------------------------------------------------
  const roa = pct(shu * annualize, totalAssets);
  const roe = pct(shu * annualize, equity);
  const ind: Indicator[] = [];
  const add = (i: Indicator) => ind.push(i);
  const modal = pct(equity, totalAssets);
  add({ key: "modal", aspect: "Permodalan", label: "Modal sendiri terhadap total aset", value: modal, unit: "pct", status: grade(modal, (x) => x >= 20, (x) => x >= 10), target: "≥ 20% baik · 10–20% cukup", formula: "Ekuitas ÷ Total aset" });
  const nplR = pct(npl, outstanding);
  add({ key: "npl", aspect: "Kualitas Pinjaman", label: "Pinjaman bermasalah (tunggakan > 90 hari)", value: outstanding ? nplR : null, unit: "pct", status: outstanding ? grade(nplR, (x) => x <= 5, (x) => x <= 10) : "NA", target: "≤ 5% baik · 5–10% cukup", formula: "Sisa pokok pinjaman menunggak > 90 hari ÷ Sisa pokok pinjaman anggota" });
  const cover = npl ? pct(penyisihan, npl) : null;
  add({ key: "cadangan", aspect: "Kualitas Pinjaman", label: "Cadangan penyisihan terhadap pinjaman bermasalah", value: cover, unit: "pct", display: npl ? undefined : "Tidak ada pinjaman bermasalah", status: npl ? grade(cover, (x) => x >= 100, (x) => x >= 50) : outstanding ? "BAIK" : "NA", target: "≥ 100% baik · 50–100% cukup", formula: "Saldo penyisihan piutang (1209) ÷ Pinjaman bermasalah" });
  const coll = pct(paidAmt, dueAmt);
  add({ key: "tagih", aspect: "Kualitas Pinjaman", label: "Ketertagihan angsuran tahun berjalan", value: dueAmt ? coll : null, unit: "pct", status: dueAmt ? grade(coll, (x) => x >= 95, (x) => x >= 85) : "NA", target: "≥ 95% baik · 85–95% cukup", formula: "Angsuran terbayar ÷ Angsuran jatuh tempo (Jan s.d. tanggal acuan)" });
  const bopo = pct(totalExpense, totalRevenue);
  add({ key: "efisiensi", aspect: "Efisiensi", label: "Beban terhadap pendapatan", value: totalRevenue ? bopo : null, unit: "pct", status: totalRevenue ? grade(bopo, (x) => x <= 70, (x) => x <= 90) : "NA", target: "≤ 70% baik · 70–90% cukup", formula: "Total beban ÷ Total pendapatan (tahun berjalan)" });
  const cashR = pct(cash, liabilities);
  add({ key: "kas", aspect: "Likuiditas", label: "Kas & bank terhadap kewajiban", value: liabilities ? cashR : null, unit: "pct", status: liabilities ? grade(cashR, (x) => x >= 10 && x <= 25, (x) => x >= 5 && x <= 40) : "NA", target: "10–25% baik (di atas 40% = dana menganggur)", formula: "Kas & bank ÷ Total kewajiban" });
  const ldr = pct(piutangAnggota, danaAnggota);
  add({ key: "ldr", aspect: "Likuiditas", label: "Pinjaman terhadap dana anggota", value: danaAnggota ? ldr : null, unit: "pct", status: danaAnggota ? grade(ldr, (x) => x >= 75 && x <= 100, (x) => x >= 50 && x <= 110) : "NA", target: "75–100% baik · 50–75% cukup", formula: "Piutang pembiayaan anggota ÷ (Simpanan pokok + wajib + sukarela)" });
  add({ key: "roa", aspect: "Rentabilitas & Pertumbuhan", label: "SHU terhadap total aset (disetahunkan)", value: totalAssets ? roa : null, unit: "pct", status: totalAssets ? grade(roa, (x) => x >= 5, (x) => x >= 2) : "NA", target: "≥ 5% baik · 2–5% cukup", formula: `SHU tahun berjalan × 12/${monthsElapsed} ÷ Total aset` });
  add({ key: "roe", aspect: "Rentabilitas & Pertumbuhan", label: "SHU terhadap modal sendiri (disetahunkan)", value: equity > 0 ? roe : null, unit: "pct", status: equity > 0 ? grade(roe, (x) => x >= 10, (x) => x >= 5) : "NA", target: "≥ 10% baik · 5–10% cukup", formula: `SHU tahun berjalan × 12/${monthsElapsed} ÷ Ekuitas` });
  const growth = assetsOpening ? pct(totalAssets - assetsOpening, assetsOpening) : null;
  add({ key: "tumbuhAset", aspect: "Rentabilitas & Pertumbuhan", label: "Pertumbuhan aset sejak awal tahun", value: growth, unit: "pct", status: grade(growth, (x) => x >= 0, (x) => x >= -5), target: "≥ 0% baik · turun ≤ 5% cukup", formula: "(Aset tanggal acuan − Aset 1 Januari) ÷ Aset 1 Januari" });
  const memberGrowth = membersAtStart ? pct(joined - exited, membersAtStart) : null;
  add({ key: "tumbuhAnggota", aspect: "Rentabilitas & Pertumbuhan", label: "Pertumbuhan bersih anggota", value: memberGrowth, unit: "pct", status: grade(memberGrowth, (x) => x >= 0, (x) => x >= -5), target: "≥ 0% baik", formula: "(Anggota masuk − keluar) ÷ Anggota 1 Januari", note: `${joined} masuk, ${exited} keluar${exitNote}` });
  const revShare = pct(revAnggota, totalRevenue);
  add({ key: "jatidiri", aspect: "Jatidiri Koperasi", label: "Pendapatan dari pelayanan kepada anggota", value: totalRevenue ? revShare : null, unit: "pct", status: totalRevenue ? grade(revShare, (x) => x >= 90, (x) => x >= 75) : "NA", target: "≥ 90% baik · 75–90% cukup", formula: "Pendapatan dari anggota ÷ Total pendapatan" });
  const partisipasi = pct(borrowers, activeMembers);
  add({ key: "partisipasi", aspect: "Jatidiri Koperasi", label: "Anggota yang memanfaatkan pembiayaan", value: activeMembers ? partisipasi : null, unit: "pct", status: activeMembers ? grade(partisipasi, (x) => x >= 30, (x) => x >= 15) : "NA", target: "≥ 30% baik · 15–30% cukup", formula: "Anggota dengan pinjaman berjalan ÷ Anggota aktif", note: `${borrowers} dari ${activeMembers} anggota` });
  add({ key: "proses", aspect: "Layanan & Kepatuhan", label: "Rata-rata waktu pengajuan sampai pencairan", value: avgProcessDays, unit: "days", status: grade(avgProcessDays, (x) => x <= 3, (x) => x <= 7), target: "≤ 3 hari baik · 4–7 hari cukup", formula: "Rata-rata (tanggal cair − tanggal pengajuan) pinjaman yang cair tahun ini", note: `${disbursed.length} pinjaman cair` });
  add({ key: "tutupBuku", aspect: "Layanan & Kepatuhan", label: "Keterlambatan tutup buku bulanan", value: lockLag === null ? null : Math.max(0, lockLag), unit: "months", display: lastLock ? undefined : "Belum ada periode dikunci", status: lockLag === null ? "PERHATIAN" : grade(lockLag, (x) => x <= 0, (x) => x <= 1), target: "Bulan lalu sudah dikunci = baik · tertinggal 1 bulan = cukup", formula: "Selisih bulan antara bulan lalu dan periode terakhir yang dikunci" });
  add({ key: "ods", aspect: "Layanan & Kepatuhan", label: "Laporan ODS yang sudah jatuh tempo", value: odsDue ? odsDone : null, unit: "text", display: odsDue ? `${odsDone} dari ${odsDue} disampaikan${odsLate ? `, ${odsLate} terlambat` : ""}` : "Belum ada yang jatuh tempo", status: odsDue ? (odsLate ? "PERHATIAN" : "BAIK") : "NA", target: "Semua laporan jatuh tempo sudah disampaikan", formula: "Jadwal pelaporan ODS Mandiri sesuai kategori usaha koperasi" });
  const ratDeadline = new Date(year, 5, 30, 23, 59, 59);
  add({ key: "rat", aspect: "Layanan & Kepatuhan", label: `Penetapan SHU tahun buku ${year - 1} (RAT)`, value: null, unit: "text", display: prevShu ? "Sudah ditetapkan" : asOf <= ratDeadline ? "Belum, batas akhir Juni" : "Belum ditetapkan", status: prevShu ? "BAIK" : asOf <= ratDeadline ? "CUKUP" : "PERHATIAN", target: "SHU tahun lalu ditetapkan melalui RAT paling lambat Juni", formula: "Ada penetapan SHU tahun buku sebelumnya di aplikasi" });

  // Terapkan ambang yang diatur pengurus (default = rekomendasi aplikasi)
  for (const i of ind) {
    const def = PARAM_DEFS.find((d) => d.key === i.key);
    if (!def) continue;
    const rule = params.rules[def.key] ?? def.rule;
    i.rule = rule;
    i.scaleMin = def.scaleMin ?? 0;
    i.scaleMax = Math.max(def.scaleMax, rule.fairHi ?? 0, rule.fair, rule.good, i.value ?? 0);
    i.target = describeRule(rule, def.unit);
    if (i.value !== null && i.display === undefined) i.status = gradeRule(i.value, rule);
  }

  // Target tahunan vs realisasi
  const realisasi: Record<string, number> = {
    shu, penyaluran: disbursed.reduce((s, l) => s + l.principalAmount, 0), pendapatan: totalRevenue,
    anggotaBaru: joined, totalAset: totalAssets, danaAnggota,
  };
  const yearTargets = params.targets[String(year)] ?? {};
  const expectedPct = year < now.getFullYear() ? 100 : Math.round((monthsElapsed / 12) * 1000) / 10;
  const targets = TARGET_DEFS.map((t) => {
    const target = yearTargets[t.key] ?? null;
    const actual = realisasi[t.key] ?? 0;
    return { key: t.key, label: t.label, unit: t.unit, flow: t.flow, target, actual, pct: target ? Math.round((actual / target) * 1000) / 10 : null, expectedPct: t.flow ? expectedPct : 100 };
  });

  const summary = { BAIK: 0, CUKUP: 0, PERHATIAN: 0, NA: 0 } as Record<KinerjaStatus, number>;
  for (const i of ind) summary[i.status]++;

  return {
    year,
    asOf: asOf.toISOString(),
    monthsElapsed,
    headline: {
      totalAssets, assetsOpening, equity, liabilities, cash, outstanding, danaAnggota,
      revenue: totalRevenue, expense: totalExpense, shu,
      activeMembers, membersAtStart, joined, exited,
      disbursedCount: disbursed.length, disbursedAmount: disbursed.reduce((s, l) => s + l.principalAmount, 0),
    },
    collectibility: [
      { key: "lancar", label: "Lancar", amount: buckets.lancar, count: bucketCount.lancar },
      { key: "d1_30", label: "Terlambat 1–30 hari", amount: buckets.d1_30, count: bucketCount.d1_30 },
      { key: "d31_90", label: "Terlambat 31–90 hari", amount: buckets.d31_90, count: bucketCount.d31_90 },
      { key: "d90", label: "Bermasalah > 90 hari", amount: buckets.d90, count: bucketCount.d90 },
    ],
    months: months.filter((m) => m.month <= (year < now.getFullYear() ? 12 : asOf.getMonth() + 1)),
    indicators: ind,
    targets,
    hasTargets: Object.keys(yearTargets).length > 0,
    summary,
    balanced: fs.checks.balanced,
  };
}
