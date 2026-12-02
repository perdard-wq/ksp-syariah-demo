-- AlterTable
ALTER TABLE "FixedAsset" ADD COLUMN     "disposalNote" TEXT,
ADD COLUMN     "disposalPrice" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "disposedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "recoveredAmount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ReportSubmission" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "receiptNo" TEXT,
    "note" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReportSubmission_type_year_key" ON "ReportSubmission"("type", "year");


-- Akun: pemulihan piutang yang dihapus buku, laba/rugi pelepasan aset tetap
INSERT INTO "Account" ("id", "code", "name", "category", "normalBalance") VALUES
  ('acc_4105', '4105', 'Pendapatan Pemulihan Piutang Dihapusbukukan', 'REVENUE', 'CREDIT'),
  ('acc_4106', '4106', 'Keuntungan Pelepasan Aset Tetap', 'REVENUE', 'CREDIT'),
  ('acc_5105', '5105', 'Kerugian Pelepasan Aset Tetap', 'EXPENSE', 'DEBIT')
ON CONFLICT ("code") DO NOTHING;