-- AlterTable
ALTER TABLE "CashTransaction" ADD COLUMN     "referenceNo" TEXT,
ADD COLUMN     "reversalOfId" TEXT,
ADD COLUMN     "reversalReason" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SavingTransaction" ADD COLUMN     "reversalOfId" TEXT,
ADD COLUMN     "reversalReason" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ShuDistribution" ADD COLUMN     "ratDecisionDate" TIMESTAMP(3),
ADD COLUMN     "ratDecisionNo" TEXT;

-- AlterTable
ALTER TABLE "ShuMemberShare" ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "paidMethod" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "CashTransaction_reversalOfId_key" ON "CashTransaction"("reversalOfId");

-- CreateIndex
CREATE UNIQUE INDEX "SavingTransaction_reversalOfId_key" ON "SavingTransaction"("reversalOfId");


-- Akun Aset Tetap (pembelian peralatan bukan beban)
INSERT INTO "Account" ("id", "code", "name", "category", "normalBalance") VALUES
  ('acc_1301', '1301', 'Aset Tetap / Peralatan Kantor', 'ASSET', 'DEBIT')
ON CONFLICT ("code") DO NOTHING;
