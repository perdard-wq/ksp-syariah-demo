import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, canView } from "@/lib/auth";
import { endOfPeriod, getLockedThrough } from "@/lib/accounting";
import { computeAllowance, listFixedAssets, periodOf } from "@/lib/services/closing";
import { reportingSchedule } from "@/lib/services/statements";
import { memberStatusInfo, summarizeMemberStatuses } from "@/lib/memberStatus";

export const dynamic = "force-dynamic";

/**
 * GET /api/oversight/summary — ringkasan untuk Pengawas (hanya baca):
 * indikator utama + temuan otomatis yang perlu ditindaklanjuti pengurus.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!canView(user, ["PENGAWAS", "KETUA"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const now = new Date();
  const staleLimit = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

  const [memberRows, savings, loans, overdueInst, officeLoans, pendingLoans, pendingForms, lastBatch, lines, noNip, osNoContract, zeroSaving, recentAudit, docsMonth] =
    await Promise.all([
      prisma.member.findMany({ select: { status: true, exitReason: true, exitDate: true, contractEndDate: true, plannedExitReason: true, employmentType: true } }),
      prisma.savingAccount.groupBy({ by: ["type"], _sum: { balance: true } }),
      prisma.loan.findMany({
        where: { status: "DICAIRKAN" },
        select: { type: true, remainingPrincipal: true, verifiedById: true, approvedById: true, disbursedById: true, loanNumber: true, isMigrated: true },
      }),
      prisma.loanInstallment.findMany({
        where: { status: { in: ["PENDING", "PARTIAL"] }, dueDate: { lt: new Date(now.getFullYear(), now.getMonth(), now.getDate()) }, loan: { status: "DICAIRKAN" } },
        select: { amount: true, paidAmount: true, loan: { select: { loanNumber: true, member: { select: { fullName: true } } } } },
      }),
      prisma.officeLoan.findMany({ where: { status: "DICAIRKAN" }, select: { loanNumber: true, officeUnit: true, remainingAmount: true, dueDate: true, approvedById: true, disbursedById: true, appliedById: true } }),
      prisma.loan.findMany({ where: { status: { in: ["DIAJUKAN", "TERVERIFIKASI", "DISETUJUI"] } }, select: { loanNumber: true, status: true, appliedAt: true } }),
      prisma.voluntarySavingRequest.count({ where: { status: "DIAJUKAN" } }),
      prisma.payrollBatch.findFirst({ orderBy: { period: "desc" }, select: { period: true, status: true, totalAmount: true, postedAt: true } }),
      prisma.journalLine.groupBy({ by: ["accountId"], _sum: { debit: true, credit: true } }),
      prisma.member.count({ where: { status: { not: "INACTIVE" }, employeeId: { startsWith: "BELUM-NIP" } } }),
      prisma.member.count({ where: { status: { not: "INACTIVE" }, employmentType: "OUTSOURCING", contractEndDate: null } }),
      prisma.member.count({ where: { status: "ACTIVE", savingAccounts: { every: { balance: 0 } } } }),
      prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { user: { select: { fullName: true } } } }),
      prisma.activityDocument.count({ where: { activityDate: { gte: new Date(now.getFullYear(), now.getMonth(), 1) } } }),
    ]);

  const accounts = await prisma.account.findMany({ select: { id: true, code: true, name: true, category: true, normalBalance: true } });
  const accById = new Map(accounts.map((a) => [a.id, a]));
  let totalDebit = 0;
  let totalCredit = 0;
  let cash = 0;
  let revenue = 0;
  let expense = 0;
  const gl = new Map<string, number>(); // saldo buku besar per kode akun menurut saldo normal
  for (const l of lines) {
    const d = l._sum.debit ?? 0;
    const c = l._sum.credit ?? 0;
    totalDebit += d;
    totalCredit += c;
    const a = accById.get(l.accountId);
    if (!a) continue;
    gl.set(a.code, a.normalBalance === "DEBIT" ? d - c : c - d);
    if (/^11\d\d$/.test(a.code)) cash += d - c;
    if (a.category === "REVENUE") revenue += c - d;
    if (a.category === "EXPENSE") expense += d - c;
  }

  // Rekonsiliasi buku pembantu (kartu anggota / daftar pinjaman) vs buku besar
  const shuUnpaid = await prisma.shuMemberShare.aggregate({ where: { paidAt: null }, _sum: { totalShare: true } });
  const shuArrearOpen = await prisma.shuArrear.aggregate({ where: { status: "BELUM", batch: { approvalStatus: "DISETUJUI" } }, _sum: { amount: true } });
  const accName = (code: string) => accounts.find((a) => a.code === code)?.name ?? code;
  const sumLoans = (t: string) => loans.filter((l) => l.type === t).reduce((s, l) => s + l.remainingPrincipal, 0);
  const reconciliation = [
    { code: "3101", subledger: "Kartu simpanan pokok anggota", sub: savings.find((s) => s.type === "POKOK")?._sum.balance ?? 0 },
    { code: "3102", subledger: "Kartu simpanan wajib anggota", sub: savings.find((s) => s.type === "WAJIB")?._sum.balance ?? 0 },
    { code: "2101", subledger: "Kartu simpanan sukarela anggota", sub: savings.find((s) => s.type === "SUKARELA")?._sum.balance ?? 0 },
    { code: "1201", subledger: "Sisa pinjaman (uang) aktif", sub: sumLoans("CASH") },
    { code: "1202", subledger: "Sisa pembiayaan (barang) aktif", sub: sumLoans("GOODS") },
    { code: "1203", subledger: "Sisa pinjaman kantor aktif", sub: officeLoans.reduce((s, o) => s + o.remainingAmount, 0) },
    { code: "2104", subledger: "SHU anggota belum dibayar (termasuk SHU tertunda)", sub: (shuUnpaid._sum.totalShare ?? 0) + (shuArrearOpen._sum.amount ?? 0) },
  ].map((r) => ({ ...r, account: accName(r.code), ledger: gl.get(r.code) ?? 0, diff: (gl.get(r.code) ?? 0) - r.sub }));
  const unreconciled = reconciliation.filter((r) => r.diff !== 0);

  const count = (s: string) => memberRows.filter((m) => m.status === s).length;
  const memberSummary = summarizeMemberStatuses(memberRows, now);
  // Pinjaman berjalan yang cicilan terakhirnya melewati akhir masa kerja peminjam (pensiun/mutasi/kontrak)
  const beyondService = (
    await prisma.loan.findMany({
      where: { status: "DICAIRKAN", member: { status: { not: "INACTIVE" }, contractEndDate: { not: null } } },
      select: { loanNumber: true, member: { select: { contractEndDate: true } }, installments: { orderBy: { dueDate: "desc" }, take: 1, select: { dueDate: true } } },
    })
  ).filter((l) => l.installments[0] && l.member.contractEndDate && l.installments[0].dueDate > l.member.contractEndDate);
  const saving = (t: string) => savings.find((s) => s.type === t)?._sum.balance ?? 0;
  const overdueAmount = overdueInst.reduce((s, i) => s + i.amount - i.paidAmount, 0);
  const officeOverdue = officeLoans.filter((o) => o.dueDate && o.dueDate < now);

  // Pemisahan tugas: satu orang tidak boleh memverifikasi+menyetujui atau menyetujui+mencairkan pinjaman yang sama
  const sodLoans = loans.filter(
    (l) => !l.isMigrated && ((l.verifiedById && l.verifiedById === l.approvedById) || (l.approvedById && l.approvedById === l.disbursedById))
  );
  const sodOffice = officeLoans.filter((o) => (o.approvedById && o.approvedById === o.disbursedById) || (o.appliedById && o.appliedById === o.approvedById));
  const stale = pendingLoans.filter((l) => l.appliedAt < staleLimit);

  type Finding = { level: "TINGGI" | "SEDANG" | "INFO"; title: string; detail: string };
  const findings: Finding[] = [];
  if (totalDebit !== totalCredit) findings.push({ level: "TINGGI", title: "Jurnal tidak seimbang", detail: `Debit ${totalDebit.toLocaleString("id-ID")} ≠ Kredit ${totalCredit.toLocaleString("id-ID")}` });
  if (unreconciled.length)
    findings.push({
      level: "TINGGI",
      title: `Buku pembantu ≠ buku besar (${unreconciled.length} akun)`,
      detail: unreconciled.map((r) => `${r.code} ${r.account}: selisih Rp ${r.diff.toLocaleString("id-ID")}`).join("; "),
    });
  if (sodLoans.length + sodOffice.length > 0)
    findings.push({ level: "TINGGI", title: "Pemisahan tugas dilanggar", detail: [...sodLoans.map((l) => l.loanNumber), ...sodOffice.map((o) => o.loanNumber)].join(", ") });
  if (overdueInst.length) findings.push({ level: "SEDANG", title: `${overdueInst.length} angsuran lewat jatuh tempo`, detail: `Total Rp ${overdueAmount.toLocaleString("id-ID")}` });
  if (officeOverdue.length) findings.push({ level: "SEDANG", title: `${officeOverdue.length} pinjaman kantor lewat jatuh tempo`, detail: officeOverdue.map((o) => `${o.loanNumber} ${o.officeUnit}`).join(", ") });
  if (stale.length) findings.push({ level: "SEDANG", title: `${stale.length} pengajuan pinjaman > 7 hari belum selesai diproses`, detail: stale.map((l) => `${l.loanNumber} (${l.status})`).join(", ") });
  if (cash < 0) findings.push({ level: "TINGGI", title: "Saldo kas negatif di pembukuan", detail: `Rp ${cash.toLocaleString("id-ID")} — saldo awal kas kemungkinan belum diinput` });
  // Tutup buku, rekonsiliasi, tenggat laporan (Permenkop UKM 2/2024), dana non-halal
  const prev = periodOf(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const [lockedThrough, bankAccounts, kukSetting, pendingDep, allowanceNow] = await Promise.all([
    getLockedThrough(prisma),
    prisma.cashAccount.findMany({ where: { isActive: true, kind: "BANK" }, include: { reconciliations: { where: { period: prev } } } }),
    prisma.cooperativeSetting.findUnique({ where: { key: "kategoriUsahaKoperasi" } }),
    listFixedAssets(prisma, prev),
    computeAllowance(prisma, endOfPeriod(prev)),
  ]);
  const notRec = bankAccounts.filter((b) => !b.reconciliations.length);
  const recDiff = bankAccounts.filter((b) => b.reconciliations.some((r) => r.difference !== 0));
  if (notRec.length) findings.push({ level: "SEDANG", title: `Rekonsiliasi bank ${prev} belum dilakukan (${notRec.length} rekening)`, detail: notRec.map((b) => b.label).join(", ") });
  if (recDiff.length) findings.push({ level: "TINGGI", title: `Selisih rekonsiliasi bank ${prev}`, detail: recDiff.map((b) => `${b.label}: Rp ${b.reconciliations[0].difference.toLocaleString("id-ID")} (${b.reconciliations[0].note ?? "-"})`).join("; ") });
  const depPending = pendingDep.reduce((s, a) => s + a.pendingForPeriod, 0);
  const allowGap = allowanceNow.required - (gl.get("1209") ?? 0);
  if (depPending > 0 || allowGap !== 0)
    findings.push({ level: "SEDANG", title: `Proses akhir bulan ${prev} belum lengkap`, detail: [depPending > 0 ? `penyusutan belum dibukukan Rp ${depPending.toLocaleString("id-ID")}` : "", allowGap !== 0 ? `penyisihan piutang perlu disesuaikan Rp ${allowGap.toLocaleString("id-ID")}` : ""].filter(Boolean).join("; ") });
  if (!lockedThrough || lockedThrough < prev) findings.push({ level: "INFO", title: `Buku ${prev} belum dikunci`, detail: `Terkunci sampai: ${lockedThrough ?? "belum pernah"}. Kunci setelah laporan bulan itu final.` });
  const nonHalal = gl.get("2108") ?? 0;
  if (nonHalal > 0) findings.push({ level: "INFO", title: "Dana non-halal belum disalurkan", detail: `Saldo Rp ${nonHalal.toLocaleString("id-ID")} (bunga bank konvensional) — salurkan untuk kepentingan umum, bukan untuk operasional/SHU.` });
  const kuk = Number(kukSetting?.value ?? 1);
  const upcoming = [...reportingSchedule(now.getFullYear() - 1, kuk), ...reportingSchedule(now.getFullYear(), kuk)]
    .map((s) => ({ ...s, days: Math.ceil((new Date(s.due).getTime() - now.getTime()) / 86400000) }))
    .filter((s) => s.days >= 0 && s.days <= 30);
  for (const s of upcoming)
    findings.push({ level: s.days <= 7 ? "SEDANG" : "INFO", title: `Tenggat laporan ${s.label} ${s.periodYear}: ${new Date(s.due).toLocaleDateString("id-ID")} (${s.days} hari lagi)`, detail: "Unggah ke ODS Mandiri Kemenkop UKM (Permenkop UKM 2/2024), ditandatangani pengurus." });

  if (memberSummary.overdue)
    findings.push({ level: "SEDANG", title: `${memberSummary.overdue} anggota sudah lewat akhir masa kerja tetapi masih tercatat aktif`, detail: "Proses anggota keluar (menu Anggota & Simpanan → Keluar) agar simpanan dicairkan, pinjaman diperhitungkan, dan potongan gaji dihentikan." });
  const upcomingOnly = memberRows.filter((m) => { const s = memberStatusInfo(m, now); return s.group === "AKAN_KELUAR" && s.icon === "upcoming"; }).length;
  if (upcomingOnly) findings.push({ level: "INFO", title: `${upcomingOnly} anggota akan pensiun/mutasi/berakhir kontrak dalam 6 bulan`, detail: "Siapkan perhitungan pencairan simpanan dan pelunasan pinjaman; saring status \"Akan keluar\" di menu Anggota & Simpanan." });
  if (beyondService.length)
    findings.push({ level: "SEDANG", title: `${beyondService.length} pinjaman berjalan melewati akhir masa kerja peminjam`, detail: `${beyondService.map((l) => l.loanNumber).join(", ")} — sisa kewajiban diperhitungkan dengan simpanan saat keluar; pastikan simpanan mencukupi atau minta pelunasan sebelum tanggal tersebut.` });
  if (zeroSaving) findings.push({ level: "INFO", title: `${zeroSaving} anggota aktif bersaldo simpanan Rp 0`, detail: "Saldo awal simpanan belum diimpor" });
  if (noNip) findings.push({ level: "INFO", title: `${noNip} anggota tanpa NIP`, detail: "Lengkapi melalui menu Anggota" });
  if (osNoContract) findings.push({ level: "INFO", title: `${osNoContract} pegawai outsourcing tanpa tanggal akhir kontrak`, detail: "Belum bisa mengajukan pinjaman" });

  return NextResponse.json({
    generatedAt: now.toISOString(),
    members: { active: count("ACTIVE"), leave: count("LEAVE"), exited: count("INACTIVE"), upcoming: memberSummary.groups.AKAN_KELUAR, text: memberSummary.text, exitBy: memberSummary.exitBy },
    savings: { pokok: saving("POKOK"), wajib: saving("WAJIB"), sukarela: saving("SUKARELA") },
    loans: {
      cashCount: loans.filter((l) => l.type === "CASH").length,
      cashOutstanding: loans.filter((l) => l.type === "CASH").reduce((s, l) => s + l.remainingPrincipal, 0),
      goodsCount: loans.filter((l) => l.type === "GOODS").length,
      goodsOutstanding: loans.filter((l) => l.type === "GOODS").reduce((s, l) => s + l.remainingPrincipal, 0),
      officeCount: officeLoans.length,
      officeOutstanding: officeLoans.reduce((s, o) => s + o.remainingAmount, 0),
      overdueCount: overdueInst.length,
      overdueAmount,
    },
    pipeline: {
      diajukan: pendingLoans.filter((l) => l.status === "DIAJUKAN").length,
      terverifikasi: pendingLoans.filter((l) => l.status === "TERVERIFIKASI").length,
      disetujui: pendingLoans.filter((l) => l.status === "DISETUJUI").length,
      formulirSukarela: pendingForms,
    },
    finance: { cash, revenue, expense, shu: revenue - expense, balanced: totalDebit === totalCredit },
    payroll: lastBatch,
    documentsThisMonth: docsMonth,
    findings,
    reconciliation,
    lockedThrough,
    recentAudit: recentAudit.map((a) => ({ id: a.id, action: a.action, entityType: a.entityType, createdAt: a.createdAt, user: a.user?.fullName ?? "Sistem", role: a.role })),
  });
}
