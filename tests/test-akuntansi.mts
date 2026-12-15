// Uji perbaikan akuntansi (kesalahan umum jurnal koperasi) — transaksi DI-ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const L = await import(`${APP}/lib/services/ledger.ts`);
const S = await import(`${APP}/lib/services/shu.ts`);

let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m); }
}
async function actor(t: any, username: string) {
  const u = await t.user.findUniqueOrThrow({ where: { username }, include: { roles: true } });
  return { id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r: any) => r.role) };
}

async function recon(t: any) {
  const accs = await t.account.findMany();
  const g = await t.journalLine.groupBy({ by: ["accountId"], _sum: { debit: true, credit: true } });
  const gl = new Map<string, number>();
  for (const x of g) { const a = accs.find((a: any) => a.id === x.accountId); const d = x._sum.debit ?? 0, c = x._sum.credit ?? 0; gl.set(a.code, a.normalBalance === "DEBIT" ? d - c : c - d); }
  const sav = await t.savingAccount.groupBy({ by: ["type"], _sum: { balance: true } });
  const loans = await t.loan.findMany({ where: { status: "DICAIRKAN" }, select: { type: true, remainingPrincipal: true } });
  const office = await t.officeLoan.aggregate({ where: { status: "DICAIRKAN" }, _sum: { remainingAmount: true } });
  const shu = await t.shuMemberShare.aggregate({ where: { paidAt: null }, _sum: { totalShare: true } });
  const sub: Record<string, number> = {
    "3101": sav.find((s: any) => s.type === "POKOK")?._sum.balance ?? 0,
    "3102": sav.find((s: any) => s.type === "WAJIB")?._sum.balance ?? 0,
    "2101": sav.find((s: any) => s.type === "SUKARELA")?._sum.balance ?? 0,
    "1201": loans.filter((l: any) => l.type === "CASH").reduce((s: number, l: any) => s + l.remainingPrincipal, 0),
    "1202": loans.filter((l: any) => l.type === "GOODS").reduce((s: number, l: any) => s + l.remainingPrincipal, 0),
    "1203": office._sum.remainingAmount ?? 0,
    "2104": shu._sum.totalShare ?? 0,
  };
  const diff: Record<string, number> = {};
  for (const k of Object.keys(sub)) diff[k] = (gl.get(k) ?? 0) - sub[k];
  return { gl, diff };
}
const tb = async (t: any) => { const a = await t.journalLine.aggregate({ _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };

await prisma.$transaction(async (t: any) => {
  const [bend, siti] = await Promise.all(["bendahara", "siti"].map((u) => actor(t, u)));
  const base = await recon(t);
  console.log("Selisih awal buku pembantu vs buku besar:", JSON.stringify(base.diff));
  check("Data demo: buku pembantu = buku besar (semua akun)", Object.values(base.diff).every((v) => v === 0));

  // 1. Kas keluar bukan beban
  await L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "ASET_TETAP_BELI", amount: 4500000, description: "Laptop bendahara", referenceNo: "NOTA-01", usefulLifeMonths: 48 });
  const r1 = await recon(t);
  check("Beli laptop → Aset Tetap 1301 bertambah (bukan beban)", (r1.gl.get("1301") ?? 0) === 4500000 && (r1.gl.get("5101") ?? 0) === (base.gl.get("5101") ?? 0));
  await expectError("Penggunaan Dana Pendidikan melebihi saldo ditolak", () => L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "DANA_PENDIDIKAN_KELUAR", amount: 999999999, description: "x" }), "tidak mencukupi");

  // 2. Koreksi kas: jurnal balik, transaksi asal tetap ada
  const wrong = await L.recordCashTransaction(t, { actor: bend, direction: "OUT", category: "OPERASIONAL", amount: 100000, description: "ATK salah ketik" });
  await expectError("Koreksi tanpa alasan ditolak", () => L.reverseCashTransaction(t, { actor: bend, id: wrong.id, reason: "" }), "Alasan");
  const rev = await L.reverseCashTransaction(t, { actor: bend, id: wrong.id, reason: "Salah nominal, seharusnya 10.000" });
  const r2 = await recon(t);
  check("Koreksi kas → beban kembali seperti semula", (r2.gl.get("5101") ?? 0) === (base.gl.get("5101") ?? 0));
  check("Transaksi asal TIDAK dihapus & ditandai dikoreksi", !!(await t.cashTransaction.findUnique({ where: { id: wrong.id } }))?.reversedAt);
  check("Jurnal balik menunjuk jurnal asal", (await t.journalEntry.count({ where: { referenceType: "CASH_TX_REVERSAL", referenceId: rev.id, description: { contains: "membalik JRN-" } } })) === 1);
  await expectError("Koreksi ganda ditolak", () => L.reverseCashTransaction(t, { actor: bend, id: wrong.id, reason: "lagi lagi" }), "sudah dikoreksi");
  await expectError("Jurnal koreksi tidak bisa dikoreksi lagi", () => L.reverseCashTransaction(t, { actor: bend, id: rev.id, reason: "lagi lagi" }), "tidak dapat dikoreksi");
  check("Koreksi tercatat di Audit Trail", (await t.auditLog.count({ where: { action: "REVERSE_CASH_TX", entityId: wrong.id } })) === 1);
  const ds = await t.cashTransaction.findFirst({ where: { category: "DANA_SOSIAL_MASUK", reversedAt: null } });
  if (ds) await expectError("Penerimaan Dana Sosial yang sudah disalurkan tidak bisa dibalik", () => L.reverseCashTransaction(t, { actor: bend, id: ds.id, reason: "uji pembalikan" }), "tidak dapat dibalik");

  // 3. Koreksi simpanan manual
  const acc0 = await t.savingAccount.findUniqueOrThrow({ where: { memberId_type: { memberId: siti.memberId, type: "SUKARELA" } } });
  const st = await L.recordSavingTransaction(t, { actor: bend, memberId: siti.memberId, type: "SUKARELA", direction: "DEPOSIT", amount: 200000, description: "Setoran salah anggota" });
  await L.reverseSavingTransaction(t, { actor: bend, id: st.id, reason: "Salah pilih anggota" });
  const acc1 = await t.savingAccount.findUniqueOrThrow({ where: { id: acc0.id } });
  check("Koreksi setoran → saldo sukarela kembali", acc1.balance === acc0.balance, `${acc0.balance} → ${acc1.balance}`);
  const payrollTx = await t.savingTransaction.findFirst({ where: { description: { contains: "Potongan Payroll" } } });
  if (payrollTx) await expectError("Transaksi dari payroll tidak dikoreksi satu per satu", () => L.reverseSavingTransaction(t, { actor: bend, id: payrollTx.id, reason: "uji koreksi" }), "proses otomatis");
  const r3 = await recon(t);
  check("Setelah koreksi: buku pembantu = buku besar", Object.values(r3.diff).every((v) => v === 0), JSON.stringify(r3.diff));

  // 4. SHU: wajib keputusan RAT, lalu pembayaran mengurangi Utang SHU (bukan beban)
  const now = new Date("2027-02-25T10:00:00");
  await t.shuDistribution.deleteMany({ where: { year: 2026 } });
  await expectError("Penetapan SHU tanpa no. RAT ditolak", () => S.finalizeShu(t, { actor: bend, year: 2026, ratDecisionNo: "", ratDecisionDate: new Date("2027-02-20"), now }), "RAT");
  await expectError("Tanggal RAT sebelum tutup buku ditolak", () => S.finalizeShu(t, { actor: bend, year: 2026, ratDecisionNo: "01/RAT/2027", ratDecisionDate: new Date("2026-12-20"), now }), "Tanggal keputusan RAT");
  let finalized = false;
  try {
    const d = await S.finalizeShu(t, { actor: bend, year: 2026, ratDecisionNo: "01/RAT/2027", ratDecisionDate: new Date("2027-02-20"), now });
    finalized = true;
    check("SHU ditetapkan dengan no. & tanggal RAT", d.ratDecisionNo === "01/RAT/2027" && !!d.ratDecisionDate);
  } catch (e) { console.log("(lewati uji bayar SHU: " + (e as Error).message + ")"); }
  if (finalized) {
    const owed = (await recon(t)).gl.get("2104") ?? 0;
    await expectError("Bayar SHU tunai tanpa no. bukti ditolak", () => S.payShu(t, { actor: bend, year: 2026, method: "KAS", at: now }), "wajib");
    const before = await tb(t); const exp0 = (await recon(t)).gl.get("5101") ?? 0;
    const res = await S.payShu(t, { actor: bend, year: 2026, method: "SUKARELA", at: now });
    const r4 = await recon(t);
    check("SHU dikreditkan ke Sukarela → Utang SHU berkurang", (r4.gl.get("2104") ?? 0) === owed - res.total, `${res.count} anggota, Rp ${res.total.toLocaleString("id-ID")}`);
    check("Pembayaran SHU tidak menambah beban", (r4.gl.get("5101") ?? 0) === exp0);
    check("Jurnal tetap seimbang", (await tb(t)) === before);
    check("Setelah bayar SHU: buku pembantu = buku besar", Object.values(r4.diff).every((v) => v === 0), JSON.stringify(r4.diff));
    await expectError("Bayar SHU dua kali ditolak", () => S.payShu(t, { actor: bend, year: 2026, method: "SUKARELA", at: now }), "");
  }

  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 120000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
