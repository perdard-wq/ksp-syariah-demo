import * as XLSX from "xlsx";
import type { buildFinancialStatements } from "./statements";

type Statements = Awaited<ReturnType<typeof buildFinancialStatements>>;

/** Tambahkan 6 sheet laporan keuangan lengkap (Permenkop UKM 2/2024) ke workbook. Dipakai ekspor laporan & paket ODS. */
export function appendStatementSheets(wb: XLSX.WorkBook, r: Statements) {
  const head = (sheetTitle: string) => [[r.entity.name], [r.entity.legal], [sheetTitle], [`Periode: ${r.title}`], []];
  const toSheet = (sheetTitle: string, rows: (string | number)[][]) => XLSX.utils.aoa_to_sheet([...head(sheetTitle), ...rows]);
  const pk = r.posisiKeuangan;
  XLSX.utils.book_append_sheet(wb, toSheet("LAPORAN POSISI KEUANGAN", [
    ["Pos", "Kode", "Akun", "Saldo Akhir"],
    ...pk.asetGroups.flatMap((g) => [[`ASET — ${g.label}`, "", "", ""], ...g.rows.map((x) => ["", x.code, x.name, x.balance]), ["", "", `Jumlah ${g.label}`, g.total]]),
    ["", "", "JUMLAH ASET", pk.totalAssets], [],
    ["LIABILITAS", "", "", ""], ...pk.liabilities.map((x) => ["", x.code, x.name, x.balance]), ["", "", "JUMLAH LIABILITAS", pk.totalLiabilities], [],
    ["EKUITAS", "", "", ""], ...pk.equity.map((x) => ["", x.code === "SHU" ? "" : x.code, x.name, x.balance]), ["", "", "JUMLAH EKUITAS", pk.totalEquity],
    ["", "", "JUMLAH LIABILITAS DAN EKUITAS", pk.totalLiabilities + pk.totalEquity],
  ]), "Posisi_Keuangan");
  XLSX.utils.book_append_sheet(wb, toSheet("LAPORAN PERHITUNGAN HASIL USAHA", [
    ["Kode", "Pendapatan", "Partisipasi Anggota", "Non-Anggota", "Jumlah"],
    ...r.phu.revenues.map((x) => [x.code, x.name, x.anggota, x.nonAnggota, x.anggota + x.nonAnggota]),
    ["", "Jumlah Pendapatan", r.phu.revAnggota, r.phu.revNonAnggota, r.phu.totalRevenue], [],
    ["Kode", "Beban", "", "", "Jumlah"], ...r.phu.expenses.map((x) => [x.code, x.name, "", "", x.amount]),
    ["", "Jumlah Beban", "", "", r.phu.totalExpense], [],
    ["", "SISA HASIL USAHA", "", "", r.phu.shu], ["", "Penghasilan komprehensif lain", "", "", 0], ["", "TOTAL PENGHASILAN KOMPREHENSIF", "", "", r.phu.totalComprehensive],
  ]), "PHU");
  XLSX.utils.book_append_sheet(wb, toSheet("LAPORAN PERUBAHAN EKUITAS", [
    ["Kode", "Pos Ekuitas", "Saldo Awal", "Penambahan", "Pengurangan", "Saldo Akhir"],
    ...r.perubahanEkuitas.rows.map((x) => [x.code === "SHU" ? "" : x.code, x.name, x.opening, x.increase, x.decrease, x.closing]),
    ["", "JUMLAH", r.perubahanEkuitas.totalOpening, "", "", r.perubahanEkuitas.totalClosing],
  ]), "Perubahan_Ekuitas");
  const ak = r.arusKas;
  const actRows = (label: string, a: typeof ak.operasi) => [[label, ""], ...a.rows.map((x) => [`   ${x.label}`, x.amount]), [`Arus kas bersih dari ${label.toLowerCase()}`, a.total], []];
  XLSX.utils.book_append_sheet(wb, toSheet("LAPORAN ARUS KAS (METODE LANGSUNG)", [
    ["Uraian", "Jumlah"], ...actRows("Aktivitas Operasi", ak.operasi), ...actRows("Aktivitas Investasi", ak.investasi), ...actRows("Aktivitas Pendanaan", ak.pendanaan),
    ["Kenaikan (penurunan) bersih kas", ak.netChange], ["Kas dan setara kas awal periode", ak.cashOpening], ["Kas dan setara kas akhir periode", ak.cashClosing],
  ]), "Arus_Kas");
  const dk = r.danaKebajikan;
  XLSX.utils.book_append_sheet(wb, toSheet("LAPORAN SUMBER DAN PENGGUNAAN DANA KEBAJIKAN", [
    ["Uraian", "Jumlah"], ["Saldo awal dana kebajikan", dk.opening], ["Sumber dana kebajikan", ""], ...dk.sources.map((x) => [`   ${x.label}`, x.amount]),
    ["Penggunaan dana kebajikan", ""], ...dk.uses.map((x) => [`   ${x.label}`, -x.amount]), ["Saldo akhir dana kebajikan", dk.closing],
  ]), "Dana_Kebajikan");
  const c = r.calk;
  XLSX.utils.book_append_sheet(wb, toSheet("CATATAN ATAS LAPORAN KEUANGAN", [
    ["1. Umum"], [`Nama: ${c.general.name}`], [`Alamat: ${c.general.address}`], [`Badan hukum: ${c.general.legal}`], [`Kategori Usaha Koperasi: KUK ${c.general.kuk}`], [],
    ["2. Dasar penyusunan"], ...c.basis.map((x) => [x]), [],
    ["3. Kebijakan akuntansi signifikan"], ...c.policies.map((x) => [`- ${x}`]), [],
    ["4. Kas dan setara kas", "Bank", "No. Rekening", "Syariah", "Saldo"], ...c.cashAccounts.map((x) => [x.label, x.bankName ?? "Tunai", x.accountNumber ?? "-", x.isSyariah ? "Ya" : "Tidak", x.balance]), [],
    ["5. Piutang menurut kolektibilitas", "Tarif %", "Jumlah", "Sisa pinjaman", "Penyisihan"], ...c.allowance.summary.map((x) => [x.label, x.rate, x.count, x.outstanding, x.allowance]),
    ["Penyisihan dibutuhkan / tercatat", "", "", c.allowance.required, c.allowance.booked], [],
    ["6. Aset tetap", "Tgl perolehan", "Harga perolehan", "Akumulasi penyusutan", "Nilai buku"], ...c.fixedAssets.map((x) => [x.name, new Date(x.acquiredAt).toLocaleDateString("id-ID"), x.cost, x.accumulated, x.bookValue]), [],
    ["7. Pihak berelasi (pengurus & pengawas)", "Jabatan", "No. Anggota", "Sisa pinjaman", "Simpanan"], ...c.relatedParties.map((x) => [x.name, x.position, x.memberNumber, x.loanOutstanding, x.savings]), [],
    ["8. Peristiwa penting"], ...(c.events.length ? c.events.map((x) => [x]) : [["Tidak ada."]]), [],
    ["9. Rekonsiliasi bank akhir periode", "Saldo rekening koran", "Saldo buku", "Selisih", "Catatan"], ...c.reconciliations.map((x) => [x.account, x.statementBalance, x.ledgerBalance, x.difference, x.note ?? ""]),
    [], [], ["Disusun oleh Pengurus"], [`Ketua: ${r.signers.ketua}`, "", `Bendahara: ${r.signers.bendahara}`],
  ]), "CALK");
}
