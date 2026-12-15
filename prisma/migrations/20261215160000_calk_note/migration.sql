-- Penyesuaian narasi CALK oleh pengurus
CREATE TABLE "CalkNote" (
    "id" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CalkNote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CalkNote_periodKey_section_key" ON "CalkNote"("periodKey", "section");
