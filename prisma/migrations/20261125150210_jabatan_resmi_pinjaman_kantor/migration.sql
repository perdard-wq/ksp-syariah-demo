-- CreateTable
CREATE TABLE "OfficeLoan" (
    "id" TEXT NOT NULL,
    "loanNumber" TEXT NOT NULL,
    "officeUnit" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "responsibleName" TEXT NOT NULL,
    "responsiblePhone" TEXT,
    "principalAmount" INTEGER NOT NULL,
    "remainingAmount" INTEGER NOT NULL,
    "tenorMonths" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'DIAJUKAN',
    "notes" TEXT,
    "rejectionReason" TEXT,
    "transferRef" TEXT,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "disbursedById" TEXT,
    "disbursedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),

    CONSTRAINT "OfficeLoan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeLoanPayment" (
    "id" TEXT NOT NULL,
    "officeLoanId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "recordedById" TEXT,

    CONSTRAINT "OfficeLoanPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OfficeLoan_loanNumber_key" ON "OfficeLoan"("loanNumber");

-- AddForeignKey
ALTER TABLE "OfficeLoanPayment" ADD CONSTRAINT "OfficeLoanPayment_officeLoanId_fkey" FOREIGN KEY ("officeLoanId") REFERENCES "OfficeLoan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- 1. Jabatan resmi & simpanan wajib (ketentuan Bendahara, 25-11-2026)
-- =====================================================================
INSERT INTO "PositionGrade" ("code", "name", "mandatorySaving", "sortOrder", "isActive") VALUES
  ('KOORDINATOR', 'Koordinator / Kepala Bagian / Kepala Kantor',           250000, 1, true),
  ('FUNGSIONAL_MADYA',  'Fungsional Madya / Subkoordinator',            200000, 2, true),
  ('KETUA_TIM',      'Ketua Tim',                           150000, 3, true),
  ('AT',             'Anggota Tim / Anggota Umum',                         125000, 4, true)
ON CONFLICT ("code") DO UPDATE
  SET "name" = EXCLUDED."name", "mandatorySaving" = EXCLUDED."mandatorySaving",
      "sortOrder" = EXCLUDED."sortOrder", "isActive" = true;

-- Pindahkan pegawai dari jabatan CONTOH lama ke jabatan resmi
UPDATE "Member" SET "positionCode" = CASE "positionCode"
    WHEN 'PIMPINAN'    THEN 'KOORDINATOR'
    WHEN 'FUNGSIONAL'  THEN 'FUNGSIONAL_MADYA'
    WHEN 'PELAKSANA'   THEN 'AT'
    WHEN 'OUTSOURCING' THEN 'AT'
  END
WHERE "positionCode" IN ('PIMPINAN', 'FUNGSIONAL', 'PELAKSANA', 'OUTSOURCING');

-- Pegawai tanpa jabatan dianggap anggota umum (AT)
UPDATE "Member" SET "positionCode" = 'AT' WHERE "positionCode" IS NULL AND "status" <> 'INACTIVE';

DELETE FROM "PositionGrade" WHERE "code" IN ('PIMPINAN', 'FUNGSIONAL', 'PELAKSANA', 'OUTSOURCING');

UPDATE "CooperativeSetting" SET "value" = '125000', "updatedAt" = CURRENT_TIMESTAMP,
  "label" = 'Simpanan Wajib Default (Rp) — anggota umum / bila jabatan belum diisi'
WHERE "key" = 'defaultMandatorySaving';

-- =====================================================================
-- 2. Pinjaman Kantor
-- =====================================================================
INSERT INTO "Account" ("id", "code", "name", "category", "normalBalance") VALUES
  ('acc_1203', '1203', 'Piutang Pinjaman Kantor', 'ASSET', 'DEBIT')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "CooperativeSetting" ("key", "value", "label", "description", "category", "valueType", "updatedAt") VALUES
  ('maxOfficeTenorMonths', '12', 'Jangka Waktu Maksimal Pinjaman Kantor (Bulan)',
   'Pinjaman kantor wajib lunas paling lambat sekian bulan sejak dicairkan. Tanpa biaya admin, dibayar bebas (nominal sukarela).',
   'PINJAMAN_KANTOR', 'NUMBER', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
