// Uji: pemulihan hapus buku, pelepasan aset, pembatalan penetapan SHU — ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const L = await import(`${APP}/lib/services/ledger.ts`);
const K = await import(`${APP}/lib/services/closing.ts`);
const S = await import(`${APP}/lib/services/shu.ts`);
const ST = await import(`${APP}/lib/services/statements.ts`);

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
  const [bend, ketua] = await Promise.all(["bendahara", "ketua"].map((u) => actor(t, u)));
  await t.bookLock.deleteMany({});
  await t.shuDistribution.deleteMany({});
  const tb0 = await tb(t);

  // 3. Pembatalan penetapan SHU
  const now = new Date("2027-02-25T10:00:00");
  const before = await ST.buildFinancialStatements(t, { type: "TAHUN", year: 2026 });
  await S.finalizeShu(t, { actor: bend, year: 2026, ratDecisionNo: "01/RAT/2027", ratDecisionDate: new Date("2027-02-20"), now });
  await K.lockPeriod(t, { actor: bend, period: "2026-12", now: new Date("2027-01-10") }).catch(() => {});
  await expectError("Pembatalan oleh Bendahara ditolak (hanya Ketua)", () => S.cancelShu(t, { actor: bend, year: 2026, reason: "RAT perubahan No 02" }), "Ketua");
  const c = await S.cancelShu(t, { actor: ketua, year: 2026, reason: "Keputusan RAT perubahan No. 02/RAT/2027" });
  check("Penetapan dihapus & jurnal penutup dibalik (walau Desember terkunci)", !(await t.shuDistribution.findUnique({ where: { year: 2026 } })) && !!c.reversedJournal);
  const after = await ST.buildFinancialStatements(t, { type: "TAHUN", year: 2026 });
  check("Angka tahun buku kembali seperti sebelum penetapan", after.phu.shu === before.phu.shu && after.posisiKeuangan.totalEquity === before.posisiKeuangan.totalEquity && (await bal(t, "2104")) === 0, `SHU ${after.phu.shu}`);
  check("Status kembali SIMULASI", (await S.computeShu(t, 2026)).status === "SIMULASI");
  await S.finalizeShu(t, { actor: bend, year: 2026, ratDecisionNo: "02/RAT/2027", ratDecisionDate: new Date("2027-02-21"), now });
  check("SHU dapat ditetapkan ulang", (await S.computeShu(t, 2026)).status === "DITETAPKAN");
  await S.payShu(t, { actor: bend, year: 2026, method: "SUKARELA", at: new Date("2027-02-26T10:00:00") });
  await expectError("Pembatalan ditolak bila SHU sudah dibayarkan", () => S.cancelShu(t, { actor: ketua, year: 2026, reason: "Coba batalkan setelah dibayar" }), "sudah menerima");
  check("Audit pembatalan tercatat", (await t.auditLog.count({ where: { action: "CANCEL_SHU" } })) >= 1);

  await t.bookLock.deleteMany({});
  await t.shuMemberShare.deleteMany({}); await t.shuDistribution.deleteMany({});

  // 1. Pemulihan hapus buku
  const loan = await t.loan.findFirstOrThrow({ where: { status: "DICAIRKAN", memberId: { not: ketua.memberId } }, include: { installments: { where: { status: "PENDING" }, orderBy: { installmentNo: "asc" }, take: 1 } } });
  await t.loanInstallment.update({ where: { id: loan.installments[0].id }, data: { dueDate: new Date("2026-03-01") } });
  await K.runMonthEnd(t, { actor: bend, period: "2026-11", now: new Date("2026-11-26T12:00:00") });
  const w = await K.writeOffLoan(t, { actor: ketua, loanId: loan.id, reason: "Keputusan rapat pengurus No. 02/2026", now: new Date("2026-11-26T13:00:00") });
  await expectError("Pemulihan oleh Ketua ditolak (hanya Bendahara)", () => K.recoverWrittenOff(t, { actor: ketua, loanId: loan.id, amount: 1000, method: "TUNAI" }), "Bendahara");
  await expectError("Pemulihan melebihi sisa ditolak", () => K.recoverWrittenOff(t, { actor: bend, loanId: loan.id, amount: w.amount + 1, method: "TUNAI" }), "Melebihi");
  await expectError("Transfer tanpa nomor bukti ditolak", () => K.recoverWrittenOff(t, { actor: bend, loanId: loan.id, amount: 1000, method: "TRANSFER" }), "bukti");
  const r0 = -(await bal(t, "4105"));
  const p1 = await K.recoverWrittenOff(t, { actor: bend, loanId: loan.id, amount: 1000000, method: "TUNAI", now: new Date("2026-11-27T10:00:00") });
  check("Pemulihan sebagian: pendapatan 4105 bertambah, sisa berkurang", -(await bal(t, "4105")) === r0 + 1000000 && p1.remaining === w.amount - 1000000);
  const l2 = await t.loan.findUnique({ where: { id: loan.id } });
  check("Status tetap DIHAPUSBUKUKAN, piutang tidak dihidupkan", l2.status === "DIHAPUSBUKUKAN" && l2.remainingPrincipal === 0 && l2.recoveredAmount === 1000000);

  // 2. Pelepasan aset
  const buy = await L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "ASET_TETAP_BELI", amount: 4800000, description: "Printer kantor", usefulLifeMonths: 48, at: new Date("2026-10-15T10:00:00") });
  const asset = await t.fixedAsset.findUnique({ where: { cashTransactionId: buy.id } });
  await K.runMonthEnd(t, { actor: bend, period: "2026-11", now: new Date("2026-11-30T12:00:00") });
  const a1302 = await bal(t, "1302"), a1301 = await bal(t, "1301");
  await expectError("Pelepasan tanpa keterangan ditolak", () => K.disposeAsset(t, { actor: bend, assetId: asset.id, price: 0, note: "" }), "Keterangan");
  const disp = await K.disposeAsset(t, { actor: bend, assetId: asset.id, price: 4500000, note: "Dijual ke anggota karena ganti tipe", now: new Date("2026-12-01T10:00:00") });
  check("Nilai buku = 4,8 jt − 100 rb penyusutan", disp.bookValue === 4700000, String(disp.bookValue));
  check("Rugi pelepasan Rp200.000 dicatat di 5105", disp.gain === -200000 && (await bal(t, "5105")) === 200000);
  check("Aset & akumulasi penyusutan aset itu keluar dari neraca", (await bal(t, "1301")) === a1301 - 4800000 && (await bal(t, "1302")) === a1302 + 100000);
  check("Status aset DILEPAS", (await t.fixedAsset.findUnique({ where: { id: asset.id } })).status === "DILEPAS");
  await expectError("Aset yang sudah dilepas tidak bisa dilepas lagi", () => K.disposeAsset(t, { actor: bend, assetId: asset.id, price: 0, note: "rusak total" }), "tidak aktif");
  const rep = await ST.buildFinancialStatements(t, { type: "BULAN", year: 2026, month: 12 });
  check("Arus kas: penjualan aset masuk aktivitas investasi", rep.arusKas.investasi.rows.some((x: any) => /penjualan aset/i.test(x.label) && x.amount === 4500000), JSON.stringify(rep.arusKas.investasi.rows));
  check("Laporan tetap konsisten", rep.checks.balanced && rep.checks.cashFlowMatches && rep.checks.equityMatches, JSON.stringify(rep.checks));

  check("Jurnal seimbang di akhir uji", (await tb(t)) === tb0);
  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 180000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
