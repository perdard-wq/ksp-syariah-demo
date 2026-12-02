-- CreateTable
CREATE TABLE "ShuArrearBatch" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "ratDecisionNo" TEXT NOT NULL,
    "ratDecisionDate" TIMESTAMP(3) NOT NULL,
    "sourceAccount" TEXT NOT NULL,
    "claimDeadline" TIMESTAMP(3),
    "total" INTEGER NOT NULL,
    "journalEntryId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShuArrearBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShuArrear" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "memberId" TEXT,
    "memberRef" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BELUM',
    "paidAt" TIMESTAMP(3),
    "paidMethod" TEXT,
    "paidRef" TEXT,
    "transferredTo" TEXT,
    "transferDecisionNo" TEXT,

    CONSTRAINT "ShuArrear_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShuArrearBatch_year_key" ON "ShuArrearBatch"("year");

-- CreateIndex
CREATE INDEX "ShuArrear_memberId_idx" ON "ShuArrear"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ShuArrear_batchId_memberRef_key" ON "ShuArrear"("batchId", "memberRef");

-- AddForeignKey
ALTER TABLE "ShuArrear" ADD CONSTRAINT "ShuArrear_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ShuArrearBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShuArrear" ADD CONSTRAINT "ShuArrear_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

