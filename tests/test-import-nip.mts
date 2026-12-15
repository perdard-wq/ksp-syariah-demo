// Uji impor: NIP sebagai kunci, No. anggota opsional — ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const M = await import(`${APP}/lib/services/migration.ts`);
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m); }
}
const u = await prisma.user.findUniqueOrThrow({ where: { username: "sekretaris" }, include: { roles: true } }).catch(() => prisma.user.findUniqueOrThrow({ where: { username: "bendahara" }, include: { roles: true } }));
const actor = { id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r: any) => r.role) };
const parse = (x: any) => M.migrationItemSchema.parse(x);

await prisma.$transaction(async (t: any) => {
  const ex = await t.member.findFirst({ where: { status: "ACTIVE" }, orderBy: { memberNumber: "asc" } });
  const before = await t.member.count();
  // 1. anggota lama: No. anggota di file = nomor urut "7", cocok lewat NIP → nomor lama tetap, sukarela diperbarui
  await M.importOpeningBalances(t, { actor, defaultPasswordHash: "x", items: [parse({ memberNumber: "7", employeeId: ex.employeeId, fullName: ex.fullName, monthlyVoluntarySaving: 275000 })] });
  const ex2 = await t.member.findUnique({ where: { id: ex.id } });
  check("Anggota lama dicocokkan lewat NIP, nomor anggota tidak berubah", ex2.memberNumber === ex.memberNumber && (await t.member.count()) === before);
  check("Sukarela bulanan anggota lama diperbarui", ex2.monthlyVoluntarySaving === 275000);
  // 2. anggota baru tanpa nomor → otomatis ANG-xxxx
  await M.importOpeningBalances(t, { actor, defaultPasswordHash: "x", items: [parse({ employeeId: "UJI-NIP-001", fullName: "Anggota Uji Satu" }), parse({ memberNumber: "1", employeeId: "UJI-NIP-002", fullName: "Anggota Uji Dua" }), parse({ memberNumber: "1", employeeId: "UJI-NIP-003", fullName: "Anggota Uji Tiga" })] });
  const n1 = await t.member.findUnique({ where: { employeeId: "UJI-NIP-001" } });
  const n2 = await t.member.findUnique({ where: { employeeId: "UJI-NIP-002" } });
  const n3 = await t.member.findUnique({ where: { employeeId: "UJI-NIP-003" } });
  check("Anggota baru tanpa nomor → nomor otomatis ANG-", /^ANG-\d{4}$/.test(n1.memberNumber), n1.memberNumber);
  check("Nomor urut berulang di file tidak bentrok", !!n2 && !!n3 && n2.memberNumber !== n3.memberNumber, `${n2.memberNumber} / ${n3.memberNumber}`);
  const acc = await t.user.findUnique({ where: { username: "UJI-NIP-001" } });
  check("Akun baru: username = NIP & wajib ganti password", !!acc && acc.mustChangePassword === true);
  // Impor data asli (tanpa password demo) tidak membuat akun login berpassword bawaan
  await M.importOpeningBalances(t, { actor, items: [parse({ employeeId: "UJI-NIP-010", fullName: "Anggota Uji Sepuluh" })] });
  check("Impor tanpa password demo: anggota dibuat, akun login tidak", !!(await t.member.findUnique({ where: { employeeId: "UJI-NIP-010" } })) && !(await t.user.findUnique({ where: { username: "UJI-NIP-010" } })));
  await expectError("NIP ganda dalam satu file ditolak", () => M.importOpeningBalances(t, { actor, defaultPasswordHash: "x", items: [parse({ employeeId: "UJI-NIP-009", fullName: "A Satu" }), parse({ employeeId: "UJI-NIP-009", fullName: "A Dua" })] }), "NIP duplikat");
  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 120000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
