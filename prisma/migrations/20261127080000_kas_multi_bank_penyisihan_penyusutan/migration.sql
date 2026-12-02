-- AlterTable
ALTER TABLE "ActivityDocument" ADD COLUMN     "cashTransactionId" TEXT;

-- AlterTable
ALTER TABLE "CashTransaction" ADD COLUMN     "cashAccountCode" TEXT NOT NULL DEFAULT '1101';

-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "writtenOffAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "writtenOffAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CashAccount" (
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "bankName" TEXT,
    "accountNumber" TEXT,
    "isSyariah" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashAccount_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "BankReconciliation" (
    "id" TEXT NOT NULL,
    "cashAccountCode" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "statementBalance" INTEGER NOT NULL,
    "ledgerBalance" INTEGER NOT NULL,
    "difference" INTEGER NOT NULL,
    "note" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankReconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAsset" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL,
    "cost" INTEGER NOT NULL,
    "residualValue" INTEGER NOT NULL DEFAULT 0,
    "usefulLifeMonths" INTEGER NOT NULL,
    "cashTransactionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AKTIF',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FixedAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAssetDepreciation" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "journalEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FixedAssetDepreciation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookLock" (
    "period" TEXT NOT NULL,
    "lockedById" TEXT NOT NULL,
    "lockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "BookLock_pkey" PRIMARY KEY ("period")
);

-- CreateIndex
CREATE UNIQUE INDEX "BankReconciliation_cashAccountCode_period_key" ON "BankReconciliation"("cashAccountCode", "period");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAsset_cashTransactionId_key" ON "FixedAsset"("cashTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetDepreciation_assetId_period_key" ON "FixedAssetDepreciation"("assetId", "period");

-- AddForeignKey
ALTER TABLE "BankReconciliation" ADD CONSTRAINT "BankReconciliation_cashAccountCode_fkey" FOREIGN KEY ("cashAccountCode") REFERENCES "CashAccount"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetDepreciation" ADD CONSTRAINT "FixedAssetDepreciation_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "FixedAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ===== Data =====
-- Akun baru: kontra-aset penyisihan & akumulasi penyusutan (saldo normal KREDIT), dana non-halal, beban
INSERT INTO "Account" ("id", "code", "name", "category", "normalBalance") VALUES
  ('acc_1209', '1209', 'Penyisihan Piutang Tak Tertagih', 'ASSET', 'CREDIT'),
  ('acc_1302', '1302', 'Akumulasi Penyusutan Aset Tetap', 'ASSET', 'CREDIT'),
  ('acc_2108', '2108', 'Dana Kebajikan - Penerimaan Non-Halal', 'LIABILITY', 'CREDIT'),
  ('acc_5103', '5103', 'Beban Penyisihan Piutang', 'EXPENSE', 'DEBIT'),
  ('acc_5104', '5104', 'Beban Penyusutan Aset Tetap', 'EXPENSE', 'DEBIT')
ON CONFLICT ("code") DO NOTHING;

-- 4102 hanya untuk bagi hasil bank SYARIAH & pendapatan halal lain; bunga bank konvensional -> 2108
UPDATE "Account" SET "name" = 'Pendapatan Bagi Hasil Bank Syariah / Lain-lain' WHERE "code" = '4102';

-- Rekening utama (akun 1101 yang sudah dipakai selama ini)
INSERT INTO "CashAccount" ("code", "label", "kind", "isSyariah", "isDefault", "isActive")
VALUES ('1101', 'Kas & Bank Utama', 'BANK', true, true, true)
ON CONFLICT ("code") DO NOTHING;

-- Parameter penyisihan piutang (berbasis risiko kredit / umur tunggakan) & kategori usaha koperasi
INSERT INTO "CooperativeSetting" ("key", "value", "label", "description", "category", "valueType", "updatedAt") VALUES
  ('penyisihanLancarPercent', '1', 'Penyisihan Pinjaman Lancar (%)', 'Persentase penyisihan atas sisa pinjaman tanpa tunggakan.', 'PENYISIHAN', 'PERCENT', CURRENT_TIMESTAMP),
  ('penyisihanDpkPercent', '5', 'Penyisihan Dalam Perhatian Khusus (%)', 'Tunggakan 1-90 hari.', 'PENYISIHAN', 'PERCENT', CURRENT_TIMESTAMP),
  ('penyisihanKurangLancarPercent', '15', 'Penyisihan Kurang Lancar (%)', 'Tunggakan 91-120 hari.', 'PENYISIHAN', 'PERCENT', CURRENT_TIMESTAMP),
  ('penyisihanDiragukanPercent', '50', 'Penyisihan Diragukan (%)', 'Tunggakan 121-180 hari.', 'PENYISIHAN', 'PERCENT', CURRENT_TIMESTAMP),
  ('penyisihanMacetPercent', '100', 'Penyisihan Macet (%)', 'Tunggakan lebih dari 180 hari.', 'PENYISIHAN', 'PERCENT', CURRENT_TIMESTAMP),
  ('kategoriUsahaKoperasi', '1', 'Kategori Usaha Koperasi (KUK 1-4)', 'KUK 1-2: laporan semester (20 Juli) & tahunan (30 April). KUK 3-4: laporan triwulan (20 April, 20 Juli, 20 Oktober) & tahunan. Permenkop UKM 2/2024.', 'UMUM', 'NUMBER', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;