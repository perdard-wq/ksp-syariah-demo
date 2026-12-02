-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "adminFeeAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "adminFeePaidAt" TIMESTAMP(3),
ADD COLUMN     "adminFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "payoffAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "renewsLoanId" TEXT;

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "contractEndDate" TIMESTAMP(3),
ADD COLUMN     "employmentType" TEXT NOT NULL DEFAULT 'ASN',
ADD COLUMN     "exitDate" TIMESTAMP(3),
ADD COLUMN     "exitReason" TEXT,
ADD COLUMN     "monthlyVoluntarySaving" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "positionCode" TEXT;

-- AlterTable
ALTER TABLE "PayrollDeductionItem" ADD COLUMN     "adminFeeAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "voluntarySavingAmount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PositionGrade" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mandatorySaving" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PositionGrade_pkey" PRIMARY KEY ("code")
);

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_positionCode_fkey" FOREIGN KEY ("positionCode") REFERENCES "PositionGrade"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Loan" ADD CONSTRAINT "Loan_renewsLoanId_fkey" FOREIGN KEY ("renewsLoanId") REFERENCES "Loan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =====================================================================
-- Data referensi aturan Bendahara (25-11-2026)
-- =====================================================================

-- Akun pendapatan administrasi pinjaman (masuk Laba Rugi & SHU)
INSERT INTO "Account" ("id", "code", "name", "category", "normalBalance") VALUES
  ('acc_4103', '4103', 'Pendapatan Administrasi Pinjaman', 'REVENUE', 'CREDIT')
ON CONFLICT ("code") DO NOTHING;

-- Contoh jabatan & simpanan wajib (NOMINAL CONTOH — sesuaikan di menu Pengaturan)
INSERT INTO "PositionGrade" ("code", "name", "mandatorySaving", "sortOrder") VALUES
  ('PIMPINAN',    'Pimpinan / Pejabat Struktural', 250000, 1),
  ('FUNGSIONAL',  'Pejabat Fungsional',            200000, 2),
  ('PELAKSANA',   'Pelaksana / Staf',              150000, 3),
  ('OUTSOURCING', 'Pegawai Outsourcing',           100000, 4)
ON CONFLICT ("code") DO NOTHING;

-- Parameter baru
INSERT INTO "CooperativeSetting" ("key", "value", "label", "description", "category", "valueType", "updatedAt") VALUES
  ('cashLoanAdminPercent', '2', 'Biaya Administrasi Pinjaman Pribadi (%)',
   'Dipotong langsung dari dana yang diterima saat pencairan (akun 4103)', 'PINJAMAN_TUNAI', 'PERCENT', CURRENT_TIMESTAMP),
  ('goodsLoanAdminPercent', '5', 'Biaya Administrasi Pinjaman Barang (%)',
   'Dipotong melalui gaji bulan pertama bersama cicilan pertama (akun 4103)', 'PINJAMAN_BARANG', 'PERCENT', CURRENT_TIMESTAMP),
  ('renewalMinPaidPercent', '50', 'Syarat Pembaruan Pinjaman (% cicilan lunas)',
   'Pinjaman boleh diperbarui setelah persentase cicilan ini lunas; dana baru dikurangi pelunasan pinjaman lama', 'UMUM', 'PERCENT', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Tenor maksimal 12 bulan untuk kedua jenis pinjaman
UPDATE "CooperativeSetting" SET "value" = '12', "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" IN ('maxCashTenorMonths', 'maxGoodsTenorMonths');

-- Label: "Pinjaman Tunai" -> "Pinjaman Pribadi"; simpanan wajib kini per jabatan
UPDATE "CooperativeSetting" SET "label" = 'Tenor Maksimal Pinjaman Pribadi (Bulan)' WHERE "key" = 'maxCashTenorMonths';
UPDATE "CooperativeSetting" SET "label" = 'Plafon Nominal Maksimal Pinjaman Pribadi (Rp)' WHERE "key" = 'maxCashLoanPlafon';
UPDATE "CooperativeSetting" SET "label" = 'Kelipatan Simpanan untuk Plafon Pribadi (x)' WHERE "key" = 'cashLoanSavingMultiplier';
UPDATE "CooperativeSetting" SET "label" = 'Simpanan Wajib Default (Rp) — bila jabatan belum diisi',
  "description" = 'Nominal wajib bulanan untuk pegawai yang belum memiliki jabatan. Nominal per jabatan diatur di tabel Jabatan.'
WHERE "key" = 'defaultMandatorySaving';

-- Parameter skema lama yang tidak berlaku lagi
--   retainedProfitPercent  -> diganti cashLoanAdminPercent (akun 4103, bukan 3201)
--   murabahahMarginPercent -> pinjaman barang tanpa margin, diganti goodsLoanAdminPercent
--   allowMultipleActiveCashLoans -> aturan tetap: maks 1 pribadi + 1 barang aktif
DELETE FROM "CooperativeSetting"
WHERE "key" IN ('retainedProfitPercent', 'murabahahMarginPercent', 'allowMultipleActiveCashLoans');
