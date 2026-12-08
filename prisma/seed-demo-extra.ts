/**
 * Data dummy TAMBAHAN untuk demo (dijalankan sesudah seed-demo-sep-nov.ts):
 *  - 6 anggota baru Sep–Nov 2026 + setoran simpanan pokok/wajib
 *  - pinjaman dengan berbagai status: menunggak (kolektibilitas), cair via kuasa, terverifikasi, baru diajukan
 *  - riwayat kuasa persetujuan: berakhir, dicabut, aktif, dan permohonan menunggu
 *  - keputusan & penyampaian laporan ODS Mandiri, tutup buku Sep–Okt
 *  - target tahunan & parameter kinerja 2026
 * Semua lewat service yang sama dengan API (validasi, jurnal, audit identik). Seluruh nama/angka FIKTIF.
 *
 *   npx tsx prisma/seed-demo-extra.ts
 */
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import type { AppRole, DelegatedRole, SessionUser } from "../src/lib/roles";
import { LONG_TX } from "../src/lib/services/errors";
import { recordSavingTransaction } from "../src/lib/services/ledger";
import { applyLoan, transitionLoan } from "../src/lib/services/loans";
import { createMember, updateMember } from "../src/lib/services/members";
import { processExit } from "../src/lib/services/exit";
import { actOnDelegation, createDelegation } from "../src/lib/services/delegations";
import { recordOdsDecision, recordOdsSubmission } from "../src/lib/services/ods";
import { lockPeriod, runMonthEnd } from "../src/lib/services/closing";
import { KINERJA_PARAM_KEY, mergeParams } from "../src/lib/kinerjaParams";

