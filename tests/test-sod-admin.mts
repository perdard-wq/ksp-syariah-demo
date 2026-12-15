// Uji pemisahan tugas ADMIN — ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const R = await import(`${APP}/lib/roles.ts`);
const L = await import(`${APP}/lib/services/loans.ts`);
const C = await import(`${APP}/lib/services/closing.ts`);
const A = await import(`${APP}/lib/services/accounts.ts`);
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m); }
}
const asActor = (u: any) => ({ id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r: any) => r.role) });
await prisma.$transaction(async (t: any) => {
  const adminU = await t.user.findFirst({ where: { roles: { some: { role: "ADMIN" } } }, include: { roles: true } });
  const admin = asActor(adminU);
  check("hasAnyRole: ADMIN tidak otomatis lolos peran KETUA/BENDAHARA", !R.hasAnyRole(admin, ["KETUA"]) && !R.hasAnyRole(admin, ["BENDAHARA"]));
  check("hasAnyRole: ADMIN lolos bila dicantumkan eksplisit", R.hasAnyRole(admin, ["SEKRETARIS", "ADMIN"]));
  check("canView: ADMIN boleh MELIHAT menu Bendahara/Pengawas (tinjau)", R.canView(admin, ["BENDAHARA"]) && R.canView(admin, ["PENGAWAS"]));
  check("isReviewer: akun ADMIN murni = peninjau", R.isReviewer(admin));
  const bu = await t.businessUnit.findFirst();
  const mu = await t.user.findFirst({ where: { memberId: { not: null }, roles: { none: { role: "ADMIN" } } } });
  const mkLoan = (status: string) => t.loan.create({ data: { loanNumber: "UJI-" + status + Math.random().toString(36).slice(2, 7), businessUnitId: bu.id, memberId: mu.memberId, type: "CASH", principalAmount: 1000000, remainingPrincipal: 1000000, tenorMonths: 10, status, appliedAt: new Date() } });
  const loan = await mkLoan("DIAJUKAN");
  const loanApproved = await mkLoan("DISETUJUI");
  if (loan) {
    await expectError("ADMIN ditolak: verifikasi pinjaman", () => L.transitionLoan(t, { actor: admin, loanId: loan.id, action: "VERIFY" } as any), "Verifikatur");
    await expectError("ADMIN ditolak: persetujuan pinjaman", () => L.transitionLoan(t, { actor: admin, loanId: loan.id, action: "APPROVE" } as any), "Persetujuan hanya");
    await expectError("ADMIN ditolak: pencairan pinjaman", () => L.transitionLoan(t, { actor: admin, loanId: loanApproved.id, action: "DISBURSE", cashAccountCode: "1101" } as any), "Bendahara");
  } else console.log("(lewati) tidak ada pinjaman berstatus pengajuan di ksp_test");
  await expectError("ADMIN ditolak: proses akhir bulan", () => C.runMonthEnd(t, { actor: admin, period: "2026-11" }), "Bendahara");
  await expectError("ADMIN ditolak: kunci periode", () => C.lockPeriod(t, { actor: admin, period: "2026-11" }), "Bendahara/Ketua");
  // Penetapan peran
  const member = await t.user.findFirst({ where: { memberId: { not: null }, roles: { none: { role: "ADMIN" } } }, include: { roles: true } });
  await expectError("Peran ADMIN + BENDAHARA dalam satu akun ditolak", () => A.accountAction(t, admin, member.id, "SET_ROLES", ["ADMIN", "BENDAHARA"]), "Pemisahan tugas");
  await expectError("ADMIN tidak dapat memberi peran pengurus ke akun sendiri", () => A.accountAction(t, admin, admin.id, "SET_ROLES", ["ADMIN", "KETUA"]), "");
  const r = await A.accountAction(t, admin, member.id, "SET_ROLES", ["BENDAHARA"]);
  check("ADMIN tetap dapat menetapkan peran pengurus ke akun anggota (sesuai SK/RAT, tercatat audit)", r.roles.includes("BENDAHARA"));
  const log = await t.auditLog.findFirst({ where: { action: "SET_ROLES", entityId: member.id }, orderBy: { createdAt: "desc" } });
  check("Penetapan peran tercatat di audit trail", !!log);
  const reset = await A.accountAction(t, admin, member.id, "RESET_PASSWORD");
  check("ADMIN tetap dapat reset password", !!reset.tempPassword);
  // Pinjaman milik sendiri
  const self = await t.loan.findUnique({ where: { id: loan.id }, include: { member: { include: { user: { include: { roles: true } } } } } });
  if (self) {
    await t.userRole.createMany({ data: [{ userId: self.member.user.id, role: "VERIFIKATUR" }], skipDuplicates: true });
    const u = await t.user.findUnique({ where: { id: self.member.user.id }, include: { roles: true } });
    await expectError("Pengurus tidak dapat memverifikasi pinjaman miliknya", () => L.transitionLoan(t, { actor: asActor(u), loanId: self.id, action: "VERIFY" } as any), "Konflik kepentingan");
  } else console.log("(lewati) tidak ada pinjaman DIAJUKAN milik anggota berakun");
  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 120000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
