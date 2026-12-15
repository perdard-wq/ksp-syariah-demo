// Uji: SHU tertunda dasar berita acara + persetujuan Pengawas, dan Pelaporan ODS — ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const A = await import(`${APP}/lib/services/shuArrears.ts`);
const O = await import(`${APP}/lib/services/ods.ts`);
const L = await import(`${APP}/lib/services/ledger.ts`);

let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m); }
}
const toActor = (u: any) => ({ id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r: any) => r.role) });
const actor = async (t: any, username: string) => toActor(await t.user.findUniqueOrThrow({ where: { username }, include: { roles: true } }));
const bal = (t: any, c: string) => L.accountBalance(t, c);
const tb = async (t: any) => { const a = await t.journalLine.aggregate({ _sum: { debit: true, credit: true } }); return (a._sum.debit ?? 0) - (a._sum.credit ?? 0); };

await prisma.$transaction(async (t: any) => {
  const [ketua, bend, siti] = await Promise.all(["ketua", "bendahara", "siti"].map((u) => actor(t, u)));
  const pgUser = await t.user.findFirst({ where: { roles: { some: { role: "PENGAWAS" } } }, include: { roles: true } });
  if (!pgUser) throw new Error("Tidak ada user PENGAWAS di ksp_test");
  const pengawas = toActor(pgUser);
  const [m1] = await t.member.findMany({ where: { status: "ACTIVE" }, orderBy: { memberNumber: "asc" }, take: 1 });
  const baDate = new Date("2026-11-20T00:00:00");
  const items = [
    { memberRef: m1.memberNumber, fullName: m1.fullName, amount: 100000 },
    { memberRef: "EKS-2002", fullName: "Eks Anggota", amount: 50000 },
  ];

  // ===== A. Berita acara + persetujuan Pengawas =====
  const base = { u: await bal(t, "2104"), s: await bal(t, "3301"), tb: await tb(t) };
  const imp = await A.importShuArrears(t, { actor: bend, year: 2025, ratDecisionNo: "BA-02/PENGURUS/2026", ratDecisionDate: baDate, sourceAccount: "3301", basisType: "BERITA_ACARA", items });
  check("Impor berita acara: menunggu Pengawas, tanpa jurnal", imp.awaitingSupervisor === true && imp.journal === null && (await bal(t, "2104")) === base.u);
  const b0 = await t.shuArrearBatch.findUnique({ where: { year: 2025 } });
  check("Status MENUNGGU_PENGAWAS", b0.approvalStatus === "MENUNGGU_PENGAWAS" && b0.basisType === "BERITA_ACARA");
  const rowIds = (await t.shuArrear.findMany({ where: { batchId: b0.id } })).map((r: any) => r.id);
  await expectError("Belum disetujui → tidak bisa dibayar", () => A.payShuArrears(t, { actor: bend, ids: rowIds, method: "KAS", referenceNo: "TRF-X" }), "belum disetujui");
  await expectError("Bendahara tidak bisa menyetujui", () => A.approveShuArrearBatch(t, { actor: bend, year: 2025 }), "Pengawas");
  await expectError("Ketua tidak bisa menyetujui", () => A.approveShuArrearBatch(t, { actor: ketua, year: 2025 }), "Pengawas");
  const ap = await A.approveShuArrearBatch(t, { actor: pengawas, year: 2025, note: "Sesuai daftar hadir & notulen" });
  check("Pengawas menyetujui → jurnal terbentuk", !!ap.journal, ap.journal ?? "");
  check("Setelah disetujui: 2104 naik 150.000, 3301 turun 150.000", (await bal(t, "2104")) - base.u === 150000 && base.s - (await bal(t, "3301")) === 150000);
  check("Jurnal seimbang", (await tb(t)) === base.tb);
  await expectError("Tidak bisa disetujui dua kali", () => A.approveShuArrearBatch(t, { actor: pengawas, year: 2025 }), "tidak sedang menunggu");
  const p = await A.payShuArrears(t, { actor: bend, ids: rowIds, method: "KAS", referenceNo: "TRF-BA-1" });
  check("Setelah disetujui bisa dibayar", p.count === 2 && p.total === 150000);
  const listed = (await A.listShuArrears(t)).find((x: any) => x.year === 2025);
  check("Daftar memuat dasar & status persetujuan", listed.basisType === "BERITA_ACARA" && listed.approvalStatus === "DISETUJUI" && !!listed.supervisorApprovedAt);

  // Penolakan
  await A.importShuArrears(t, { actor: ketua, year: 2022, ratDecisionNo: "BA-09/2026", ratDecisionDate: baDate, sourceAccount: "3301", basisType: "BERITA_ACARA", items: items.slice(0, 1) });
  await expectError("Penolakan tanpa alasan cukup ditolak", () => A.rejectShuArrearBatch(t, { actor: pengawas, year: 2022, reason: "x" }), "Alasan");
  await A.rejectShuArrearBatch(t, { actor: pengawas, year: 2022, reason: "Daftar tidak sesuai notulen" });
  check("Ditolak Pengawas → pencatatan terhapus", !(await t.shuArrearBatch.findUnique({ where: { year: 2022 } })));
  check("Audit persetujuan & penolakan tercatat", (await t.auditLog.count({ where: { action: { in: ["APPROVE_SHU_ARREAR", "REJECT_SHU_ARREAR"] } } })) >= 2);
  // Pengawas tidak boleh menyetujui buatannya sendiri — Pengawas tidak berwenang mencatat, jadi cukup dicek bahwa pengawas tidak bisa impor
  await expectError("Pengawas tidak bisa mencatat sendiri", () => A.importShuArrears(t, { actor: pengawas, year: 2021, ratDecisionNo: "BA-1", ratDecisionDate: baDate, sourceAccount: "3301", basisType: "BERITA_ACARA", items }), "Ketua/Bendahara");

  // ===== B. ODS =====
  await expectError("Catat penyampaian tanpa keputusan ditolak", () => O.recordOdsSubmission(t, { actor: bend, type: "SEM1", year: 2026, submittedAt: new Date("2026-07-15"), channel: "ODS_MANDIRI", receiptNo: "ODS-1" }), "Belum ada keputusan");
  await expectError("Anggota biasa tidak bisa mencatat keputusan", () => O.recordOdsDecision(t, { actor: siti, decidedByRole: "KETUA", decidedByName: "X Y Z", decisionNo: "001", decisionDate: new Date("2026-11-01") }), "Ketua, Sekretaris");
  const d1 = await O.recordOdsDecision(t, { actor: ketua, decidedByRole: "KEPALA_UNIT_KERJA", decidedByName: "Kepala Kantor", decisionNo: "ND-123/2026", decisionDate: new Date("2026-11-01") });
  const d2 = await O.recordOdsDecision(t, { actor: pengawas, decidedByRole: "PENGAWAS", decidedByName: "Pengawas Koperasi", decisionNo: "BA-PGW-01", decisionDate: new Date("2026-11-02") });
  check("Keputusan baru menggantikan yang lama", (await t.odsDecision.count({ where: { isActive: true } })) === 1 && !(await t.odsDecision.findUnique({ where: { id: d1.id } })).isActive && d2.isActive);
  await expectError("ODS tanpa tanda terima ditolak", () => O.recordOdsSubmission(t, { actor: bend, type: "SEM1", year: 2026, submittedAt: new Date("2026-07-15"), channel: "ODS_MANDIRI" }), "tanda terima");
  await expectError("Manual tanpa alasan pengecualian ditolak", () => O.recordOdsSubmission(t, { actor: bend, type: "SEM1", year: 2026, submittedAt: new Date("2026-07-15"), channel: "MANUAL" }), "pengecualian");
  await expectError("Tanggal sebelum akhir periode ditolak", () => O.recordOdsSubmission(t, { actor: bend, type: "SEM1", year: 2026, submittedAt: new Date("2026-05-01"), channel: "ODS_MANDIRI", receiptNo: "R" }), "akhir periode");
  await O.recordOdsSubmission(t, { actor: bend, type: "SEM1", year: 2026, submittedAt: new Date("2026-07-15T12:00:00"), channel: "ODS_MANDIRI", receiptNo: "ODS-SEM1-2026" });
  await O.recordOdsSubmission(t, { actor: bend, type: "TW3", year: 2026, submittedAt: new Date("2026-11-25T12:00:00"), channel: "ODS_MANDIRI", receiptNo: "ODS-TW3-2026" });
  const st = await O.odsStatus(t, 2026, new Date("2026-12-02T12:00:00"));
  const sOf = (ty: string) => st.schedule.find((x: any) => x.type === ty)?.status;
  console.log("   KUK uji:", st.kuk, "jadwal:", st.schedule.map((x: any) => `${x.type}=${x.status}`).join(", "));
  check("Status SEM1 = disampaikan tepat waktu", sOf("SEM1") === "DISAMPAIKAN");
  if (st.kuk >= 3) {
    check("Status TW3 (batas 20 Okt, disampaikan 25 Nov) = terlambat", sOf("TW3") === "DISAMPAIKAN_TERLAMBAT");
    check("TW1 belum disampaikan & lewat batas = TERLAMBAT", sOf("TW1") === "TERLAMBAT");
  }
  check("Laporan tahunan 2026 = periode berjalan", sOf("TAHUN") === "PERIODE_BERJALAN");
  await expectError("Hapus catatan oleh Bendahara ditolak", () => O.deleteOdsSubmission(t, { actor: bend, type: "SEM1", year: 2026, reason: "salah input nomor" }), "Ketua");
  await O.deleteOdsSubmission(t, { actor: ketua, type: "TW3", year: 2026, reason: "salah input nomor tanda terima" });
  check("Hapus catatan oleh Ketua", !(await t.reportSubmission.findUnique({ where: { type_year: { type: "TW3", year: 2026 } } })));

  const pkg = await O.buildOdsPackage(t, { type: "SEM1", year: 2026 });
  const pk = pkg.statements.posisiKeuangan;
  check("Paket: skema & periode benar", pkg.schema === "ksp-syariah/ods-paket@1" && pkg.periode.dari === "2026-01-01" && pkg.periode.sampai === "2026-06-30" && pkg.periode.batasPenyampaian === "2026-07-20", `${pkg.periode.dari}..${pkg.periode.sampai}`);
  check("Paket: ringkasan = laporan posisi keuangan", pkg.keuangan.totalAset === pk.totalAssets && pkg.keuangan.modalSendiri === pk.totalEquity && pkg.keuangan.modalLuar === pk.totalLiabilities);
  check("Paket: SHU = PHU", pkg.keuangan.shu === pkg.statements.phu.shu);
  check("Paket: keputusan pelaporan tercantum", pkg.keputusanPelaporan?.nomor === "BA-PGW-01");
  check("Paket: kelengkapan memuat cek NIK & kunci periode", pkg.kelengkapan.some((k: any) => k.item.includes("Nomor Induk")) && pkg.kelengkapan.some((k: any) => k.item.includes("dikunci")));
  check("Paket: jumlah anggota masuk akal", pkg.kelembagaan.jumlahAnggota >= pkg.kelembagaan.anggotaAktif && pkg.kelembagaan.anggotaAktif > 0, `${pkg.kelembagaan.jumlahAnggota}/${pkg.kelembagaan.anggotaAktif}`);
  await expectError("Paket jenis BULAN ditolak", () => O.buildOdsPackage(t, { type: "BULAN", year: 2026 }), "TW1");
  await O.deactivateOdsDecision(t, { actor: ketua, reason: "uji penghentian keputusan" });
  check("Keputusan dihentikan", (await t.odsDecision.count({ where: { isActive: true } })) === 0);

  // ===== C. Akad sesuai SOP =====
  const acc = await t.account.findUnique({ where: { code: "1202" } });
  check("Nama akun 1202 = Piutang Pembiayaan Barang", acc.name === "Piutang Pembiayaan Barang");

  console.log(`\nHasil: ${pass} lulus, ${fail} gagal - rollback, DB uji tidak berubah`);
  throw new Error("__ROLLBACK__");
}, { timeout: 120000 }).catch((e: Error) => { if (e.message !== "__ROLLBACK__") throw e; });
await prisma.$disconnect();