const d = (iso: string) => new Date(iso);
const tx = <T>(fn: (t: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction(fn, LONG_TX);

async function actor(username: string, delegated: DelegatedRole[] = []): Promise<SessionUser> {
  const u = await prisma.user.findUnique({ where: { username }, include: { roles: true } });
  if (!u) throw new Error(`User ${username} tidak ada`);
  return { id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: [...u.roles.map((r) => r.role as AppRole), ...delegated.map((x) => x.role)], delegated };
}
const asDelegate = async (username: string, dl: { id: string; number: string; role: string; fromUserId: string; endDate: Date }) => {
  const from = await prisma.user.findUniqueOrThrow({ where: { id: dl.fromUserId } });
  return actor(username, [{ id: dl.id, number: dl.number, role: dl.role as AppRole, fromUserId: dl.fromUserId, fromName: from.fullName, endDate: dl.endDate.toISOString() }]);
};
async function safe(label: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    console.log(`  ✓ ${label}`);
  } catch (e) {
    console.log(`  ✗ ${label}: ${(e as Error).message}`);
  }
}
const memberIdOf = async (no: string) => (await prisma.member.findUniqueOrThrow({ where: { memberNumber: no } })).id;

async function main() {
  const [ketua, wakil, bendahara, sekretaris, verifikatur, pengawas] = await Promise.all(
    ["ketua", "wakilketua", "bendahara", "sekretaris", "verifikatur", "pengawas"].map((u) => actor(u))
  );
  const pw = await bcrypt.hash("ksp12345", 10);

  console.log("\n[A] Anggota baru Sep–Nov 2026");
  const baru = [
    { no: "ANG-009", nip: "19930115", name: "Andi Pratama", dept: "Pelayanan", join: "2026-09-07" },
    { no: "ANG-010", nip: "19940320", name: "Lina Marlina", dept: "Keuangan", join: "2026-09-21" },
    { no: "ANG-011", nip: "19880611", name: "Yusuf Hidayat", dept: "Operasional", join: "2026-10-05" },
    { no: "ANG-012", nip: "19960902", name: "Maya Sari", dept: "SDM", join: "2026-10-19" },
    { no: "ANG-013", nip: "19910428", name: "Rudi Hartono", dept: "Umum", join: "2026-11-02" },
    { no: "ANG-014", nip: "19970712", name: "Nurul Aini", dept: "Teknologi Informasi", join: "2026-11-16" },
  ];
  for (const m of baru) {
    await safe(`${m.no} ${m.name}`, () =>
      tx(async (t) => {
        const mem = await createMember(t, { actor: sekretaris, memberNumber: m.no, employeeId: m.nip, fullName: m.name, department: m.dept, phone: `0812000${m.no.slice(-3)}`, passwordHash: pw, joinDate: d(`${m.join}T09:00:00`), employmentType: "ASN", positionCode: "AT", monthlyVoluntarySaving: 0 });
        await recordSavingTransaction(t, { actor: bendahara, memberId: mem.id, type: "POKOK", direction: "DEPOSIT", amount: 50000, description: "Setoran Simpanan Pokok anggota baru", at: d(`${m.join}T10:00:00`) });
        await recordSavingTransaction(t, { actor: bendahara, memberId: mem.id, type: "WAJIB", direction: "DEPOSIT", amount: 125000, description: "Setoran Simpanan Wajib bulan pertama", at: d(`${m.join}T10:05:00`) });
      })
    );
  }

  console.log("\n[B] Pinjaman menunggak: Sutrisno, cair 28-09-2026, angsuran Okt–Nov belum terpotong (cuti di luar tanggungan)");
  await safe("pinjaman menunggak", async () => {
    const loan = await tx((t) => applyLoan(t, { actor: sekretaris, memberId: pengawas.memberId!, type: "CASH", amount: 8000000, tenorMonths: 10, notes: "Biaya pendidikan anak", at: d("2026-09-14T09:00:00") }));
    await tx((t) => transitionLoan(t, { actor: verifikatur, loanId: loan.id, action: "VERIFY", incomeConfirmed: true, verificationNote: "Formulir disahkan Subkoordinator Keuangan kantor", at: d("2026-09-15T10:00:00") }));
    await tx((t) => transitionLoan(t, { actor: ketua, loanId: loan.id, action: "APPROVE", at: d("2026-09-16T13:00:00") }));
    await tx((t) => transitionLoan(t, { actor: bendahara, loanId: loan.id, action: "DISBURSE", transferRef: "TRF-DEMO-0928", at: d("2026-09-28T10:00:00") }));
  });

  console.log("\n[C] Kuasa Verifikatur → Wakil Ketua (10–14 Nov, kini BERAKHIR) dipakai memverifikasi pinjaman Dewi");
  await safe("kuasa verifikatur + pinjaman Dewi", async () => {
    const k = await tx((t) => createDelegation(t, { actor: verifikatur, mode: "GRANT", role: "VERIFIKATUR", counterpartId: wakil.id, startDate: d("2026-11-10T00:00:00"), endDate: d("2026-11-14T00:00:00"), reason: "Cuti tahunan 10–14 November", now: d("2026-11-09T15:00:00") }));
    const rinaKuasa = await asDelegate("wakilketua", k);
    const loan = await tx((t) => applyLoan(t, { actor: sekretaris, type: "CASH", amount: 5000000, tenorMonths: 10, notes: "Renovasi rumah", at: d("2026-11-11T09:00:00") }));
    await tx((t) => transitionLoan(t, { actor: rinaKuasa, loanId: loan.id, action: "VERIFY", incomeConfirmed: true, verificationNote: "Formulir disahkan Subkoordinator Keuangan kantor", at: d("2026-11-12T10:00:00") }));
    await tx((t) => transitionLoan(t, { actor: ketua, loanId: loan.id, action: "APPROVE", at: d("2026-11-13T11:00:00") }));
    await tx((t) => transitionLoan(t, { actor: bendahara, loanId: loan.id, action: "DISBURSE", transferRef: "TRF-DEMO-1116", at: d("2026-11-16T10:00:00") }));
  });

  console.log("\n[D] Kuasa Bendahara → Sekretaris (20–24 Okt) dicabut karena batal cuti");
  await safe("kuasa dicabut", async () => {
    const k = await tx((t) => createDelegation(t, { actor: bendahara, mode: "GRANT", role: "BENDAHARA", counterpartId: sekretaris.id, startDate: d("2026-10-20T00:00:00"), endDate: d("2026-10-24T00:00:00"), reason: "Rencana cuti 20–24 Oktober", now: d("2026-10-19T16:00:00") }));
    await tx((t) => actOnDelegation(t, { actor: bendahara, id: k.id, action: "REVOKE", note: "Batal cuti, kembali bertugas", now: d("2026-10-20T08:00:00") }));
  });

  console.log("\n[E] Pengajuan berjalan: Ahmad (TERVERIFIKASI, menunggu persetujuan) & Budi (DIAJUKAN)");
  await safe("pinjaman Ahmad terverifikasi", async () => {
    const loan = await tx((t) => applyLoan(t, { actor: bendahara, type: "CASH", amount: 6000000, tenorMonths: 12, notes: "Biaya pengobatan orang tua", at: d("2026-11-27T09:00:00") }));
    await tx((t) => transitionLoan(t, { actor: verifikatur, loanId: loan.id, action: "VERIFY", incomeConfirmed: true, verificationNote: "Formulir disahkan Subkoordinator Keuangan kantor", at: d("2026-11-30T10:00:00") }));
  });
  await safe("pinjaman Budi diajukan", () => tx((t) => applyLoan(t, { actor: ketua, type: "CASH", amount: 7000000, tenorMonths: 10, notes: "Biaya pernikahan anak", at: d("2026-12-01T09:00:00") })));

  console.log("\n[F] Kuasa aktif Ketua → Sekretaris (1–7 Des) & permohonan kuasa Bendahara oleh Wakil Ketua (menunggu)");
  await safe("kuasa aktif Ketua", () => tx((t) => createDelegation(t, { actor: ketua, mode: "GRANT", role: "KETUA", counterpartId: sekretaris.id, startDate: d("2026-12-01T00:00:00"), endDate: d("2026-12-07T00:00:00"), reason: "Dinas luar kota (rapat koordinasi koperasi)", now: d("2026-11-30T16:00:00") })));
  await safe("permohonan kuasa Bendahara", () => tx((t) => createDelegation(t, { actor: wakil, mode: "REQUEST", role: "BENDAHARA", counterpartId: bendahara.id, startDate: d("2026-12-08T00:00:00"), endDate: d("2026-12-12T00:00:00"), reason: "Bendahara cuti 8–12 Desember; pencairan tetap berjalan", now: d("2026-12-02T09:00:00") })));

  console.log("\n[G] Keputusan & penyampaian laporan ODS Mandiri 2026");
  await safe("keputusan ODS", () => tx((t) => recordOdsDecision(t, { actor: ketua, decidedByRole: "KETUA", decidedByName: "Budi Santoso", decisionNo: "KEP-DEMO/01/2026", decisionDate: d("2026-01-10T09:00:00"), note: "Data dummy" })));
  for (const [type, at, no] of [["TW1", "2026-04-14T10:00:00", "ODS-DEMO-TW1"], ["SEM1", "2026-07-21T10:00:00", "ODS-DEMO-SEM1"], ["TW3", "2026-10-16T10:00:00", "ODS-DEMO-TW3"]] as const) {
    await safe(`penyampaian ${type}`, () => tx((t) => recordOdsSubmission(t, { actor: sekretaris, type, year: 2026, submittedAt: d(at), receiptNo: no, channel: "ODS_MANDIRI" })));
  }

  console.log("\n[J] Status anggota: pensiun, mutasi, mengundurkan diri, dan rencana keluar");
  await safe("ANG-015 Slamet Riyadi (anggota lama) pensiun 28-11-2026", async () => {
    const m = await tx((t) => createMember(t, { actor: sekretaris, memberNumber: "ANG-015", employeeId: "19681120", fullName: "Slamet Riyadi", department: "Umum", phone: "0812000015", joinDate: d("2012-03-01T09:00:00"), employmentType: "ASN", positionCode: "AT", contractEndDate: d("2026-11-30T23:59:59"), monthlyVoluntarySaving: 0 }));
    await tx(async (t) => {
      await recordSavingTransaction(t, { actor: bendahara, memberId: m.id, type: "POKOK", direction: "DEPOSIT", amount: 50000, description: "Saldo pindahan simpanan pokok", at: d("2026-09-01T09:00:00") });
      await recordSavingTransaction(t, { actor: bendahara, memberId: m.id, type: "WAJIB", direction: "DEPOSIT", amount: 2400000, description: "Saldo pindahan simpanan wajib", at: d("2026-09-01T09:05:00") });
    });
    await tx((t) => processExit(t, { actor: bendahara, memberId: m.id, reason: "PENSIUN", note: "Purnabakti (batas usia pensiun)", at: d("2026-11-28T10:00:00") }));
  });
  await safe("ANG-013 Rudi Hartono mutasi 30-11-2026", async () => {
    const id = await memberIdOf("ANG-013");
    await tx((t) => processExit(t, { actor: bendahara, memberId: id, reason: "PINDAH", note: "Mutasi ke kantor wilayah lain (contoh)", at: d("2026-11-30T10:00:00") }));
  });
  await safe("ANG-012 Maya Sari mengundurkan diri 27-11-2026", async () => {
    const id = await memberIdOf("ANG-012");
    await tx((t) => processExit(t, { actor: bendahara, memberId: id, reason: "MENGUNDURKAN_DIRI", note: "Atas permintaan sendiri", at: d("2026-11-27T10:00:00") }));
  });
  await safe("Sutrisno akan pensiun 31-03-2027 (pinjaman berjalan melewati tanggal itu)", async () =>
    tx((t) => updateMember(t, { actor: sekretaris, memberId: pengawas.memberId!, contractEndDate: d("2027-03-31T23:59:59"), plannedExitReason: "PENSIUN" }))
  );
  await safe("Lina Marlina akan mutasi 31-01-2027", async () =>
    tx(async (t) => updateMember(t, { actor: sekretaris, memberId: await memberIdOf("ANG-010"), contractEndDate: d("2027-01-31T23:59:59"), plannedExitReason: "PINDAH" }))
  );

  console.log("\n[H] Tutup buku September & Oktober 2026");
  for (const period of ["2026-09", "2026-10"]) {
    await safe(`akhir bulan ${period}`, () => tx((t) => runMonthEnd(t, { actor: bendahara, period })));
    await safe(`kunci ${period}`, () => tx((t) => lockPeriod(t, { actor: bendahara, period, note: "Tutup buku bulanan (demo)" })));
  }

  console.log("\n[I] Target & parameter kinerja 2026");
  const params = mergeParams({ targets: { "2026": { shu: 180000, penyaluran: 35000000, pendapatan: 1300000, anggotaBaru: 7, totalAset: 60000000, danaAnggota: 25000000 } } });
  await prisma.cooperativeSetting.upsert({
    where: { key: KINERJA_PARAM_KEY },
    update: { value: JSON.stringify(params) },
    create: { key: KINERJA_PARAM_KEY, value: JSON.stringify(params), label: "Parameter & target kinerja", description: "Diatur lewat menu Kinerja Koperasi", category: "INTERNAL", valueType: "TEXT" },
  });
  console.log("  ✓ target 2026 tersimpan");
  console.log("\nData dummy tambahan selesai.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
