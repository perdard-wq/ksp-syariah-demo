/**
 * Demo 10 transaksi September – November 2026.
 * Semua skenario dijalankan melalui service yang SAMA dengan yang dipakai API
 * (src/lib/services/*), sehingga validasi, jurnal, notifikasi & audit identik
 * dengan pemakaian nyata lewat aplikasi.
 *
 * Jalankan setelah `npx prisma migrate deploy` dan `npm run db:seed`:
 *   npx tsx prisma/seed-demo-sep-nov.ts
 *
 * Skrip ini MENGHAPUS seluruh data transaksi lalu membuat ulang (idempoten).
 */
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import type { AppRole, SessionUser } from "../src/lib/roles";
import { LONG_TX } from "../src/lib/services/errors";
import { recordCashTransaction, recordSavingTransaction } from "../src/lib/services/ledger";
import { applyLoan, transitionLoan } from "../src/lib/services/loans";
import { createMember } from "../src/lib/services/members";
import { importOpeningBalances } from "../src/lib/services/migration";
import { generatePayroll, postPayroll } from "../src/lib/services/payroll";
import { computeShu } from "../src/lib/services/shu";
import { createOfficeLoan, transitionOfficeLoan } from "../src/lib/services/officeLoans";

const d = (iso: string) => new Date(iso); // waktu lokal server
const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

async function actor(username: string): Promise<SessionUser> {
  const u = await prisma.user.findUnique({ where: { username }, include: { roles: true } });
  if (!u) throw new Error(`User ${username} tidak ada — jalankan prisma/seed.ts dulu`);
  return { id: u.id, username: u.username, fullName: u.fullName, memberId: u.memberId, roles: u.roles.map((r) => r.role as AppRole) };
}

async function memberId(memberNumber: string) {
  const m = await prisma.member.findUnique({ where: { memberNumber } });
  if (!m) throw new Error(`Anggota ${memberNumber} tidak ada`);
  return m.id;
}

function step(no: number | string, text: string) {
  console.log(`\n[${no}] ${text}`);
}

async function resetTransactions() {
  await prisma.$transaction([
    prisma.officeLoanPayment.deleteMany({}),
    prisma.officeLoan.deleteMany({}),
    prisma.shuMemberShare.deleteMany({}),
    prisma.shuDistribution.deleteMany({}),
    prisma.auditLog.deleteMany({}),
    prisma.notification.deleteMany({}),
    prisma.journalLine.deleteMany({}),
    prisma.journalEntry.deleteMany({}),
    prisma.payrollDeductionItem.deleteMany({}),
    prisma.payrollBatch.deleteMany({}),
    prisma.loanInstallment.deleteMany({}),
    prisma.loan.deleteMany({}),
    prisma.savingTransaction.deleteMany({}),
    prisma.cashTransaction.deleteMany({}),
    prisma.savingAccount.updateMany({ data: { balance: 0 } }),
  ]);
  // Hapus anggota demo skenario 1 agar bisa dibuat ulang
  const demo = await prisma.member.findUnique({ where: { memberNumber: "ANG-008" } });
  if (demo) {
    await prisma.user.deleteMany({ where: { memberId: demo.id } });
    await prisma.member.delete({ where: { id: demo.id } });
  }
}

