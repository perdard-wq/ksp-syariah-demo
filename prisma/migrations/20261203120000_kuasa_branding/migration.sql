-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "approvedOnBehalf" TEXT,
ADD COLUMN     "disbursedOnBehalf" TEXT,
ADD COLUMN     "verifiedOnBehalf" TEXT;

-- AlterTable
ALTER TABLE "OfficeLoan" ADD COLUMN     "approvedOnBehalf" TEXT,
ADD COLUMN     "disbursedOnBehalf" TEXT;

-- CreateTable
CREATE TABLE "ApprovalDelegation" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'MENUNGGU',
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "revokedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovalDelegation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalDelegation_number_key" ON "ApprovalDelegation"("number");

-- CreateIndex
CREATE INDEX "ApprovalDelegation_toUserId_status_idx" ON "ApprovalDelegation"("toUserId", "status");

-- CreateIndex
CREATE INDEX "ApprovalDelegation_fromUserId_status_idx" ON "ApprovalDelegation"("fromUserId", "status");

-- AddForeignKey
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
