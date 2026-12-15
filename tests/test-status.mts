// Uji status anggota (pensiun/mutasi/keluar) — ROLLBACK, DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const S = await import(`${APP}/lib/memberStatus.ts`);
const E = await import(`${APP}/lib/services/exit.ts`);
const M = await import(`${APP}/lib/services/members.ts`);
const ST = await import(`${APP}/lib/services/statements.ts`);
const LG = await import(`${APP}/lib/services/ledger.ts`);
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
async function expectError(n: string, fn: () => Promise<unknown>, contains: string) {
  try { await fn(); check(n, false, "tidak ada error"); } catch (e) { const m = (e as Error).message; check(n, m.includes(contains), m.slice(0, 110)); }
}
const now = new Date(2026, 11, 3);
const plus = (d: number) => new Date(now.getTime() + d * 86400000);

// --- fungsi murni ---
const a = S.memberStatusInfo({ status: "ACTIVE" }, now);
check("Aktif tanpa akhir masa kerja", a.group === "AKTIF" && a.label === "Aktif" && a.detail === null);
const p = S.memberStatusInfo({ status: "ACTIVE", contractEndDate: plus(100), employmentType: "ASN" }, now);
check("ASN dengan akhir masa kerja ≤ 6 bln → Akan pensiun", p.group === "AKAN_KELUAR" && p.label === "Akan pensiun" && /bulan lagi/.test(p.detail ?? ""), p.detail ?? "");
const mt = S.memberStatusInfo({ status: "ACTIVE", contractEndDate: plus(20), plannedExitReason: "PINDAH" }, now);
check("Rencana mutasi ≤ 6 bln → Akan mutasi (hitung mundur hari)", mt.label === "Akan mutasi" && /20 hari lagi/.test(mt.detail ?? ""), mt.detail ?? "");
const os = S.memberStatusInfo({ status: "ACTIVE", contractEndDate: plus(400), employmentType: "OUTSOURCING" }, now);
check("Outsourcing kontrak > 6 bln → Aktif + keterangan kontrak", os.group === "AKTIF" && (os.detail ?? "").startsWith("kontrak s.d."), os.detail ?? "");
const od = S.memberStatusInfo({ status: "ACTIVE", contractEndDate: plus(-3) }, now);
check("Lewat akhir masa kerja masih aktif → peringatan", od.label === "Lewat akhir masa kerja" && od.tone === "serious");
check("Cuti", S.memberStatusInfo({ status: "LEAVE" }, now).label === "Cuti");
const ex = S.memberStatusInfo({ status: "INACTIVE", exitReason: "PENSIUN", exitDate: plus(-10) }, now);
check("Keluar karena pensiun → grup PENSIUN", ex.group === "PENSIUN" && ex.label === "Pensiun" && !ex.isMember);
check("Keluar mutasi → grup MUTASI berlabel Mutasi", S.memberStatusInfo({ status: "INACTIVE", exitReason: "PINDAH", exitNote: "ke unit X" }, now).label === "Mutasi");
check("Meninggal → grup KELUAR, ikon khusus", S.memberStatusInfo({ status: "INACTIVE", exitReason: "MENINGGAL" }, now).icon === "deceased");
check("Data lama tanpa alasan → 'Keluar'", S.memberStatusInfo({ status: "INACTIVE" }, now).label === "Keluar");
const sum = S.summarizeMemberStatuses([{ status: "ACTIVE" }, { status: "ACTIVE", contractEndDate: plus(30) }, { status: "LEAVE" }, { status: "INACTIVE", exitReason: "PENSIUN" }, { status: "INACTIVE", exitReason: "PINDAH" }, { status: "INACTIVE", exitReason: "PENSIUN" }], now);
check("Rekap: teks CALK memuat rincian keluar", sum.text.includes("aktif 2 (1 akan") && sum.text.includes("cuti 1") && sum.text.includes("telah keluar 3 (pensiun 2, mutasi 1)"), sum.text);

