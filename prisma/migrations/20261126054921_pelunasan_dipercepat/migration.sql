-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "paidOffAt" TIMESTAMP(3),
ADD COLUMN     "paidOffRef" TEXT,
ADD COLUMN     "payoffRequestNote" TEXT,
ADD COLUMN     "payoffRequestedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PayrollBatch" ADD COLUMN     "needsRecalc" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "recalcNote" TEXT;
