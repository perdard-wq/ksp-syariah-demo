// Uji kuasa persetujuan + pemisahan tugas + parameter kinerja — ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const R = await import(`${APP}/lib/roles.ts`);
const L = await import(`${APP}/lib/services/loans.ts`);
const D = await import(`${APP}/lib/services/delegations.ts`);
const K = await import(`${APP}/lib/services/kinerja.ts`);
const P = await import(`${APP}/lib/kinerjaParams.ts`);
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); ok ? pass++ : fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m.slice(0, 110)); }
}
const asActor = (u: any, delegated: any[] = []) => ({ id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: [...u.roles.map((r: any) => r.role), ...delegated.map((d) => d.role)], delegated });
const today = new Date(); const d0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
const addD = (n: number) => new Date(d0.getTime() + n * 86400000);

try {
  await prisma.$transaction(async (t: any) => {
    const byRole = async (role: string, notIds: string[] = []) => t.user.findFirst({ where: { isActive: true, id: { notIn: notIds }, roles: { some: { role } }, NOT: { roles: { some: { role: { in: ["ADMIN", "PENGAWAS"] } } } } }, include: { roles: true } });
    const ketuaU = await byRole("KETUA");
    const verU = await byRole("VERIFIKATUR", [ketuaU.id]);
    const benU = await byRole("BENDAHARA", [ketuaU.id, verU.id]);
    const sekU = await byRole("SEKRETARIS", [ketuaU.id, verU.id, benU.id]);
    const pengawasU = await t.user.findFirst({ where: { roles: { some: { role: "PENGAWAS" } } }, include: { roles: true } });
    const adminU = await t.user.findFirst({ where: { roles: { some: { role: "ADMIN" } } }, include: { roles: true } });
    check("Data uji: pengurus tersedia", !!(ketuaU && verU && benU && sekU), [ketuaU, verU, benU, sekU].map((u) => u?.roles.map((r: any) => r.role).join("+")).join(" | "));
    const ketua = asActor(ketuaU), ver = asActor(verU), ben = asActor(benU), sek = asActor(sekU);

    // --- Pembuatan kuasa ---
    const g = await D.createDelegation(t, { actor: ketua, mode: "GRANT", role: "KETUA", counterpartId: verU.id, startDate: d0, endDate: addD(6), reason: "Dinas luar kota" });
    check("Ketua memberi kuasa → langsung AKTIF, bernomor", g.status === "AKTIF" && /^KUASA\/\d{3}\/\d{2}\/\d{4}$/.test(g.number), g.number);
    await expectError("Kuasa melebihi 30 hari ditolak", () => D.createDelegation(t, { actor: ben, mode: "GRANT", role: "BENDAHARA", counterpartId: sekU.id, startDate: d0, endDate: addD(30), reason: "Cuti panjang" }), "paling lama 30");
    await expectError("Tanggal mulai di masa lalu ditolak", () => D.createDelegation(t, { actor: ben, mode: "GRANT", role: "BENDAHARA", counterpartId: sekU.id, startDate: addD(-2), endDate: addD(2), reason: "Cuti sakit" }), "sebelum hari ini");
    await expectError("Kuasa tumpang tindih (jabatan & periode sama) ditolak", () => D.createDelegation(t, { actor: ketua, mode: "GRANT", role: "KETUA", counterpartId: sekU.id, startDate: addD(2), endDate: addD(4), reason: "Dinas luar" }), "Sudah ada kuasa");
    if (pengawasU) await expectError("Pengawas tidak boleh menerima kuasa", () => D.createDelegation(t, { actor: ben, mode: "GRANT", role: "BENDAHARA", counterpartId: pengawasU.id, startDate: d0, endDate: addD(3), reason: "Cuti tahunan" }), "Pengawas dan Admin");
    if (adminU) await expectError("Admin tidak boleh menerima kuasa", () => D.createDelegation(t, { actor: ben, mode: "GRANT", role: "BENDAHARA", counterpartId: adminU.id, startDate: d0, endDate: addD(3), reason: "Cuti tahunan" }), "");
    await expectError("Bukan pemegang jabatan tidak dapat memberi kuasa jabatan itu", () => D.createDelegation(t, { actor: sek, mode: "GRANT", role: "BENDAHARA", counterpartId: verU.id, startDate: d0, endDate: addD(3), reason: "Coba-coba" }), "pemegang jabatan");
    const delegatedVer = asActor(verU, [{ id: g.id, number: g.number, role: "KETUA", fromUserId: ketuaU.id, fromName: ketuaU.fullName, endDate: addD(6).toISOString() }]);
    await expectError("Kuasa tidak dapat dikuasakan lagi", () => D.createDelegation(t, { actor: delegatedVer, mode: "GRANT", role: "KETUA", counterpartId: benU.id, startDate: addD(8), endDate: addD(9), reason: "Diteruskan" }), "tidak dapat dikuasakan lagi");
    check("hasOwnRole: KETUA dari kuasa ≠ jabatan sendiri", R.hasAnyRole(delegatedVer, ["KETUA"]) && !R.hasOwnRole(delegatedVer, ["KETUA"]));
    check("onBehalfNote berisi a.n. Ketua + nomor kuasa", (R.onBehalfNote(delegatedVer, ["KETUA", "WAKIL_KETUA", "SEKRETARIS"]) ?? "").includes(`a.n. Ketua (${ketuaU.fullName}) - Kuasa ${g.number}`));

    // Ajukan kuasa (REQUEST) → MENUNGGU → hanya pemberi yang memutuskan
    const req = await D.createDelegation(t, { actor: sek, mode: "REQUEST", role: "BENDAHARA", counterpartId: benU.id, startDate: d0, endDate: addD(3), reason: "Bendahara cuti melahirkan" });
    check("Permohonan kuasa berstatus MENUNGGU", req.status === "MENUNGGU");
    await expectError("Orang lain tidak dapat menyetujui permohonan kuasa", () => D.actOnDelegation(t, { actor: ketua, id: req.id, action: "APPROVE" }), "yang dapat memutuskan");
    const ap = await D.actOnDelegation(t, { actor: ben, id: req.id, action: "APPROVE" });
    check("Pemegang jabatan menyetujui → AKTIF", ap.status === "AKTIF");
    const notif = await t.notification.findFirst({ where: { userId: sekU.id, title: { contains: "disetujui" } } });
    check("Penerima kuasa mendapat notifikasi", !!notif);

    // --- Pemisahan tugas pada pinjaman ---
    const bu = await t.businessUnit.findFirst();
    const borrower = await t.member.findFirst({ where: { status: "ACTIVE", id: { notIn: [ketuaU.memberId, verU.memberId, benU.memberId, sekU.memberId].filter(Boolean) } } });
    const loan = await t.loan.create({ data: { loanNumber: "UJI-K" + Math.random().toString(36).slice(2, 7), businessUnitId: bu.id, memberId: borrower.id, type: "CASH", principalAmount: 1000000, remainingPrincipal: 1000000, tenorMonths: 10, status: "DIAJUKAN", appliedAt: new Date() } });
    await L.transitionLoan(t, { actor: delegatedVer, loanId: loan.id, action: "VERIFY", incomeConfirmed: true } as any);
    await expectError("Verifikator yang memegang kuasa Ketua tidak boleh menyetujui pinjaman yang sama", () => L.transitionLoan(t, { actor: delegatedVer, loanId: loan.id, action: "APPROVE" } as any), "Pemisahan tugas");
    const delegatedSek = asActor(sekU, [{ id: req.id, number: req.number, role: "BENDAHARA", fromUserId: benU.id, fromName: benU.fullName, endDate: addD(3).toISOString() }]);
    await L.transitionLoan(t, { actor: delegatedSek, loanId: loan.id, action: "APPROVE" } as any);
    const l2 = await t.loan.findUnique({ where: { id: loan.id } });
    check("Persetujuan oleh Sekretaris (jabatan sendiri) tidak bertanda a.n.", l2.status === "DISETUJUI" && l2.approvedOnBehalf === null);
    await expectError("Penyetuju yang juga memegang kuasa Bendahara tidak boleh mencairkan", () => L.transitionLoan(t, { actor: delegatedSek, loanId: loan.id, action: "DISBURSE", cashAccountCode: "1101" } as any), "Pemisahan tugas");

    // Persetujuan via kuasa tercatat a.n.
    const loanB = await t.loan.create({ data: { loanNumber: "UJI-K" + Math.random().toString(36).slice(2, 7), businessUnitId: bu.id, memberId: borrower.id, type: "CASH", principalAmount: 1000000, remainingPrincipal: 1000000, tenorMonths: 10, status: "TERVERIFIKASI", verifiedById: benU.id, appliedAt: new Date() } });
    const kuasaBen = asActor(benU, [{ id: g.id, number: g.number, role: "KETUA", fromUserId: ketuaU.id, fromName: ketuaU.fullName, endDate: addD(6).toISOString() }]);
    await expectError("Kuasa tidak menghapus aturan verifikator ≠ penyetuju", () => L.transitionLoan(t, { actor: kuasaBen, loanId: loanB.id, action: "APPROVE" } as any), "Pemisahan tugas");
    await t.loan.update({ where: { id: loanB.id }, data: { verifiedById: sekU.id } });
    const kuasaVer2 = asActor(verU, [{ id: g.id, number: g.number, role: "KETUA", fromUserId: ketuaU.id, fromName: ketuaU.fullName, endDate: addD(6).toISOString() }]);
    // Verifikatur tanpa peran approve sendiri: hanya lolos karena kuasa Ketua
    const ownApprove = R.hasOwnRole(kuasaVer2, ["KETUA", "WAKIL_KETUA", "SEKRETARIS"]);
    await L.transitionLoan(t, { actor: kuasaVer2, loanId: loanB.id, action: "APPROVE" } as any);
    const lb = await t.loan.findUnique({ where: { id: loanB.id } });
    check("Persetujuan via kuasa tercatat approvedOnBehalf", ownApprove ? lb.approvedOnBehalf === null : (lb.approvedOnBehalf ?? "").includes(g.number), lb.approvedOnBehalf ?? "(jabatan sendiri)");
    const al = await t.auditLog.findFirst({ where: { action: "APPROVE_LOAN", entityId: loanB.id } });
    check("Audit trail persetujuan memuat keterangan kuasa", ownApprove || (al?.detailsJson ?? "").includes("kuasa"));

    // Cabut
    const rv = await D.actOnDelegation(t, { actor: ketua, id: req.id, action: "REVOKE", note: "Bendahara sudah kembali" });
    check("Ketua dapat mencabut kuasa", rv.status === "DICABUT");
    check("displayStatus: AKTIF yang lewat masa → BERAKHIR", D.displayStatus({ status: "AKTIF", startDate: addD(-5), endDate: addD(-1) }) === "BERAKHIR");
    const list = await D.listDelegations(t, asActor(pengawasU ?? ketuaU));
    check("Pengawas/Ketua melihat seluruh daftar kuasa", list.items.length >= 2);

    // --- Parameter kinerja ---
    const def = P.mergeParams(null);
    check("Parameter default: 15 indikator berambang", Object.keys(def.rules).length === 15);
    check("gradeRule min/max/range", P.gradeRule(25, def.rules.modal) === "BAIK" && P.gradeRule(7, def.rules.npl) === "CUKUP" && P.gradeRule(50, def.rules.kas) === "PERHATIAN" && P.gradeRule(18, def.rules.kas) === "BAIK");
    const bad = P.validateRule(P.PARAM_DEFS.find((d: any) => d.key === "npl"), { kind: "max", good: 10, fair: 5 });
    check("Validasi: ambang terbalik ditolak", !!bad, bad ?? "");
    const merged = P.mergeParams({ rules: { modal: { kind: "min", good: 30, fair: 15 }, npl: { kind: "max", good: 9, fair: 1 } }, targets: { "2026": { shu: 50000000, penyaluran: -5, x: 1 } } });
    check("mergeParams: nilai sah dipakai, nilai rusak diabaikan", merged.rules.modal.good === 30 && merged.rules.npl.good === 5 && merged.targets["2026"].shu === 50000000 && merged.targets["2026"].penyaluran === undefined);
    const year = new Date().getFullYear();
    const k1 = await K.buildKinerja(t, { year, params: P.mergeParams(null) });
    const k2 = await K.buildKinerja(t, { year, params: { rules: { ...P.defaultRules(), modal: { kind: "min", good: 99, fair: 98 } }, targets: { [String(year)]: { anggotaBaru: 10, shu: 1000000 } } } });
    const m1 = k1.indicators.find((i: any) => i.key === "modal"), m2 = k2.indicators.find((i: any) => i.key === "modal");
    check("buildKinerja memakai ambang yang diatur", m1.value === null || (m2.status === "PERHATIAN" && m2.target.includes("99")), `${m1.status} → ${m2.status}`);
    check("Indikator membawa rule & skala untuk grafik zona", !!m2.rule && typeof m2.scaleMax === "number");
    const tg = k2.targets.find((x: any) => x.key === "anggotaBaru");
    check("Target tahunan: realisasi & persentase dihitung", tg.target === 10 && tg.pct === Math.round((tg.actual / 10) * 1000) / 10 && k2.hasTargets);

    throw new Error("__ROLLBACK__");
  }, { timeout: 120000 });
} catch (e) {
  if ((e as Error).message !== "__ROLLBACK__") { console.error("ERROR", (e as Error).message); fail++; }
}
console.log(`\nHasil: ${pass} lulus, ${fail} gagal (semua perubahan di-rollback)`);
await prisma.$disconnect();
