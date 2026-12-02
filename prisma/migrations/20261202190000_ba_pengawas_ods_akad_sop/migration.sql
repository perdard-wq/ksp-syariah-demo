-- AlterTable
ALTER TABLE "ReportSubmission" ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'ODS_MANDIRI',
ADD COLUMN     "decisionId" TEXT;

-- AlterTable
ALTER TABLE "ShuArrearBatch" ADD COLUMN     "approvalStatus" TEXT NOT NULL DEFAULT 'DISETUJUI',
ADD COLUMN     "basisType" TEXT NOT NULL DEFAULT 'RAT',
ADD COLUMN     "documentFile" TEXT,
ADD COLUMN     "documentName" TEXT,
ADD COLUMN     "supervisorApprovedAt" TIMESTAMP(3),
ADD COLUMN     "supervisorApprovedById" TEXT,
ADD COLUMN     "supervisorNote" TEXT;

-- CreateTable
CREATE TABLE "OdsDecision" (
    "id" TEXT NOT NULL,
    "decidedByRole" TEXT NOT NULL,
    "decidedByName" TEXT NOT NULL,
    "decisionNo" TEXT NOT NULL,
    "decisionDate" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OdsDecision_pkey" PRIMARY KEY ("id")
);


-- Akad pembiayaan mengikuti Contoh kebijakan simpan pinjam (referensi) Pasal 4 & 6: koperasi membelikan barang, jasa 5% dibayar sekali.
UPDATE "Account" SET "name" = 'Piutang Pembiayaan Barang' WHERE "code" = '1202';
UPDATE "Account" SET "name" = 'Margin Tangguhan (skema lama, data impor)' WHERE "code" = '2102';
UPDATE "Account" SET "name" = 'Pendapatan Margin (skema lama, data impor)' WHERE "code" = '4101';

-- Identitas untuk pelaporan ODS Mandiri
INSERT INTO "CooperativeSetting" ("key","value","label","description","category","valueType","updatedAt")
VALUES ('nomorIndukKoperasi','','Nomor Induk Koperasi (NIK)','Nomor Induk Koperasi dari Kemenkop, kunci akun ODS Mandiri','UMUM','TEXT',CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;