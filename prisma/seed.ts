/**
 * Seed data master: unit usaha, COA, parameter AD/ART, dan akun pengurus/anggota demo.
 * Saldo simpanan dimulai dari NOL — saldo awal harus masuk lewat migrasi (berjurnal),
 * bukan diisi langsung, agar neraca selalu cocok dengan buku simpanan.
 * Aman dijalankan berulang (upsert, tidak menimpa nilai pengaturan yang sudah diubah).
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { CHART_OF_ACCOUNTS } from "../src/lib/accounting";

const prisma = new PrismaClient();

const SETTINGS = [
  // UMUM
  { key: "coopName", value: "KSP Syariah Unit Kerja", label: "Nama Koperasi", description: "Nama resmi koperasi yang tampil di header dan kop surat cetakan", category: "UMUM", valueType: "TEXT" },
  { key: "coopAddress", value: "Jl. Contoh No. 1, Kota", label: "Alamat Koperasi", description: "Alamat yang tampil pada kop surat cetakan laporan & e-Statement", category: "UMUM", valueType: "TEXT" },
  { key: "coopCity", value: "Kota Contoh", label: "Kota Koperasi", description: "Kota tempat penandatanganan yang tampil di Kartu Tanda Anggota (mis. \"Kota Contoh, 15 Desember 2026\")", category: "UMUM", valueType: "TEXT" },
  { key: "coopLegalNumber", value: "Badan Hukum No. -", label: "Nomor Badan Hukum", description: "Nomor badan hukum / NIK koperasi untuk kop surat", category: "UMUM", valueType: "TEXT" },
  { key: "nomorIndukKoperasi", value: "", label: "Nomor Induk Koperasi (NIK)", description: "Nomor Induk Koperasi dari Kemenkop, kunci akun ODS Mandiri", category: "UMUM", valueType: "TEXT" },
  { key: "adArtReference", value: "AD/ART Koperasi (Disesuaikan Pengurus)", label: "Referensi AD/ART", description: "Nomor/tahun AD/ART atau SK Pengurus yang sedang berlaku", category: "UMUM", valueType: "TEXT" },
  { key: "adArtDocumentUrl", value: "", label: "Dokumen AD/ART (PDF)", description: "Diisi otomatis saat Pengurus mengunggah PDF AD/ART di tab Pengaturan", category: "UMUM", valueType: "TEXT" },
  { key: "adArtDocumentName", value: "", label: "Nama File AD/ART", description: "Nama file asli PDF AD/ART yang terakhir diunggah", category: "UMUM", valueType: "TEXT" },
  { key: "wakilKetuaApprovalLimit", value: "15000000", label: "Batas Wewenang Persetujuan Wakil Ketua (Rp)", description: "Nominal maksimal pinjaman yang dapat disetujui oleh Wakil Ketua sebagai approver alternatif", category: "UMUM", valueType: "NUMBER" },
  { key: "renewalMinPaidPercent", value: "50", label: "Syarat Pembaruan Pinjaman (% cicilan lunas)", description: "Pinjaman boleh diperbarui setelah persentase cicilan ini lunas; dana baru dikurangi pelunasan pinjaman lama", category: "UMUM", valueType: "PERCENT" },
  // PINJAMAN PRIBADI
  { key: "maxCashLoanPlafon", value: "15000000", label: "Plafon Pinjaman ASN (Rp)", description: "SOP Pasal 3.4: pinjaman ASN (PNS/CPNS/PPPK) maksimal Rp15.000.000, lunas maksimal 12 bulan.", category: "PINJAMAN_TUNAI", valueType: "NUMBER" },
  { key: "maxCashLoanPlafonNonAsn", value: "7500000", label: "Plafon Pinjaman PPNPN & Outsourcing (Rp)", description: "SOP Pasal 3.5: maksimal Rp7.500.000, lunas maksimal 12 bulan.", category: "PINJAMAN_TUNAI", valueType: "NUMBER" },
  { key: "renewalMinInstallmentsCash", value: "6", label: "Pinjaman Ulang: Minimal Angsuran Terbayar (kali)", description: "SOP Pasal 3.7: setelah sekurang-kurangnya 6 kali angsuran; sisa pinjaman lama dilunasi.", category: "PINJAMAN_TUNAI", valueType: "NUMBER" },
  { key: "maxGoodsPlafonAsn", value: "20000000", label: "Plafon Pembiayaan ASN (Rp)", description: "SOP Pasal 4.4: maksimal Rp20.000.000.", category: "PINJAMAN_BARANG", valueType: "NUMBER" },
  { key: "maxGoodsPlafonNonAsn", value: "10000000", label: "Plafon Pembiayaan PPNPN & Outsourcing (Rp)", description: "SOP Pasal 4.5: maksimal Rp10.000.000.", category: "PINJAMAN_BARANG", valueType: "NUMBER" },
  { key: "maxGoodsTenorNonAsnMonths", value: "15", label: "Tenor Maksimal Pembiayaan PPNPN & Outsourcing (Bulan)", description: "SOP Pasal 4.5: maksimal 15 bulan.", category: "PINJAMAN_BARANG", valueType: "NUMBER" },
  { key: "renewalMinInstallmentsGoods", value: "8", label: "Pembiayaan Ulang: Minimal Angsuran Terbayar (kali)", description: "SOP Pasal 4.7: setelah sekurang-kurangnya 8 kali angsuran.", category: "PINJAMAN_BARANG", valueType: "NUMBER" },
  { key: "minMembershipMonths", value: "1", label: "Masa Keanggotaan Minimal Sebelum Meminjam (Bulan)", description: "SOP Pasal 3.3 & 4.3: minimal 1 bulan dan sudah membayar simpanan pokok & wajib.", category: "UMUM", valueType: "NUMBER" },
  { key: "cashLoanSavingMultiplier", value: "0", label: "Kelipatan Simpanan untuk Plafon Pinjaman (x, 0 = tidak dipakai)", description: "SOP tidak memakai kelipatan simpanan; isi > 0 hanya bila pengurus menetapkan batas tambahan", category: "PINJAMAN_TUNAI", valueType: "NUMBER" },
  { key: "cashLoanAdminPercent", value: "2", label: "Biaya Administrasi Pinjaman Pribadi (%)", description: "Dipotong langsung dari dana yang diterima saat pencairan (akun 4103)", category: "PINJAMAN_TUNAI", valueType: "PERCENT" },
  { key: "maxCashTenorMonths", value: "12", label: "Tenor Maksimal Pinjaman Pribadi (Bulan)", description: "Batas jangka waktu cicilan; outsourcing juga dibatasi akhir kontrak", category: "PINJAMAN_TUNAI", valueType: "NUMBER" },
  // PINJAMAN BARANG
  { key: "goodsLoanAdminPercent", value: "5", label: "Biaya Jasa Pembiayaan (%)", description: "SOP Pasal 6.7: 5% dari nilai pembiayaan, dibayar sekali (tidak menambah utang). Akun 4104.", category: "PINJAMAN_BARANG", valueType: "PERCENT" },
  { key: "maxGoodsTenorMonths", value: "12", label: "Tenor Maksimal Pinjaman Barang (Bulan)", description: "Batas jangka waktu cicilan; outsourcing juga dibatasi akhir kontrak", category: "PINJAMAN_BARANG", valueType: "NUMBER" },
  // SIMPANAN
  { key: "defaultPrincipalSaving", value: "50000", label: "Simpanan Pokok Standar (Rp)", description: "Nominal simpanan pokok saat anggota baru bergabung", category: "SIMPANAN", valueType: "NUMBER" },
  { key: "defaultMandatorySaving", value: "125000", label: "Simpanan Wajib Default (Rp) — anggota umum / bila jabatan belum diisi", description: "Nominal wajib bulanan untuk pegawai yang belum memiliki jabatan. Nominal per jabatan diatur di tabel Jabatan.", category: "SIMPANAN", valueType: "NUMBER" },
  // PAYROLL
  { key: "payrollCutoffDay", value: "20", label: "Tanggal Cut-Off Payroll Bulanan", description: "Pencairan pada/sebelum tanggal ini masuk payroll bulan berjalan; lewat tanggal ini mulai bulan depan", category: "PAYROLL", valueType: "NUMBER" },
  { key: "dueReminderDaysBefore", value: "3", label: "Pengingat Jatuh Tempo (Hari Sebelum)", description: "Notifikasi otomatis dikirim ke anggota sekian hari sebelum tanggal jatuh tempo angsuran", category: "PAYROLL", valueType: "NUMBER" },
  // PINJAMAN KANTOR
  { key: "maxOfficeTenorMonths", value: "12", label: "Jangka Waktu Maksimal Pinjaman Kantor (Bulan)", description: "Pinjaman kantor wajib lunas paling lambat sekian bulan sejak dicairkan. Tanpa biaya admin, dibayar bebas (nominal sukarela).", category: "PINJAMAN_KANTOR", valueType: "NUMBER" },
  // SHU (total harus 100%)
  { key: "shuReservePercent", value: "25", label: "SHU: Cadangan Koperasi (%)", description: "Porsi SHU bersih untuk cadangan (akun 3202)", category: "SHU", valueType: "PERCENT" },
  { key: "shuSavingServicePercent", value: "20", label: "SHU: Jasa Simpanan Anggota (%)", description: "Dibagi ke anggota sesuai proporsi saldo simpanan (akun 2104)", category: "SHU", valueType: "PERCENT" },
  { key: "shuLoanServicePercent", value: "25", label: "SHU: Jasa Pinjaman Anggota (%)", description: "Dibagi ke anggota sesuai partisipasi margin/laba ditahan (akun 2104)", category: "SHU", valueType: "PERCENT" },
  { key: "shuBoardPercent", value: "10", label: "SHU: Dana Pengurus & Pengelola (%)", description: "Akun 2105", category: "SHU", valueType: "PERCENT" },
  { key: "shuEducationPercent", value: "10", label: "SHU: Dana Pendidikan (%)", description: "Akun 2106", category: "SHU", valueType: "PERCENT" },
  { key: "shuSocialPercent", value: "5", label: "SHU: Dana Sosial (%)", description: "Akun 2103", category: "SHU", valueType: "PERCENT" },
  { key: "shuDevelopmentPercent", value: "5", label: "SHU: Dana Pembangunan Daerah Kerja (%)", description: "Akun 2107", category: "SHU", valueType: "PERCENT" },
];

// Jabatan & simpanan wajib bulanan (contoh kebijakan)
const POSITIONS = [
  { code: "KEPALA_KANTOR", name: "Kepala Kantor", mandatorySaving: 300000, sortOrder: 0 },
  { code: "KOORDINATOR", name: "Koordinator / Kepala Bagian", mandatorySaving: 250000, sortOrder: 1 },
  { code: "FUNGSIONAL_MADYA", name: "Fungsional Madya / Subkoordinator", mandatorySaving: 200000, sortOrder: 2 },
  { code: "KETUA_TIM", name: "Ketua Tim", mandatorySaving: 150000, sortOrder: 3 },
  { code: "AT", name: "Anggota Tim / TU / PPPK", mandatorySaving: 125000, sortOrder: 4 },
  { code: "OUTSOURCING", name: "PPNPN / Outsourcing", mandatorySaving: 100000, sortOrder: 5 },
];

const MEMBERS = [
  { memberNumber: "ANG-001", employeeId: "19850103", fullName: "Budi Santoso (Ketua)", department: "Operasional", phone: "08123456001", roles: ["ANGGOTA", "KETUA"], username: "ketua", positionCode: "KOORDINATOR", monthlyVoluntarySaving: 100000 },
  { memberNumber: "ANG-002", employeeId: "19870511", fullName: "Rina Kartika (Wakil Ketua)", department: "Umum", phone: "08123456002", roles: ["ANGGOTA", "WAKIL_KETUA"], username: "wakilketua", positionCode: "FUNGSIONAL_MADYA", monthlyVoluntarySaving: 0 },
  { memberNumber: "ANG-003", employeeId: "19890412", fullName: "Ahmad Fauzi (Bendahara)", department: "Keuangan", phone: "08123456003", roles: ["ANGGOTA", "BENDAHARA"], username: "bendahara", positionCode: "KETUA_TIM", monthlyVoluntarySaving: 50000 },
  { memberNumber: "ANG-004", employeeId: "19900722", fullName: "Dewi Lestari (Sekretaris)", department: "SDM", phone: "08123456004", roles: ["ANGGOTA", "SEKRETARIS"], username: "sekretaris", positionCode: "AT", monthlyVoluntarySaving: 100000 },
  { memberNumber: "ANG-005", employeeId: "19911105", fullName: "Hendra Wijaya (Verifikatur)", department: "Kepatuhan", phone: "08123456005", roles: ["ANGGOTA", "VERIFIKATUR"], username: "verifikatur", positionCode: "AT", monthlyVoluntarySaving: 0 },
  { memberNumber: "ANG-006", employeeId: "19840915", fullName: "Sutrisno (Pengawas)", department: "Audit Internal", phone: "08123456006", roles: ["ANGGOTA", "PENGAWAS"], username: "pengawas", positionCode: "KOORDINATOR", monthlyVoluntarySaving: 0 },
  { memberNumber: "ANG-007", employeeId: "19920819", fullName: "Siti Rahmawati", department: "Pelayanan", phone: "08123456007", roles: ["ANGGOTA"], username: "siti", positionCode: "AT", monthlyVoluntarySaving: 50000 },
];

async function main() {
  const unit = await prisma.businessUnit.upsert({
    where: { code: "KSP_SYARIAH" },
    update: {},
    create: {
      code: "KSP_SYARIAH",
      name: "Unit Simpan Pinjam Syariah",
      description: "Unit usaha inti simpanan, pembiayaan tunai, dan murabahah barang",
    },
  });

  for (const acc of CHART_OF_ACCOUNTS) {
    await prisma.account.upsert({
      where: { code: acc.code },
      update: { name: acc.name, category: acc.category, normalBalance: acc.normalBalance },
      create: { ...acc },
    });
  }

  for (const s of SETTINGS) {
    await prisma.cooperativeSetting.upsert({ where: { key: s.key }, update: {}, create: s });
  }
  for (const p of POSITIONS) {
    await prisma.positionGrade.upsert({ where: { code: p.code }, update: {}, create: p });
  }

  const defaultPassword = await bcrypt.hash("ksp12345", 10);
  // Anggota/pengurus DEMO hanya dibuat bila diminta eksplisit (data asli sudah diimpor)
  const withDemo = process.argv.includes("--with-demo-members");
  if (!withDemo) console.log("Anggota demo dilewati (tambahkan --with-demo-members untuk membuatnya).");
  for (const m of withDemo ? MEMBERS : []) {
    const { roles, username, ...data } = m;
    const member = await prisma.member.upsert({
      where: { memberNumber: m.memberNumber },
      update: { positionCode: data.positionCode, monthlyVoluntarySaving: data.monthlyVoluntarySaving },
      create: {
        ...data,
        joinDate: new Date("2024-01-15T08:00:00"),
        status: "ACTIVE",
        savingAccounts: { create: [{ type: "POKOK" }, { type: "WAJIB" }, { type: "SUKARELA" }] },
      },
    });
    await prisma.user.upsert({
      where: { username },
      update: {},
      create: {
        username,
        fullName: m.fullName,
        passwordHash: defaultPassword,
        memberId: member.id,
        roles: { create: roles.map((role) => ({ role })) },
      },
    });
  }

  await prisma.user.upsert({
    where: { username: "admin" },
    update: {},
    create: {
      username: "admin",
      fullName: "Administrator Sistem",
      passwordHash: defaultPassword,
      mustChangePassword: true, // password bawaan ksp12345 wajib diganti saat login pertama
      roles: { create: [{ role: "ADMIN" }] },
    },
  });

  console.log(`Seed master selesai: unit ${unit.code}, ${CHART_OF_ACCOUNTS.length} akun COA, ${SETTINGS.length} parameter, ${POSITIONS.length} jabatan, ${withDemo ? MEMBERS.length : 0} anggota demo + admin.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
