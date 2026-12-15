// Uji kepatuhan SOP Simpan Pinjam — ROLLBACK, DB uji ksp_test, anggota uji dibuat di dalam transaksi.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const LO = await import(`${APP}/lib/services/loans.ts`);
const PL = await import(`${APP}/lib/services/plafon.ts`);
const PY = await import(`${APP}/lib/services/payroll.ts`);
const C = await import(`${APP}/lib/services/cashAccounts.ts`);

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
const AT = new Date("2026-11-26T10:00:00");

async function newMember(t: any, tag: string, employmentType: string, joinDate: Date, pokok = 50000, wajib = 125000) {
  const m = await t.member.create({ data: { memberNumber: `UJI-${tag}`, employeeId: `9999${tag}`, fullName: `Anggota Uji ${tag}`, department: "Uji", employmentType, joinDate, positionCode: "AT", contractEndDate: employmentType === "OUTSOURCING" ? new Date("2028-12-31") : null } });
  for (const [type, balance] of [["POKOK", pokok], ["WAJIB", wajib], ["SUKARELA", 0]] as const) await t.savingAccount.create({ data: { memberId: m.id, type, balance } });
  return m;
}

await prisma.$transaction(async (t: any) => {
  const [sek, verif, bend, ketua] = await Promise.all(["sekretaris", "verifikatur", "bendahara", "ketua"].map((u) => actor(t, u)));
  const old = new Date("2026-06-01");
  const asn = await newMember(t, "A1", "ASN", old);
  const ppnpn = await newMember(t, "P1", "PPNPN", old, 50000, 100000);
  const baru = await newMember(t, "N1", "ASN", new Date("2026-11-10"));
  const tanpaWajib = await newMember(t, "W0", "ASN", old, 50000, 0);

  // Simpanan pokok
  check("Simpanan pokok standar Rp50.000 (Pasal 2.3)", (await t.cooperativeSetting.findUnique({ where: { key: "defaultPrincipalSaving" } })).value === "50000");

  // Plafon per kelompok
  const eA = await PL.getLoanEligibility(t, asn.id, AT);
  const eP = await PL.getLoanEligibility(t, ppnpn.id, AT);
  check("Pinjaman ASN maks Rp15 jt (Pasal 3.4)", eA.CASH.maxAmount === 15000000, String(eA.CASH.maxAmount));
  check("Pinjaman PPNPN maks Rp7,5 jt (Pasal 3.5)", eP.CASH.maxAmount === 7500000, String(eP.CASH.maxAmount));
  check("Pembiayaan ASN maks Rp20 jt, tenor 12 (Pasal 4.4)", eA.GOODS.maxAmount === 20000000 && eA.GOODS.maxTenor === 12);
  check("Pembiayaan PPNPN maks Rp10 jt, tenor 15 (Pasal 4.5)", eP.GOODS.maxAmount === 10000000 && eP.GOODS.maxTenor === 15);
  check("Batas tidak lagi bergantung pada simpanan (5x)", eA.plafon.savingMultiplier === 0);

  // Syarat keanggotaan
  const eN = await PL.getLoanEligibility(t, baru.id, AT);
  check("Anggota < 1 bulan ditolak (Pasal 3.3)", eN.CASH.mode === "BLOCKED" && /1 bulan/.test(eN.CASH.reason ?? ""), eN.CASH.reason);
  const eW = await PL.getLoanEligibility(t, tanpaWajib.id, AT);
  check("Belum bayar simpanan wajib ditolak (Pasal 3.3)", eW.GOODS.mode === "BLOCKED" && /wajib/.test(eW.GOODS.reason ?? ""), eW.GOODS.reason);

  await expectError("Pinjaman PPNPN Rp8 jt ditolak", () => LO.applyLoan(t, { actor: sek, memberId: ppnpn.id, type: "CASH", amount: 8000000, tenorMonths: 12, at: AT }), "Melebihi batas");
  await expectError("Pembiayaan PPNPN Rp12 jt ditolak", () => LO.applyLoan(t, { actor: sek, memberId: ppnpn.id, type: "GOODS", amount: 12000000, tenorMonths: 12, goodsName: "Motor", at: AT }), "Melebihi batas pembiayaan");

  // Pembiayaan: jasa 5% dibayar sekali, tidak menambah utang
  const g = await LO.applyLoan(t, { actor: sek, memberId: asn.id, type: "GOODS", amount: 10000000, downPayment: 2000000, tenorMonths: 12, goodsName: "Laptop", at: AT });
  check("Pembiayaan: utang = harga − DP (tanpa jasa)", g.principalAmount === 8000000, String(g.principalAmount));
  check("Jasa 5% dari nilai pembiayaan (Rp400.000)", g.adminFeeAmount === 400000, String(g.adminFeeAmount));

  // Pengesahan Subkoordinator (sisa penghasilan)
  await expectError("Pengesahan tanpa konfirmasi sisa penghasilan ditolak", () => LO.transitionLoan(t, { actor: verif, loanId: g.id, action: "VERIFY", at: AT }), "sisa penghasilan");
  await LO.transitionLoan(t, { actor: verif, loanId: g.id, action: "VERIFY", incomeConfirmed: true, verificationNote: "sisa tukin cukup", at: AT });
  check("Catatan pengesahan tersimpan", /sisa tukin cukup/.test((await t.loan.findUnique({ where: { id: g.id } })).verificationNote ?? ""));
  // Sekretaris boleh menyetujui (Pasal 5.2)
  await LO.transitionLoan(t, { actor: sek, loanId: g.id, action: "APPROVE", at: AT });
  check("Sekretaris dapat menyetujui bila Ketua berhalangan", (await t.loan.findUnique({ where: { id: g.id } })).status === "DISETUJUI");

  // Kas tidak cukup -> ditolak (Pasal 5.5)
  const empty = await C.createCashAccount(t, bend, { label: "Rekening Kosong", kind: "BANK", bankName: "BSI", isSyariah: true });
  await expectError("Pencairan ditolak bila kas rekening tidak cukup", () => LO.transitionLoan(t, { actor: bend, loanId: g.id, action: "DISBURSE", cashAccountCode: empty.code, serviceFeeMethod: "TUNAI", at: AT }), "tidak mencukupi");

  const rev0 = -(await bal(t, "4104"));
  await LO.transitionLoan(t, { actor: bend, loanId: g.id, action: "DISBURSE", serviceFeeMethod: "TUNAI", at: AT });
  const gd = await t.loan.findUnique({ where: { id: g.id }, include: { installments: true } });
  check("Jasa tunai diakui di 4104 saat pencairan", -(await bal(t, "4104")) === rev0 + 400000 && !!gd.adminFeePaidAt);
  check("Cicilan pembiayaan = 8 jt / 12 (tanpa jasa)", gd.installments.reduce((s: number, i: any) => s + i.amount, 0) === 8000000);

  // Jasa dipotong gaji bulan pertama
  const g2 = await LO.applyLoan(t, { actor: sek, memberId: ppnpn.id, type: "GOODS", amount: 6000000, tenorMonths: 15, goodsName: "Kulkas", at: AT });
  await LO.transitionLoan(t, { actor: verif, loanId: g2.id, action: "VERIFY", incomeConfirmed: true, at: AT });
  await LO.transitionLoan(t, { actor: ketua, loanId: g2.id, action: "APPROVE", at: AT });
  await LO.transitionLoan(t, { actor: bend, loanId: g2.id, action: "DISBURSE", serviceFeeMethod: "POTONG_GAJI", at: AT });
  check("Jasa 'potong gaji' belum diakui saat pencairan", !(await t.loan.findUnique({ where: { id: g2.id } })).adminFeePaidAt);
  const rows = await PY.computeDeductionRows(t, "2026-12");
  const row = rows.find((r: any) => r.member.id === ppnpn.id);
  check("Potongan Desember memuat jasa Rp300.000 (5% × 6 jt)", row?.adminFeeAmount === 300000, String(row?.adminFeeAmount));

  // Pinjaman ulang setelah 6 angsuran (Pasal 3.7)
  const c = await LO.applyLoan(t, { actor: sek, memberId: asn.id, type: "CASH", amount: 12000000, tenorMonths: 12, at: AT });
  await LO.transitionLoan(t, { actor: verif, loanId: c.id, action: "VERIFY", incomeConfirmed: true, at: AT });
  await LO.transitionLoan(t, { actor: ketua, loanId: c.id, action: "APPROVE", at: AT });
  await LO.transitionLoan(t, { actor: bend, loanId: c.id, action: "DISBURSE", at: AT });
  const inst = await t.loanInstallment.findMany({ where: { loanId: c.id }, orderBy: { installmentNo: "asc" } });
  await t.loanInstallment.updateMany({ where: { id: { in: inst.slice(0, 5).map((i: any) => i.id) } }, data: { status: "PAID", paidAmount: inst[0].amount } });
  let e = await PL.getLoanEligibility(t, asn.id, AT);
  check("5 angsuran: pinjaman ulang belum boleh", e.CASH.mode === "BLOCKED" && /6 kali/.test(e.CASH.reason ?? ""), e.CASH.reason);
  await t.loanInstallment.update({ where: { id: inst[5].id }, data: { status: "PAID", paidAmount: inst[5].amount } });
  e = await PL.getLoanEligibility(t, asn.id, AT);
  check("6 angsuran: pinjaman ulang boleh (melunasi sisa lama)", e.CASH.mode === "RENEWAL");
  e = await PL.getLoanEligibility(t, asn.id, AT);
  check("Pembiayaan ulang butuh 8 angsuran (Pasal 4.7)", e.GOODS.mode === "BLOCKED" && /8 kali/.test(e.GOODS.reason ?? ""), e.GOODS.reason);

  // Pemisahan tugas: pengesah tidak boleh menyetujui
  const verifUser = await t.user.findUnique({ where: { username: "verifikatur" } });
  await t.userRole.create({ data: { userId: verifUser.id, role: "SEKRETARIS" } });
  const verif2 = await actor(t, "verifikatur");
  const c2 = await LO.applyLoan(t, { actor: sek, memberId: ppnpn.id, type: "CASH", amount: 2000000, tenorMonths: 6, at: AT });
  await LO.transitionLoan(t, { actor: verif2, loanId: c2.id, action: "VERIFY", incomeConfirmed: true, at: AT });
  await expectError("Pengesah yang juga Sekretaris tidak boleh menyetujui pengajuan yang sama", () => LO.transitionLoan(t, { actor: verif2, loanId: c2.id, action: "APPROVE", at: AT }), "Pemisahan tugas");

  const tbA = await t.journalLine.aggregate({ _sum: { debit: true, credit: true } });
  check("Jurnal seimbang", tbA._sum.debit === tbA._sum.credit);
  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 180000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
