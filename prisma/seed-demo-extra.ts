/**
 * Data dummy TAMBAHAN untuk demo (dijalankan sesudah seed-demo-sep-nov.ts):
 *  - 6 anggota baru Sep–Nov 2026 + setoran simpanan pokok/wajib
 *  - pinjaman dengan berbagai status: menunggak (kolektibilitas), cair via kuasa, terverifikasi, baru diajukan
 *  - riwayat kuasa persetujuan: berakhir, dicabut, aktif, dan permohonan menunggu
 *  - keputusan & penyampaian laporan ODS Mandiri
 *  - transaksi Desember 2026 (s.d. 14-12): pelunasan dipercepat, pinjaman kantor lunas, formulir sukarela,
 *    saldo awal manual, mutasi antar rekening, pendapatan/beban lain, draf payroll Desember
 *  - tutup buku Juli–November 2026
 *  - target tahunan & parameter kinerja 2026
 *  - rekening bank dummy bank BUMN (nomor rekening kosong)
 * Semua lewat service yang sama dengan API (validasi, jurnal, audit identik). Seluruh nama/angka FIKTIF.
 *
 *   npx tsx prisma/seed-demo-extra.ts
 */
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import type { AppRole, DelegatedRole, SessionUser } from "../src/lib/roles";
import { LONG_TX } from "../src/lib/services/errors";
import { recordCashTransaction, recordSavingTransaction } from "../src/lib/services/ledger";
import { addOpeningBalance } from "../src/lib/services/migration";
import { createVoluntaryRequest, reviewVoluntaryRequest } from "../src/lib/services/voluntary";
import { transitionOfficeLoan } from "../src/lib/services/officeLoans";
import { generatePayroll } from "../src/lib/services/payroll";
import sharp from "sharp";
import { applyLoan, transitionLoan } from "../src/lib/services/loans";
import { createMember, updateMember } from "../src/lib/services/members";
import { processExit } from "../src/lib/services/exit";
import { actOnDelegation, createDelegation } from "../src/lib/services/delegations";
import { recordOdsDecision, recordOdsSubmission } from "../src/lib/services/ods";
import { lockPeriod, runMonthEnd } from "../src/lib/services/closing";
import { KINERJA_PARAM_KEY, mergeParams } from "../src/lib/kinerjaParams";
import { seedDemoBankAccounts } from "./seed-demo-banks";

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
/** Tanda tangan dummy (garis lengkung) sebagai PNG data URL, untuk formulir sukarela. */
async function demoSignature() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="160"><rect width="100%" height="100%" fill="white"/><path d="M20 110 C60 20 90 150 130 70 S200 30 230 110 S320 140 400 50" stroke="#1d2b5c" stroke-width="4" fill="none"/><path d="M60 130 L360 128" stroke="#1d2b5c" stroke-width="2"/></svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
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

  console.log("\n[I] Target & parameter kinerja 2026");
  const params = mergeParams({ targets: { "2026": { shu: 180000, penyaluran: 35000000, pendapatan: 1300000, anggotaBaru: 7, totalAset: 60000000, danaAnggota: 25000000 } } });
  await prisma.cooperativeSetting.upsert({
    where: { key: KINERJA_PARAM_KEY },
    update: { value: JSON.stringify(params) },
    create: { key: KINERJA_PARAM_KEY, value: JSON.stringify(params), label: "Parameter & target kinerja", description: "Diatur lewat menu Kinerja Koperasi", category: "INTERNAL", valueType: "TEXT" },
  });
  console.log("  ✓ target 2026 tersimpan");

  console.log("\n[J] Rekening bank dummy (bank BUMN, nomor rekening kosong)");
  console.log(`  ✓ ${await seedDemoBankAccounts(prisma as never)} rekening + nama bank rekening utama`);

  console.log("\n[K] Transaksi Desember 2026 (s.d. 14-12)");
  const sign = await demoSignature();
  await safe("02-12 mutasi Rp 5.000.000 rekening utama → BRI (penerimaan potongan gaji)", () =>
    tx((t) => recordCashTransaction(t, { actor: bendahara, direction: "OUT", category: "MUTASI_ANTAR_REKENING", amount: 5000000, targetCashAccountCode: "1102", description: "Pemindahan dana ke rekening penerimaan potongan gaji", at: d("2026-12-02T10:00:00") }))
  );
  await safe("03-12 pinjaman kantor Bagian Umum dilunasi (sisa Rp 3.000.000)", async () => {
    const ol = await prisma.officeLoan.findFirstOrThrow({ where: { officeUnit: "Bagian Umum", status: "DICAIRKAN" } });
    await tx((t) => transitionOfficeLoan(t, { actor: bendahara, id: ol.id, action: "PAY", amount: ol.remainingAmount, note: "Pelunasan setelah anggaran rapat cair", at: d("2026-12-03T14:00:00") }));
  });
  await safe("03–04 Des formulir sukarela Wahyu Rp 100.000/bln mulai Jan 2027 (disetujui)", async () => {
    const r = await tx(async (t) => createVoluntaryRequest(t, { actor: await actor("wahyu"), requestType: "SET", monthlyAmount: 100000, effectivePeriod: "2027-01", signature: sign, agree: true, at: d("2026-12-03T09:00:00") }));
    await tx((t) => reviewVoluntaryRequest(t, { actor: bendahara, id: r.id, action: "APPROVE", signature: sign, at: d("2026-12-04T10:00:00") }));
  });
  await safe("07-12 formulir sukarela Siti Rp 150.000/bln mulai Jan 2027 (menunggu Bendahara)", async () =>
    tx(async (t) => createVoluntaryRequest(t, { actor: await actor("siti"), requestType: "SET", monthlyAmount: 150000, effectivePeriod: "2027-01", signature: sign, agree: true, at: d("2026-12-07T09:00:00") }))
  );
  await safe("09-12 saldo awal pindahan Nurul Aini (wajib Rp 600.000, sukarela Rp 250.000)", async () =>
    tx(async (t) => addOpeningBalance(t, { actor: sekretaris, memberId: await memberIdOf("ANG-014"), pokok: 0, wajib: 600000, sukarela: 250000, date: "2026-12-09", note: "Saldo pindahan dari koperasi kantor asal (surat keterangan)" }))
  );
  await safe("10-12 pelunasan dipercepat pinjaman Wahyu", async () => {
    const loan = await prisma.loan.findFirstOrThrow({ where: { member: { memberNumber: "ANG-016" }, status: "DICAIRKAN" } });
    await tx((t) => transitionLoan(t, { actor: bendahara, loanId: loan.id, action: "EARLY_PAYOFF", paymentMethod: "TRANSFER", transferRef: "TRF-DEMO-1210", at: d("2026-12-10T10:00:00") }));
  });
  await safe("10-12 santunan duka Rp 500.000 (dana sosial); 11-12 pendapatan lain Rp 150.000 & konsumsi rapat Rp 120.000", () =>
    tx(async (t) => {
      await recordCashTransaction(t, { actor: bendahara, direction: "OUT", category: "DANA_SOSIAL_KELUAR", amount: 500000, description: "Santunan duka keluarga anggota", at: d("2026-12-10T14:00:00") });
      await recordCashTransaction(t, { actor: bendahara, direction: "IN", category: "PENDAPATAN_LAIN", amount: 150000, description: "Sewa tenda & kursi koperasi untuk acara kantor", at: d("2026-12-11T10:00:00") });
      await recordCashTransaction(t, { actor: bendahara, direction: "OUT", category: "BEBAN_LAIN", amount: 120000, description: "Konsumsi rapat pengurus Desember", at: d("2026-12-11T13:00:00") });
    })
  );
  await safe("12-12 setoran sukarela Andi Rp 300.000", async () =>
    tx(async (t) => recordSavingTransaction(t, { actor: bendahara, memberId: await memberIdOf("ANG-009"), type: "SUKARELA", direction: "DEPOSIT", amount: 300000, description: "Setoran Simpanan Sukarela via transfer", at: d("2026-12-12T10:00:00") }))
  );
  await safe("14-12 draf payroll Desember 2026 (belum diposting)", () => tx((t) => generatePayroll(t, { actor: bendahara, period: "2026-12", at: d("2026-12-14T09:00:00") })));

  console.log("\n[H] Tutup buku Juli – November 2026");
  await safe("30-11 bagi hasil & admin bank November", () =>
    tx(async (t) => {
      await recordCashTransaction(t, { actor: bendahara, direction: "IN", category: "BAGI_HASIL_BANK", amount: 92000, description: "Bagi hasil rekening koperasi November 2026", at: d("2026-11-30T16:00:00") });
      await recordCashTransaction(t, { actor: bendahara, direction: "OUT", category: "ADMIN_BANK", amount: 15000, description: "Biaya administrasi rekening November 2026", at: d("2026-11-30T16:05:00") });
    })
  );
  for (const period of ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]) {
    await safe(`akhir bulan ${period}`, () => tx((t) => runMonthEnd(t, { actor: bendahara, period })));
    await safe(`kunci ${period}`, () => tx((t) => lockPeriod(t, { actor: bendahara, period, note: "Tutup buku bulanan (demo)" })));
  }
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