// --- service (rollback) ---
try {
  await prisma.$transaction(async (t: any) => {
    const benU = await t.user.findFirst({ where: { roles: { some: { role: "BENDAHARA" } } }, include: { roles: true } });
    const sekU = await t.user.findFirst({ where: { roles: { some: { role: "SEKRETARIS" } } }, include: { roles: true } });
    const act = (u: any) => ({ id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r: any) => r.role) });
    const ben = act(benU), sek = act(sekU);
    const m1 = await M.createMember(t, { actor: sek, memberNumber: "UJI-S1", employeeId: "UJI-S1-NIP", fullName: "Uji Status Satu", department: "Uji" });
    await M.updateMember(t, { actor: sek, memberId: m1.id, contractEndDate: plus(60), plannedExitReason: "PINDAH" } as any);
    let r1 = await t.member.findUnique({ where: { id: m1.id } });
    check("Rencana keluar tersimpan bersama akhir masa kerja", r1.plannedExitReason === "PINDAH" && !!r1.contractEndDate);
    await M.updateMember(t, { actor: sek, memberId: m1.id, contractEndDate: null } as any);
    r1 = await t.member.findUnique({ where: { id: m1.id } });
    check("Akhir masa kerja dikosongkan → rencana ikut terhapus", r1.plannedExitReason === null);

    await expectError("Meninggal tanpa keterangan ahli waris ditolak", () => E.processExit(t, { actor: ben, memberId: m1.id, reason: "MENINGGAL" }), "ahli waris");
    await expectError("Diberhentikan tanpa dasar keputusan ditolak", () => E.processExit(t, { actor: ben, memberId: m1.id, reason: "DIBERHENTIKAN", note: "" }), "keputusan");
    await E.processExit(t, { actor: ben, memberId: m1.id, reason: "PINDAH", note: "Mutasi ke unit kerja contoh" });
    r1 = await t.member.findUnique({ where: { id: m1.id } });
    check("Proses keluar mutasi: status, alasan, keterangan tersimpan", r1.status === "INACTIVE" && r1.exitReason === "PINDAH" && r1.exitNote === "Mutasi ke unit kerja contoh");
    check("Label tampilan: Mutasi + keterangan", S.memberStatusInfo(r1).label === "Mutasi" && (S.memberStatusInfo(r1).detail ?? "").includes("unit kerja contoh"));

    const m2 = await M.createMember(t, { actor: sek, memberNumber: "UJI-S2", employeeId: "UJI-S2-NIP", fullName: "Uji Status Dua", department: "Uji" });
    await LG.recordSavingTransaction(t, { actor: ben, memberId: m2.id, type: "POKOK", direction: "DEPOSIT", amount: 50000, description: "uji" });
    await E.processExit(t, { actor: ben, memberId: m2.id, reason: "MENINGGAL", note: "Ahli waris: istri (contoh)" });
    const je = await t.journalEntry.findFirst({ where: { referenceType: "MEMBER_EXIT", referenceId: m2.id } });
    check("Jurnal anggota meninggal menyebut ahli waris", !!je && je.description.includes("ahli waris"), je?.description ?? "(tanpa saldo, jurnal tidak dibuat)");

    const fin = await ST.buildFinancialStatements(t, { type: "TAHUN", year: new Date().getFullYear() } as any).catch((e: Error) => ({ err: e.message }));
    const txt = (fin as any)?.calk?.general?.membersText ?? (fin as any)?.err;
    check("CALK memuat rincian status anggota", typeof txt === "string" && txt.includes("telah keluar") && txt.includes("mutasi"), String(txt).slice(0, 140));
    throw new Error("__ROLLBACK__");
  }, { timeout: 120000 });
} catch (e) {
  if ((e as Error).message !== "__ROLLBACK__") { console.error("ERROR", (e as Error).message); fail++; }
}
console.log(`\nHasil: ${pass} lulus, ${fail} gagal (rollback, DB uji tidak berubah)`);
await prisma.$disconnect();
