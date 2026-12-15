// Uji pelunasan dipercepat dalam transaksi yang DI-ROLLBACK (DB uji ksp_test).
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const { requestPayoff, transitionLoan } = await import(`${APP}/lib/services/loans.ts`);
const { generatePayroll } = await import(`${APP}/lib/services/payroll.ts`);

let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " â€” " + info : ""}`); if (ok) pass++; else fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m); }
}
async function actor(t: any, username: string) {
  const u = await t.user.findUniqueOrThrow({ where: { username }, include: { roles: true } });
  return { id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r: any) => r.role) };
}

await prisma.$transaction(async (t: any) => {
  const [bend, siti, fajar] = await Promise.all(["bendahara", "siti", "fajar"].map((u) => actor(t, u)));
  const loan = await t.loan.findFirstOrThrow({ where: { memberId: siti.memberId, status: "DICAIRKAN" }, include: { installments: { where: { status: "PENDING" }, orderBy: { installmentNo: "asc" } } } });
  const period = loan.installments[0].dueDate.toISOString().slice(0, 7);
  const posted = await t.payrollBatch.findFirst({ where: { period, status: "POSTED" } });
  if (!posted) await generatePayroll(t, { actor: bend, period });
  const tb = async () => { const a = await t.journalLine.aggregate({ _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };

  await expectError("Anggota lain tidak bisa mengajukan pelunasan pinjaman Siti", () => requestPayoff(t, { actor: fajar, loanId: loan.id }), "tidak ditemukan");
  const r = await requestPayoff(t, { actor: siti, loanId: loan.id, note: "transfer besok" });
  check("Siti mengajukan pelunasan + nominal", !!r.loan.payoffRequestedAt && r.quote.total >= loan.remainingPrincipal, `Rp ${r.quote.total.toLocaleString("id-ID")}`);
  await expectError("Pengajuan ganda ditolak", () => requestPayoff(t, { actor: siti, loanId: loan.id }), "sudah diajukan");
  const notif = await t.notification.count({ where: { title: { contains: `Pengajuan Pelunasan ${loan.loanNumber}` } } });
  check("Bendahara mendapat notifikasi", notif >= 1);

  await expectError("Transfer tanpa no. bukti ditolak", () => transitionLoan(t, { actor: bend, loanId: loan.id, action: "EARLY_PAYOFF", paymentMethod: "TRANSFER" }), "bukti transfer");
  await expectError("Siti tidak bisa melunasi sendiri (hanya Bendahara)", () => transitionLoan(t, { actor: siti, loanId: loan.id, action: "EARLY_PAYOFF", paymentMethod: "TUNAI" }), "");
  const before = await tb();
  await transitionLoan(t, { actor: bend, loanId: loan.id, action: "EARLY_PAYOFF", paymentMethod: "TRANSFER", transferRef: "TRF-123" });
  const after = await t.loan.findUniqueOrThrow({ where: { id: loan.id }, include: { installments: true } });
  check("Status LUNAS, sisa 0", after.status === "LUNAS" && after.remainingPrincipal === 0);
  check("Bukti tersimpan & pengajuan ditutup", after.paidOffRef?.startsWith("Transfer") && after.paidOffRef?.endsWith("TRF-123") && !!after.paidOffAt && !after.payoffRequestedAt, after.paidOffRef);
  check("Cicilan tersisa dibatalkan", after.installments.every((i: any) => i.status !== "PENDING"));
  check("Jurnal tetap seimbang", (await tb()) === before);

  if (!posted) {
    const b = await t.payrollBatch.findUniqueOrThrow({ where: { period } });
    check(`Rekap payroll ${period} ditandai perlu hitung ulang`, b.needsRecalc === true, b.recalcNote ?? "");
    await generatePayroll(t, { actor: bend, period });
    const b2 = await t.payrollBatch.findUniqueOrThrow({ where: { period }, include: { items: { where: { memberId: siti.memberId } } } });
    check("Hitung ulang â†’ tanda hilang", b2.needsRecalc === false);
    const loanLeft = await t.loan.count({ where: { memberId: siti.memberId, status: "DICAIRKAN", type: loan.type } });
    const amt = loan.type === "CASH" ? b2.items[0]?.cashLoanAmount : b2.items[0]?.goodsLoanAmount;
    check("Cicilan pinjaman yang dilunasi tidak lagi dipotong", loanLeft > 0 || !amt, `cicilan ${loan.type}: ${amt ?? 0}`);
  } else console.log(`(lewati uji rekap: periode ${period} sudah POSTED)`);

  console.log(`\nHasil: ${pass} lulus, ${fail} gagal â€” rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 60000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();