async function main() {
  // PENGAMAN: jangan pernah menimpa data asli
  const realMembers = await prisma.member.count({ where: { memberNumber: { not: { startsWith: "ANG-" } } } });
  if (realMembers > 0) {
    throw new Error(
      `Ditemukan ${realMembers} anggota bukan-demo (data asli). Demo DIBATALKAN agar data tidak terhapus. ` +
        "Jalankan demo hanya di database terpisah (ubah DATABASE_URL)."
    );
  }
  console.log("Mereset data transaksi lama...");
  await resetTransactions();

  const [bendahara, sekretaris, verifikatur, ketua] = await Promise.all([
    actor("bendahara"),
    actor("sekretaris"),
    actor("verifikatur"),
    actor("ketua"),
  ]);
  const siti = await actor("siti");
  const rina = await actor("wakilketua");
  const tx = <T,>(fn: (t: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction(fn, LONG_TX);

  // -------------------------------------------------------------------------
  // [0] Saldo awal per 31 Agustus 2026 (bukan bagian dari 10 skenario):
  //     migrasi saldo simpanan 7 anggota lama + saldo kas awal di bank.
  // -------------------------------------------------------------------------
  step(0, "Saldo awal 31 Agustus 2026: migrasi simpanan 7 anggota + kas awal");
  const sukarelaAwal: Record<string, number> = {
    "ANG-001": 1000000, "ANG-002": 750000, "ANG-003": 500000, "ANG-004": 500000,
    "ANG-005": 250000, "ANG-006": 300000, "ANG-007": 500000,
  };
  const oldMembers = await prisma.member.findMany({ where: { memberNumber: { in: Object.keys(sukarelaAwal) } }, orderBy: { memberNumber: "asc" } });
  const defaultPasswordHash = await bcrypt.hash("ksp12345", 10);
  await tx((t) =>
    importOpeningBalances(t, {
      actor: bendahara,
      at: d("2026-08-31T16:00:00"),
      defaultPasswordHash,
      items: oldMembers.map((m) => ({
        memberNumber: m.memberNumber,
        employeeId: m.employeeId,
        fullName: m.fullName,
        department: m.department,
        employmentType: "ASN" as const,
        positionCode: m.positionCode ?? undefined,
        monthlyVoluntarySaving: m.monthlyVoluntarySaving,
        joinDate: "2024-01-15",
        pokokBalance: 50000,
        wajibBalance: 1800000,
        sukarelaBalance: sukarelaAwal[m.memberNumber],
        activeLoanType: "NONE" as const,
        activeLoanRemaining: 0,
        activeLoanRemainingTenor: 0,
        activeLoanDeferredMargin: 0,
      })),
    })
  );
  await tx((t) =>
    recordCashTransaction(t, {
      actor: bendahara,
      direction: "IN",
      category: "SALDO_AWAL",
      amount: 50000000,
      description: "Saldo kas & rekening bank koperasi per 31 Agustus 2026",
      at: d("2026-08-31T16:30:00"),
    })
  );

  // -------------------------------------------------------------------------
  // [1] Sept: Pendaftaran anggota baru + Simpanan Pokok & Wajib awal
  // -------------------------------------------------------------------------
  step(1, "02-09-2026 Pendaftaran anggota baru Fajar Nugroho (outsourcing, kontrak s.d. 31-08-2027) + setoran Simpanan Pokok & Wajib awal");
  const fajar = await tx((t) =>
    createMember(t, {
      actor: sekretaris,
      memberNumber: "ANG-008",
      employeeId: "19950214",
      fullName: "Fajar Nugroho",
      department: "Teknologi Informasi",
      phone: "08123456008",
      username: "fajar",
      passwordHash: defaultPasswordHash,
      joinDate: d("2026-09-02T09:00:00"),
      employmentType: "OUTSOURCING",
      positionCode: "AT",
      contractEndDate: d("2027-08-31T23:59:59"),
      monthlyVoluntarySaving: 25000,
    })
  );
  await tx(async (t) => {
    await recordSavingTransaction(t, { actor: bendahara, memberId: fajar.id, type: "POKOK", direction: "DEPOSIT", amount: 50000, description: "Setoran Simpanan Pokok anggota baru", at: d("2026-09-02T10:00:00") });
    await recordSavingTransaction(t, { actor: bendahara, memberId: fajar.id, type: "WAJIB", direction: "DEPOSIT", amount: 125000, description: "Setoran Simpanan Wajib bulan pertama (Anggota Tim)", at: d("2026-09-02T10:05:00") });
  });

  // -------------------------------------------------------------------------
  // [2] Sept: Setoran Simpanan Sukarela
  // -------------------------------------------------------------------------
  step(2, "08-09-2026 Setoran Simpanan Sukarela Dewi Lestari Rp 1.500.000");
  const dewiId = await memberId("ANG-004");
  await tx((t) =>
    recordSavingTransaction(t, { actor: bendahara, memberId: dewiId, type: "SUKARELA", direction: "DEPOSIT", amount: 1500000, description: "Setoran Simpanan Sukarela via transfer", at: d("2026-09-08T11:00:00") })
  );

  // -------------------------------------------------------------------------
  // [3] Sept: Pembiayaan Tunai — pengajuan → verifikasi → persetujuan → pencairan
  // -------------------------------------------------------------------------
  step(3, "15–22 Sept 2026 Pinjaman Siti Rp 10.000.000 / 10 bln (admin 2% dipotong di awal → 4103)");
  const cashLoan = await tx((t) => applyLoan(t, { actor: siti, type: "CASH", amount: 10000000, tenorMonths: 10, notes: "Biaya pendidikan anak", at: d("2026-09-15T09:00:00") }));
  await tx((t) => transitionLoan(t, { actor: verifikatur, loanId: cashLoan.id, action: "VERIFY", incomeConfirmed: true, verificationNote: "Formulir disahkan Subkoordinator Keuangan kantor", at: d("2026-09-16T10:00:00") }));
  await tx((t) => transitionLoan(t, { actor: ketua, loanId: cashLoan.id, action: "APPROVE", at: d("2026-09-17T14:00:00") }));
  await tx((t) => transitionLoan(t, { actor: bendahara, loanId: cashLoan.id, action: "DISBURSE", transferRef: "TRF-BSI-220901", at: d("2026-09-22T10:00:00") }));
  console.log(`    ${cashLoan.loanNumber}: transfer ${rp(cashLoan.disbursedAmount)}, admin ${rp(cashLoan.adminFeeAmount)}`);

  // -------------------------------------------------------------------------
  // [4] Sept: Pengeluaran kas operasional & ATK (5101)
  // -------------------------------------------------------------------------
  step(4, "25-09-2026 Beban operasional & ATK Rp 275.000 (5101)");
  await tx((t) => recordCashTransaction(t, { actor: bendahara, direction: "OUT", category: "OPERASIONAL", amount: 275000, description: "Pembelian ATK, materai & cetak formulir pengajuan", at: d("2026-09-25T13:00:00") }));

  // -------------------------------------------------------------------------
  // [5] Okt: Pembiayaan Murabahah (Barang) — margin tangguhan 2102
  // -------------------------------------------------------------------------
  step(5, "01–08 Okt 2026 Pembiayaan Rina: Laptop Rp 12.000.000, DP Rp 1.200.000, 6 bln (jasa 5% nilai pembiayaan, dipotong gaji bulan pertama → 4104)");
  const goodsLoan = await tx((t) => applyLoan(t, { actor: rina, type: "GOODS", amount: 12000000, downPayment: 1200000, tenorMonths: 6, goodsName: "Laptop kerja 14 inci (Core i5, 16GB)", notes: "Pengganti laptop rusak", at: d("2026-10-01T09:00:00") }));
  await tx((t) => transitionLoan(t, { actor: verifikatur, loanId: goodsLoan.id, action: "VERIFY", incomeConfirmed: true, verificationNote: "Formulir disahkan Subkoordinator Keuangan kantor", at: d("2026-10-02T10:00:00") }));
  await tx((t) => transitionLoan(t, { actor: ketua, loanId: goodsLoan.id, action: "APPROVE", at: d("2026-10-05T14:00:00") }));
  await tx((t) => transitionLoan(t, { actor: bendahara, loanId: goodsLoan.id, action: "DISBURSE", serviceFeeMethod: "POTONG_GAJI", supplierName: "CV Mitra Komputer", purchaseReceiptNo: "INV-MK-2026-1008", at: d("2026-10-08T11:00:00") }));
  console.log(`    ${goodsLoan.loanNumber}: harga ${rp(goodsLoan.goodsPrice)}, pembiayaan ${rp(goodsLoan.principalAmount)}, jasa ${rp(goodsLoan.adminFeeAmount)} (potong gaji Okt)`);

  // -------------------------------------------------------------------------
  // [6] Okt: Payroll 2026-10
  // -------------------------------------------------------------------------
  step(6, "25-10-2026 Generate & posting Payroll 2026-10");
  await tx((t) => generatePayroll(t, { actor: bendahara, period: "2026-10", at: d("2026-10-21T09:00:00") }));
  const oct = await tx((t) => postPayroll(t, { actor: bendahara, period: "2026-10", at: d("2026-10-25T15:00:00") }));
  console.log(`    Total potongan ${rp(oct.totalAmount)} dari ${oct.items.length} anggota`);

  // -------------------------------------------------------------------------
  // [7] Okt: Pendapatan jasa giro (4102) & beban admin bank (5102)
  // -------------------------------------------------------------------------
  step(7, "31-10-2026 Bagi hasil bank syariah Rp 85.000 (4102) & admin bank Rp 15.000 (5102)");
  await tx(async (t) => {
    await recordCashTransaction(t, { actor: bendahara, direction: "IN", category: "BAGI_HASIL_BANK", amount: 85000, description: "Bagi hasil rekening koperasi Oktober 2026", at: d("2026-10-31T16:00:00") });
    await recordCashTransaction(t, { actor: bendahara, direction: "OUT", category: "ADMIN_BANK", amount: 15000, description: "Biaya administrasi rekening Oktober 2026", at: d("2026-10-31T16:05:00") });
  });

  // -------------------------------------------------------------------------
  // [8] Nov: Angsuran murabahah dibayar langsung + pengakuan margin (2102 → 4101)
  // -------------------------------------------------------------------------
  step(8, "10-11-2026 Rina membayar cicilan pembiayaan #2 langsung (transfer), di luar payroll");
  await tx((t) => transitionLoan(t, { actor: bendahara, loanId: goodsLoan.id, action: "PAY_INSTALLMENT", at: d("2026-11-10T10:00:00") }));

  // -------------------------------------------------------------------------
  // [9] Nov: Payroll 2026-11
  // -------------------------------------------------------------------------
  step(9, "25-11-2026 Generate & posting Payroll 2026-11");
  await tx((t) => generatePayroll(t, { actor: bendahara, period: "2026-11", at: d("2026-11-21T09:00:00") }));
  const nov = await tx((t) => postPayroll(t, { actor: bendahara, period: "2026-11", at: d("2026-11-25T10:00:00") }));
  console.log(`    Total potongan ${rp(nov.totalAmount)} dari ${nov.items.length} anggota`);

  // -------------------------------------------------------------------------
  // [10] Nov: Dana Sosial (2103) + simulasi SHU 2026
  // -------------------------------------------------------------------------
  step(10, "25-11-2026 Dana Sosial: infaq masuk Rp 1.250.000, santunan qardhul hasan Rp 750.000 (2103) + simulasi SHU 2026");
  await tx(async (t) => {
    await recordCashTransaction(t, { actor: bendahara, direction: "IN", category: "DANA_SOSIAL_MASUK", amount: 1250000, description: "Infaq anggota & pengurus bulan November", at: d("2026-11-25T13:00:00") });
    await recordCashTransaction(t, { actor: bendahara, direction: "OUT", category: "DANA_SOSIAL_KELUAR", amount: 750000, description: "Santunan musibah banjir anggota (qardhul hasan)", at: d("2026-11-25T14:00:00") });
  });
  // -------------------------------------------------------------------------
  // [Tambahan] Pinjaman Kantor (di luar 10 skenario): Bagian Umum meminjam 5 jt, bayar bebas 2 jt
  // -------------------------------------------------------------------------
  step("+", "03–20 Nov 2026 Pinjaman Kantor Bagian Umum Rp 5.000.000 (tanpa admin), dibayar Rp 2.000.000");
  const ok = await tx((t) =>
    createOfficeLoan(t, {
      actor: sekretaris,
      officeUnit: "Bagian Umum",
      purpose: "Talangan konsumsi rapat koordinasi (menunggu pencairan anggaran)",
      responsibleName: "Rina Kartika — Kasubbag Keuangan",
      amount: 5000000,
      tenorMonths: 3,
      at: d("2026-11-03T09:00:00"),
    })
  );
  await tx((t) => transitionOfficeLoan(t, { actor: ketua, id: ok.id, action: "APPROVE", at: d("2026-11-03T13:00:00") }));
  await tx((t) => transitionOfficeLoan(t, { actor: bendahara, id: ok.id, action: "DISBURSE", transferRef: "TRF-BSI-031101", at: d("2026-11-04T10:00:00") }));
  await tx((t) => transitionOfficeLoan(t, { actor: bendahara, id: ok.id, action: "PAY", amount: 2000000, note: "Pengembalian sebagian dari bendahara pengeluaran", at: d("2026-11-20T14:00:00") }));

  const shu = await computeShu(prisma, 2026);
  console.log(`    SHU bersih 2026 (simulasi): ${rp(shu.netShu)}; dibagi ke ${shu.distribution.filter((x) => x.totalShare > 0).length} anggota`);

  console.log("\nDemo 10 transaksi (Sep – Nov 2026) selesai.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
