-- CreateTable
CREATE TABLE "VoluntarySavingRequest" (
    "id" TEXT NOT NULL,
    "docNumber" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "requestType" TEXT NOT NULL,
    "monthlyAmount" INTEGER NOT NULL,
    "previousAmount" INTEGER NOT NULL,
    "effectivePeriod" TEXT NOT NULL,
    "statementText" TEXT NOT NULL,
    "memberSignature" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL,
    "submittedById" TEXT,
    "contentHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DIAJUKAN',
    "reviewedById" TEXT,
    "reviewerName" TEXT,
    "reviewerSignature" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,

    CONSTRAINT "VoluntarySavingRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityDocument" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "activityDate" TIMESTAMP(3) NOT NULL,
    "description" TEXT,
    "relatedRef" TEXT,
    "uploadedById" TEXT NOT NULL,
    "uploaderName" TEXT NOT NULL,
    "uploaderRole" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityFile" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,

    CONSTRAINT "ActivityFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VoluntarySavingRequest_docNumber_key" ON "VoluntarySavingRequest"("docNumber");

-- CreateIndex
CREATE INDEX "VoluntarySavingRequest_memberId_status_idx" ON "VoluntarySavingRequest"("memberId", "status");

-- CreateIndex
CREATE INDEX "ActivityDocument_activityDate_idx" ON "ActivityDocument"("activityDate");

-- AddForeignKey
ALTER TABLE "VoluntarySavingRequest" ADD CONSTRAINT "VoluntarySavingRequest_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityFile" ADD CONSTRAINT "ActivityFile_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ActivityDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
