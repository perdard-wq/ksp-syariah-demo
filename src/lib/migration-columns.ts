// Definisi kolom template import anggota — dipakai server (template .xlsx) dan client (parser upload).
// Jangan impor modul server di file ini.

export type MigrationField =
  | "memberNumber"
  | "employeeId"
  | "fullName"
  | "department"
  | "phone"
  | "username"
  | "joinDate"
  | "employmentType"
  | "positionCode"
  | "contractEndDate"
  | "monthlyVoluntarySaving"
  | "pokokBalance"
  | "wajibBalance"
  | "sukarelaBalance"
  | "activeLoanType"
  | "activeLoanRemaining"
  | "activeLoanRemainingTenor"
  | "activeLoanGoodsName"
  | "activeLoanDeferredMargin"
  | "nextDueDate";

export const MIGRATION_TEMPLATE_COLUMNS: Array<{
  header: string;
  field: MigrationField;
  kind: "text" | "number" | "date";
  example: string | number;
  note: string;
}> = [
  { header: "No Anggota", field: "memberNumber", kind: "text", example: "ANG-101", note: "Opsional. Anggota dicocokkan lewat NIP; kosong/terpakai = dibuat otomatis" },
  { header: "NIP", field: "employeeId", kind: "text", example: "19930101", note: "Wajib, unik" },
  { header: "Nama Lengkap", field: "fullName", kind: "text", example: "Contoh Anggota Migrasi", note: "Wajib" },
  { header: "Unit Kerja", field: "department", kind: "text", example: "Keuangan", note: "Wajib" },
  { header: "No HP", field: "phone", kind: "text", example: "081200000000", note: "Opsional" },
  { header: "Username", field: "username", kind: "text", example: "", note: "Tidak dipakai saat impor. Akun login (username = NIP, password sementara acak) dibuat di menu Akun Pengguna" },
  { header: "Tanggal Masuk", field: "joinDate", kind: "date", example: "2024-01-15", note: "Opsional, format YYYY-MM-DD" },
  { header: "Jenis Pegawai", field: "employmentType", kind: "text", example: "ASN", note: "ASN (PNS/CPNS/PPPK) / PPNPN / OUTSOURCING" },
  { header: "Kode Jabatan", field: "positionCode", kind: "text", example: "PELAKSANA", note: "Sesuai tabel Jabatan di menu Pengaturan (menentukan simpanan wajib)" },
  { header: "Akhir Kontrak", field: "contractEndDate", kind: "date", example: "", note: "Wajib untuk OUTSOURCING, format YYYY-MM-DD" },
  { header: "Sukarela Bulanan", field: "monthlyVoluntarySaving", kind: "number", example: 50000, note: "Simpanan sukarela rutin yang dipotong gaji (Rp)" },
  { header: "Simpanan Pokok", field: "pokokBalance", kind: "number", example: 500000, note: "Saldo awal (Rp)" },
  { header: "Simpanan Wajib", field: "wajibBalance", kind: "number", example: 1500000, note: "Saldo awal (Rp)" },
  { header: "Simpanan Sukarela", field: "sukarelaBalance", kind: "number", example: 250000, note: "Saldo awal (Rp)" },
  { header: "Jenis Pinjaman Berjalan", field: "activeLoanType", kind: "text", example: "CASH", note: "NONE / CASH / GOODS" },
  { header: "Sisa Kewajiban", field: "activeLoanRemaining", kind: "number", example: 5000000, note: "Sisa pokok (+margin utk GOODS)" },
  { header: "Sisa Tenor (bln)", field: "activeLoanRemainingTenor", kind: "number", example: 5, note: "Jumlah angsuran tersisa" },
  { header: "Nama Barang", field: "activeLoanGoodsName", kind: "text", example: "", note: "Khusus GOODS" },
  { header: "Sisa Margin Tangguhan", field: "activeLoanDeferredMargin", kind: "number", example: 0, note: "Khusus GOODS" },
  { header: "Jatuh Tempo Berikutnya", field: "nextDueDate", kind: "date", example: "2026-12-20", note: "Format YYYY-MM-DD" },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Ubah baris sheet (objek header->nilai) menjadi payload /api/migration. Baris kosong dilewati. */
export function rowsToMigrationItems(rows: Array<Record<string, unknown>>): Array<Record<string, string | number>> {
  const items: Array<Record<string, string | number>> = [];
  for (const row of rows) {
    const byNorm = new Map(Object.entries(row).map(([k, v]) => [norm(k), v]));
    const item: Record<string, string | number> = {};
    let hasValue = false;
    for (const col of MIGRATION_TEMPLATE_COLUMNS) {
      const raw = byNorm.get(norm(col.header)) ?? byNorm.get(norm(col.field));
      if (raw === undefined || raw === null || String(raw).trim() === "") continue;
      hasValue = true;
      if (col.kind === "number") {
        const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[^\d-]/g, ""));
        item[col.field] = Number.isFinite(n) ? Math.round(n) : 0;
      } else if (col.kind === "date") {
        if (raw instanceof Date) {
          item[col.field] = `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, "0")}-${String(raw.getDate()).padStart(2, "0")}`;
        } else {
          item[col.field] = String(raw).trim().slice(0, 10);
        }
      } else {
        item[col.field] = String(raw).trim();
      }
    }
    if (!hasValue) continue;
    if (typeof item.activeLoanType === "string") item.activeLoanType = item.activeLoanType.toUpperCase();
    if (!item.activeLoanType) item.activeLoanType = "NONE";
    if (typeof item.employmentType === "string") item.employmentType = item.employmentType.toUpperCase();
    if (!item.employmentType) item.employmentType = "ASN";
    if (!item.department) item.department = "Umum";
    items.push(item);
  }
  return items;
}
