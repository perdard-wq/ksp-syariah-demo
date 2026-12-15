// Uji multi-bank, dana non-halal, aset & penyusutan, penyisihan, hapus buku, kunci periode, laporan lengkap — ROLLBACK, DB uji.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const L = await import(`${APP}/lib/services/ledger.ts`);
const C = await import(`${APP}/lib/services/cashAccounts.ts`);
const K = await import(`${APP}/lib/services/closing.ts`);
const S = await import(`${APP}/lib/services/statements.ts`);

let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m); }
}
async function actor(t: any, username: string) {
  const u = await t.user.findUniqueOrThrow({ where: { username }, include: { roles: true } });
  return { id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r: any) => r.role) };
}
const bal = async (t: any, code: string) => { const a = await t.journalLine.aggregate({ where: { account: { code } }, _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };
const tb = async (t: any) => { const a = await t.journalLine.aggregate({ _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };

await prisma.$transaction(async (t: any) => {
  const [bend, ketua, siti] = await Promise.all(["bendahara", "ketua", "siti"].map((u) => actor(t, u)));
  await t.bookLock.deleteMany({});
  const tb0 = await tb(t);
  const main = await C.resolveCashAccount(t);
  check("Rekening utama = 1101", main.code === "1101");

  // --- Multi-bank ---
  const konv = await C.createCashAccount(t, bend, { label: "Rekening Payroll", kind: "BANK", bankName: "Bank Konvensional", accountNumber: "123", isSyariah: false });
  check("Rekening baru mendapat akun 1102", konv.code === "1102");
  await expectError("Anggota biasa tidak bisa menambah rekening", () => C.createCashAccount(t, siti, { label: "X Bank", kind: "BANK", bankName: "X", isSyariah: true }), "Bendahara");
  const main0 = await bal(t, "1101");
  await L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "MUTASI_ANTAR_REKENING", amount: 1000000, description: "Pindah dana", cashAccountCode: "1101", targetCashAccountCode: "1102" });
  check("Mutasi: 1101 berkurang, 1102 bertambah, total kas tetap", (await bal(t, "1101")) === main0 - 1000000 && (await bal(t, "1102")) === 1000000);
  await expectError("Mutasi melebihi saldo ditolak", () => L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "MUTASI_ANTAR_REKENING", amount: 5000000, description: "x", cashAccountCode: "1102", targetCashAccountCode: "1101" }), "tidak mencukupi");
  await expectError("Rekening utama tidak bisa dinonaktifkan", () => C.updateCashAccount(t, bend, "1101", { isActive: false }), "utama");
  await expectError("Rekening bersaldo tidak bisa dinonaktifkan", () => C.updateCashAccount(t, bend, "1102", { isActive: false }), "Saldo rekening");

  // --- Bunga bank: syariah vs konvensional ---
  const rev0 = -(await bal(t, "4102")), nh0 = -(await bal(t, "2108"));
  await L.recordCashTransaction(t, { actor: bend, direction: "IN", category: "BAGI_HASIL_BANK", amount: 20000, description: "Bunga Nov", cashAccountCode: "1102" });
  await L.recordCashTransaction(t, { actor: bend, direction: "IN", category: "BAGI_HASIL_BANK", amount: 30000, description: "Bagi hasil Nov", cashAccountCode: "1101" });
  check("Bunga bank konvensional -> 2108 (non-halal), bukan pendapatan", -(await bal(t, "2108")) === nh0 + 20000);
  check("Bagi hasil bank syariah -> 4102 (pendapatan)", -(await bal(t, "4102")) === rev0 + 30000);
  await expectError("Penyaluran non-halal melebihi saldo ditolak", () => L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "NON_HALAL_KELUAR", amount: 999999, description: "x" }), "tidak mencukupi");
  await L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "NON_HALAL_KELUAR", amount: 20000, description: "Sumbangan fasilitas umum", cashAccountCode: "1102" });
  check("Penyaluran non-halal mengurangi 2108", -(await bal(t, "2108")) === nh0);

  // --- Simpanan ke rekening tertentu ---
  const b1102 = await bal(t, "1102");
  await L.recordSavingTransaction(t, { actor: bend, memberId: siti.memberId, type: "SUKARELA", direction: "DEPOSIT", amount: 100000, description: "Setoran via transfer", cashAccountCode: "1102" });
  check("Setoran simpanan masuk ke rekening yang dipilih", (await bal(t, "1102")) === b1102 + 100000);

  // --- Aset tetap & penyusutan ---
  const at = new Date("2026-11-26T10:00:00");
  const buy = await L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "ASET_TETAP_BELI", amount: 4800000, description: "Laptop bendahara", usefulLifeMonths: 48, at });
  const asset = await t.fixedAsset.findUnique({ where: { cashTransactionId: buy.id } });
  check("Pembelian aset membuat kartu aset", !!asset && asset.cost === 4800000);
  await expectError("Aset tanpa masa manfaat ditolak", () => L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "ASET_TETAP_BELI", amount: 100000, description: "x" }), "masa manfaat");
  const r1 = await K.runMonthEnd(t, { actor: bend, period: "2026-12", now: new Date("2027-01-03T09:00:00") });
  check("Penyusutan Des = 100.000 (4,8 jt / 48 bln)", r1.depreciation === 100000, String(r1.depreciation));
  const r1b = await K.runMonthEnd(t, { actor: bend, period: "2026-12", now: new Date("2027-01-03T09:00:00") });
  check("Proses akhir bulan idempoten (dijalankan ulang = 0)", r1b.depreciation === 0 && r1b.allowanceAdjustment === 0);
  await expectError("Koreksi pembelian aset yang sudah disusutkan ditolak", () => L.reverseCashTransaction(t, { actor: bend, id: buy.id, reason: "salah input aset" }), "disusutkan");

  // --- Penyisihan & hapus buku ---
  const loan = await t.loan.findFirstOrThrow({ where: { status: "DICAIRKAN", memberId: { not: ketua.memberId } }, include: { installments: { where: { status: "PENDING" }, orderBy: { installmentNo: "asc" }, take: 1 } } });
  await t.loanInstallment.update({ where: { id: loan.installments[0].id }, data: { dueDate: new Date("2026-04-01") } });
  const al = await K.computeAllowance(t, new Date("2026-11-26"));
  const row = al.rows.find((r: any) => r.id === loan.id);
  check("Tunggakan > 180 hari = MACET, penyisihan 100%", row?.kol === "MACET" && row.allowance === loan.remainingPrincipal, `${row?.daysOverdue} hari`);
  await expectError("Hapus buku oleh Bendahara ditolak (hanya Ketua)", () => K.writeOffLoan(t, { actor: bend, loanId: loan.id, reason: "keputusan rapat 01" }), "Ketua");
  const r2 = await K.runMonthEnd(t, { actor: bend, period: "2026-11", now: new Date("2026-11-26T12:00:00") });
  check("Penyisihan dibukukan sesuai kebutuhan", -(await bal(t, "1209")) === r2.allowanceRequired, String(r2.allowanceRequired));
  const w = await K.writeOffLoan(t, { actor: ketua, loanId: loan.id, reason: "Keputusan rapat pengurus No. 01/2026", now: new Date("2026-11-26T13:00:00") });
  const l2 = await t.loan.findUnique({ where: { id: loan.id } });
  check("Hapus buku: status DIHAPUSBUKUKAN, sisa 0, dibebankan ke penyisihan", l2.status === "DIHAPUSBUKUKAN" && l2.remainingPrincipal === 0 && w.fromAllowance === w.amount);

  // --- Rekonsiliasi bank ---
  await expectError("Rekonsiliasi berselisih tanpa catatan ditolak", () => C.saveReconciliation(t, bend, { code: "1102", period: "2026-11", statementBalance: 1 }), "selisih");
  const rec = await C.saveReconciliation(t, bend, { code: "1102", period: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`, statementBalance: await bal(t, "1102") });
  check("Rekonsiliasi cocok tersimpan (selisih 0)", rec.difference === 0);

  // --- Laporan keuangan lengkap ---
  for (const p of [{ type: "BULAN", year: 2026, month: 11 }, { type: "TAHUN", year: 2026 }]) {
    const r = await S.buildFinancialStatements(t, p);
    check(`Laporan ${p.type}: neraca seimbang, arus kas & ekuitas cocok`, r.checks.balanced && r.checks.cashFlowMatches && r.checks.equityMatches, JSON.stringify(r.checks));
  }
  const ry = await S.buildFinancialStatements(t, { type: "TAHUN", year: 2026 });
  check("PHU memisahkan pendapatan anggota & non-anggota", ry.phu.revAnggota > 0 && ry.phu.revNonAnggota >= 30000, `anggota ${ry.phu.revAnggota}, non ${ry.phu.revNonAnggota}`);
  check("Dana kebajikan: non-halal masuk sumber", ry.danaKebajikan.sources.some((s: any) => s.label.includes("non-halal") && s.amount >= 20000));
  check("Neraca: kontra-aset (penyisihan, akumulasi penyusutan) negatif", ry.posisiKeuangan.asetGroups.flatMap((g: any) => g.rows).filter((x: any) => ["1209", "1302"].includes(x.code)).every((x: any) => x.balance <= 0));
  check("CALK: pihak berelasi terisi", ry.calk.relatedParties.length > 0, String(ry.calk.relatedParties.length));
  check("Jadwal KUK 1-2: semester & tahunan", S.reportingSchedule(2026, 1).map((s: any) => s.type).join() === "SEM1,TAHUN");

  // --- Kunci periode ---
  await expectError("Kunci bulan berjalan ditolak", () => K.lockPeriod(t, { actor: bend, period: "2027-01", now: new Date("2027-01-10") }), "sudah berakhir");
  await t.payrollBatch.deleteMany({ where: { status: "DRAFT" } });
  await K.lockPeriod(t, { actor: bend, period: "2026-11", now: new Date("2026-12-05") });
  await expectError("Transaksi bertanggal bulan terkunci ditolak", () => L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "OPERASIONAL", amount: 1000, description: "ATK", at: new Date("2026-11-20") }), "dikunci");
  await expectError("Proses akhir bulan pada periode terkunci ditolak", () => K.runMonthEnd(t, { actor: bend, period: "2026-11", now: new Date("2026-12-05") }), "dikunci");
  await expectError("Buka kunci oleh Bendahara ditolak", () => K.unlockPeriod(t, { actor: bend, reason: "perlu koreksi data" }), "Ketua");
  await K.unlockPeriod(t, { actor: ketua, reason: "Koreksi transaksi November" });
  check("Setelah dibuka Ketua, transaksi bisa dicatat lagi", !!(await L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "OPERASIONAL", amount: 1000, description: "ATK", at: new Date("2026-11-20") })));
  check("Kunci & buka kunci tercatat di Audit Trail", (await t.auditLog.count({ where: { action: { in: ["LOCK_PERIOD", "UNLOCK_PERIOD"] } } })) >= 2);

  check("Jurnal tetap seimbang di akhir uji", (await tb(t)) === tb0);
  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 180000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
