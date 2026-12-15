// Uji fitur SHU Tertunda — transaksi DI-ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const A = await import(`${APP}/lib/services/shuArrears.ts`);
const S = await import(`${APP}/lib/services/shu.ts`);
const L = await import(`${APP}/lib/services/ledger.ts`);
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
const tb = async (t: any) => { const a = await t.journalLine.aggregate({ _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };
const bal = (t: any, c: string) => L.accountBalance(t, c);

await prisma.$transaction(async (t: any) => {
  const [ketua, bend, siti] = await Promise.all(["ketua", "bendahara", "siti"].map((u) => actor(t, u)));
  const [m1, m2] = await t.member.findMany({ where: { status: "ACTIVE" }, orderBy: { memberNumber: "asc" }, take: 2 });
  const ratDate = new Date("2026-11-20T00:00:00");
  const deadline = new Date("2026-11-30T00:00:00");
  // akun asal yang saldonya cukup
  const src = (["3301", "3201", "3202"] as const).find(() => true)!;
  const srcBal = await bal(t, src);
  const items = [
    { memberRef: m1.memberNumber, fullName: m1.fullName, amount: 150000 },
    { memberRef: m2.employeeId, fullName: m2.fullName, amount: 120000 },
    { memberRef: "EKS-1999", fullName: "Eks Anggota Pensiun", amount: 90000 },
    { memberRef: "EKS-2001", fullName: "Eks Anggota Pindah", amount: 40000 },
  ];
  const total = 400000;
  const useSrc = srcBal >= total ? src : "2104";
  console.log(`Akun asal uji: ${useSrc} (saldo ${src}: Rp ${srcBal.toLocaleString("id-ID")})`);
  const base = { tb: await tb(t), u2104: await bal(t, "2104"), src: await bal(t, useSrc) };

  // Validasi
  await expectError("Anggota biasa tidak boleh mencatat", () => A.importShuArrears(t, { actor: siti, year: 2024, ratDecisionNo: "01/RAT", ratDecisionDate: ratDate, sourceAccount: useSrc, items }), "Ketua/Bendahara");
  await expectError("Tahun buku = tahun RAT ditolak", () => A.importShuArrears(t, { actor: bend, year: 2026, ratDecisionNo: "01/RAT", ratDecisionDate: ratDate, sourceAccount: useSrc, items }), "sebelum tahun");
  await expectError("Nomor ganda ditolak", () => A.importShuArrears(t, { actor: bend, year: 2024, ratDecisionNo: "01/RAT", ratDecisionDate: ratDate, sourceAccount: useSrc, items: [items[2], items[2]] }), "lebih dari sekali");
  await expectError("Batas waktu sebelum RAT ditolak", () => A.importShuArrears(t, { actor: bend, year: 2024, ratDecisionNo: "01/RAT", ratDecisionDate: ratDate, sourceAccount: useSrc, claimDeadline: new Date("2026-01-01"), items }), "Batas waktu");
  if (useSrc !== "2104") {
    await expectError("Saldo akun asal kurang ditolak", () => A.importShuArrears(t, { actor: bend, year: 2024, ratDecisionNo: "01/RAT", ratDecisionDate: ratDate, sourceAccount: useSrc, items: [{ memberRef: "X1", fullName: "X", amount: 999_000_000 }] }), "hanya Rp");
  }

  // Impor sah
  const imp = await A.importShuArrears(t, { actor: bend, year: 2024, ratDecisionNo: "01/RAT/2026", ratDecisionDate: ratDate, sourceAccount: useSrc, claimDeadline: deadline, items });
  check("Impor: 4 baris, 2 cocok anggota, 2 eks-anggota", imp.rows === 4 && imp.matched === 2 && imp.exMembers === 2, JSON.stringify(imp));
  check("Impor: Utang SHU 2104 naik sebesar total", (await bal(t, "2104")) - base.u2104 === (useSrc === "2104" ? 0 : total));
  if (useSrc !== "2104") check("Impor: akun asal turun sebesar total", base.src - (await bal(t, useSrc)) === total);
  check("Jurnal seimbang", (await tb(t)) === base.tb);
  check("Baris NIP tertaut ke anggota yang benar", (await t.shuArrear.findFirst({ where: { memberRef: m2.employeeId } }))?.memberId === m2.id);
  await expectError("Impor tahun yang sama dua kali ditolak", () => A.importShuArrears(t, { actor: bend, year: 2024, ratDecisionNo: "02/RAT", ratDecisionDate: ratDate, sourceAccount: useSrc, items }), "sudah dicatat");
  await expectError("Penetapan SHU aplikasi untuk tahun yang sama ditolak", () => S.finalizeShu(t, { actor: ketua, year: 2024, ratDecisionNo: "09/RAT", ratDecisionDate: ratDate }), "SHU tertunda");

  // Pembayaran
  const rows = await t.shuArrear.findMany({ where: { batch: { year: 2024 } } });
  const id = (ref: string) => rows.find((r: any) => r.memberRef === ref)!.id;
  await expectError("Eks-anggota tidak bisa ke Simpanan Sukarela", () => A.payShuArrears(t, { actor: bend, ids: [id("EKS-1999")], method: "SUKARELA" }), "bukan anggota aktif");
  await expectError("Tunai tanpa no. bukti ditolak", () => A.payShuArrears(t, { actor: bend, ids: [id("EKS-1999")], method: "KAS" }), "wajib");
  await expectError("Ketua tidak boleh membayar", () => A.payShuArrears(t, { actor: ketua, ids: [id("EKS-1999")], method: "KAS", referenceNo: "TRF-1" }), "Bendahara");
  const sukBefore = await bal(t, "2101");
  const p1 = await A.payShuArrears(t, { actor: bend, ids: [id(m1.memberNumber)], method: "SUKARELA" });
  check("Bayar ke Sukarela: 2101 naik 150.000", (await bal(t, "2101")) - sukBefore === 150000, p1.journal);
  const cashBefore = await bal(t, "1101");
  await A.payShuArrears(t, { actor: bend, ids: [id("EKS-1999")], method: "KAS", referenceNo: "TRF-EKS-1999" });
  check("Bayar eks-anggota tunai: kas turun 90.000", cashBefore - (await bal(t, "1101")) === 90000);
  await expectError("Bayar dua kali ditolak", () => A.payShuArrears(t, { actor: bend, ids: [id("EKS-1999")], method: "KAS", referenceNo: "TRF-2" }), "sudah dibayar");
  await expectError("Batal setelah ada pembayaran ditolak", () => A.cancelShuArrearBatch(t, { actor: ketua, year: 2024, reason: "uji pembatalan batch" }), "sudah dibayar");

  // Pengalihan yang tidak diambil
  await expectError("Pengalihan sebelum batas waktu ditolak", () => A.transferUnclaimedArrears(t, { actor: ketua, year: 2024, target: "2103", decisionNo: "05/RAT", at: new Date("2026-11-25T00:00:00") }), "belum boleh");
  await expectError("Bendahara tidak boleh mengalihkan", () => A.transferUnclaimedArrears(t, { actor: bend, year: 2024, target: "2103", decisionNo: "05/RAT" }), "Ketua");
  const dsBefore = await bal(t, "2103");
  const tr = await A.transferUnclaimedArrears(t, { actor: ketua, year: 2024, target: "2103", decisionNo: "05/RAT/2026" });
  check("Pengalihan: 2 orang sisa (160.000) ke Dana Sosial", tr.count === 2 && tr.total === 160000 && (await bal(t, "2103")) - dsBefore === 160000, JSON.stringify(tr));

  const list = await A.listShuArrears(t);
  const b = list.find((x: any) => x.year === 2024)!;
  check("Rekap: total = dibayar + dialihkan + belum", b.total === b.paid + b.transferred + b.outstanding && b.paid === 240000 && b.transferred === 160000 && b.outstanding === 0, JSON.stringify({ t: b.total, p: b.paid, x: b.transferred, o: b.outstanding }));
  check("Utang SHU 2104 kembali ke posisi awal setelah semua selesai", (await bal(t, "2104")) === base.u2104);
  check("Jurnal tetap seimbang", (await tb(t)) === base.tb);

  // Laporan keuangan
  const fs = await ST.buildFinancialStatements(t, { type: "TAHUN", year: 2026 });
  const src2 = fs.danaKebajikan.sources.find((s: any) => s.label.startsWith("SHU tahun lalu"));
  check("Lap. Dana Kebajikan: baris SHU tidak diambil = 160.000", src2?.amount === 160000, String(src2?.amount));
  check("CALK memuat peristiwa SHU tertunda 2024", fs.calk.events.some((e: string) => e.includes("SHU tertunda tahun buku 2024")));
  check("Neraca tetap seimbang", fs.posisiKeuangan.totalAssets === fs.posisiKeuangan.totalLiabilities + fs.posisiKeuangan.totalEquity);

  // Pembatalan batch lain (belum ada pembayaran)
  if (useSrc !== "2104") {
    const before = { u: await bal(t, "2104"), s: await bal(t, useSrc) };
    await A.importShuArrears(t, { actor: ketua, year: 2023, ratDecisionNo: "01/RAT/2026", ratDecisionDate: ratDate, sourceAccount: useSrc, items: items.slice(0, 2) });
    await expectError("Pembatalan tanpa alasan cukup ditolak", () => A.cancelShuArrearBatch(t, { actor: ketua, year: 2023, reason: "x" }), "Alasan");
    await expectError("Bendahara tidak boleh membatalkan", () => A.cancelShuArrearBatch(t, { actor: bend, year: 2023, reason: "salah daftar anggota" }), "Ketua");
    const c = await A.cancelShuArrearBatch(t, { actor: ketua, year: 2023, reason: "salah daftar anggota RAT" });
    check("Batal: jurnal dibalik, saldo kembali", !!c.reversed && (await bal(t, "2104")) === before.u && (await bal(t, useSrc)) === before.s);
    check("Batal: data tahun 2023 terhapus", !(await t.shuArrearBatch.findUnique({ where: { year: 2023 } })));
  }
  check("Audit tercatat", (await t.auditLog.count({ where: { action: { in: ["IMPORT_SHU_ARREAR", "PAY_SHU_ARREAR", "TRANSFER_SHU_ARREAR"] } } })) >= 4);

  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 120000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
