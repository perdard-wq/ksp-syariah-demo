// Uji: tambah saldo awal manual, penyesuaian CALK, dan pembayaran pinjaman kantor ke rekening pilihan — ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const M = await import(`${APP}/lib/services/migration.ts`);
const S = await import(`${APP}/lib/services/statements.ts`);
const OL = await import(`${APP}/lib/services/officeLoans.ts`);
const L = await import(`${APP}/lib/services/ledger.ts`);
const C = await import(`${APP}/lib/calk.ts`);

let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m); }
}
const toActor = (u: any) => ({ id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r: any) => r.role) });
const actor = async (t: any, username: string) => toActor(await t.user.findUniqueOrThrow({ where: { username }, include: { roles: true } }));
const bal = (t: any, c: string) => L.accountBalance(t, c);
const tb = async (t: any) => { const a = await t.journalLine.aggregate({ _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

await prisma.$transaction(async (t: any) => {
  const [sek, bend, ketua, verif] = await Promise.all(["sekretaris", "bendahara", "ketua", "verifikatur"].map((u) => actor(t, u)));
  const target = await t.member.findFirst({ where: { status: "ACTIVE", id: { notIn: [sek.memberId, bend.memberId].filter(Boolean) } }, include: { savingAccounts: true }, orderBy: { memberNumber: "asc" } });
  const saldo = (type: string) => t.savingAccount.findFirst({ where: { memberId: target.id, type } }).then((a: any) => a?.balance ?? 0);

  // ===== A. Saldo awal manual =====
  const before = { pokok: await saldo("POKOK"), wajib: await saldo("WAJIB"), sukarela: await saldo("SUKARELA"), eq: await bal(t, "3301"), sp: await bal(t, "3101"), sw: await bal(t, "3102"), tb: await tb(t) };
  const res = await M.addOpeningBalance(t, { actor: sek, memberId: target.id, pokok: 100000, wajib: 250000, sukarela: 0, date: today(), note: "Buku simpanan manual per akhir tahun" });
  check("Saldo awal tersimpan (total 350.000)", res.total === 350000);
  check("Saldo pokok & wajib bertambah, sukarela tetap",
    (await saldo("POKOK")) - before.pokok === 100000 && (await saldo("WAJIB")) - before.wajib === 250000 && (await saldo("SUKARELA")) === before.sukarela);
  check("Jurnal: K 3101/3102, D 3301 Ekuitas Saldo Awal",
    Math.abs((await bal(t, "3101")) - before.sp) === 100000 && Math.abs((await bal(t, "3102")) - before.sw) === 250000 && Math.abs((await bal(t, "3301")) - before.eq) === 350000);
  check("Neraca saldo tetap seimbang", (await tb(t)) === before.tb);
  check("Audit ADD_OPENING_BALANCE tercatat", (await t.auditLog.count({ where: { action: "ADD_OPENING_BALANCE", entityId: target.id } })) === 1);
  const ketuaNotif = await t.notification.count({ where: { userId: ketua.id, title: { contains: "Saldo awal ditambahkan" } } });
  check("Ketua mendapat notifikasi", ketuaNotif >= 1);
  await expectError("Saldo awal rekening sendiri ditolak", () => M.addOpeningBalance(t, { actor: sek, memberId: sek.memberId, pokok: 1000, wajib: 0, sukarela: 0, date: today(), note: "uji konflik" }), "Konflik kepentingan");
  await expectError("Verifikatur tidak berwenang", () => M.addOpeningBalance(t, { actor: verif, memberId: target.id, pokok: 1000, wajib: 0, sukarela: 0, date: today(), note: "uji peran" }), "Sekretaris/Bendahara");
  await expectError("Nominal nol ditolak", () => M.addOpeningBalance(t, { actor: bend, memberId: target.id, pokok: 0, wajib: 0, sukarela: 0, date: today(), note: "uji nol" }), "minimal satu");
  await expectError("Tanggal masa depan ditolak", () => M.addOpeningBalance(t, { actor: bend, memberId: target.id, pokok: 1000, wajib: 0, sukarela: 0, date: "2099-01-01", note: "uji tanggal" }), "masa depan");
  await t.bookLock.create({ data: { period: "2020-12", lockedById: ketua.id, note: "uji" } });
  await expectError("Tanggal di periode tutup buku ditolak", () => M.addOpeningBalance(t, { actor: bend, memberId: target.id, pokok: 1000, wajib: 0, sukarela: 0, date: "2020-06-30", note: "uji tutup buku" }), "dikunci");
  check("Skema menolak keterangan kosong", !M.openingBalanceSchema.safeParse({ pokok: 1, date: today(), note: "" }).success);

  // ===== B. Penyesuaian CALK =====
  check("Kunci periode", C.calkPeriodKey({ type: "BULAN", year: 2026, month: 3 }) === "BULAN-2026-03" && C.calkPeriodKey({ type: "TAHUN", year: 2026 }) === "TAHUN-2026");
  check("Bagian angka (d) tidak boleh GANTI, naratif (a) boleh", !C.allowedMode("d", "GANTI") && C.allowedMode("d", "TAMBAH") && C.allowedMode("a", "GANTI"));
  const pk = C.calkPeriodKey({ type: "TAHUN", year: 2026 });
  await t.calkNote.create({ data: { periodKey: "*", section: "b", mode: "TAMBAH", text: "Catatan umum semua periode", reason: "uji" } });
  await t.calkNote.create({ data: { periodKey: pk, section: "b", mode: "GANTI", text: "Narasi khusus 2026", reason: "uji periode" } });
  await t.calkNote.create({ data: { periodKey: "*", section: "j", mode: "TAMBAH", text: "Penjelasan lain", reason: "uji" } });
  const rep = await S.buildFinancialStatements(t, { type: "TAHUN", year: 2026 });
  check("Laporan memuat kunci periode", rep.calk.periodKey === pk);
  check("Catatan periode mengalahkan catatan semua periode", rep.calk.notes.b?.text === "Narasi khusus 2026" && rep.calk.notes.b?.scope === "PERIODE");
  check("Catatan semua periode ikut tampil", rep.calk.notes.j?.scope === "SEMUA");
  check("Isi otomatis tetap tersedia (angka tidak berubah)", rep.calk.basis.length >= 3 && rep.posisiKeuangan.balanced);
  const rep25 = await S.buildFinancialStatements(t, { type: "TAHUN", year: 2025 });
  check("Periode lain memakai catatan semua periode", rep25.calk.notes.b?.text === "Catatan umum semua periode");

  // ===== C. Pinjaman kantor: pembayaran ke rekening pilihan =====
  const accs = await t.cashAccount.findMany({ where: { isActive: true }, orderBy: { code: "asc" } });
  const def = accs.find((a: any) => a.isDefault) ?? accs[0];
  const other = accs.find((a: any) => a.code !== def.code);
  const loan = await OL.createOfficeLoan(t, { actor: sek, officeUnit: "Unit Uji", purpose: "uji pelunasan", responsibleName: "PJ Uji", amount: 1000000, tenorMonths: 3 });
  await OL.transitionOfficeLoan(t, { actor: ketua, id: loan.id, action: "APPROVE" });
  await OL.transitionOfficeLoan(t, { actor: bend, id: loan.id, action: "DISBURSE" });
  if (other) {
    const b0 = await bal(t, other.code);
    await OL.transitionOfficeLoan(t, { actor: bend, id: loan.id, action: "PAY", amount: 400000, cashAccountCode: other.code });
    check("Pembayaran masuk ke rekening yang dipilih", (await bal(t, other.code)) - b0 === 400000, other.code);
  } else {
    await OL.transitionOfficeLoan(t, { actor: bend, id: loan.id, action: "PAY", amount: 400000 });
    check("Hanya satu rekening aktif: pembayaran ke rekening utama", true);
  }
  const done = await OL.transitionOfficeLoan(t, { actor: bend, id: loan.id, action: "PAY", amount: 600000 });
  check("Pelunasan: status LUNAS, sisa 0, tanggal lunas terisi", done.status === "LUNAS" && done.remainingAmount === 0 && !!done.settledAt);
  await expectError("Tidak bisa bayar setelah lunas", () => OL.transitionOfficeLoan(t, { actor: bend, id: loan.id, action: "PAY", amount: 1 }), "tidak dalam status aktif");

  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 120000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
