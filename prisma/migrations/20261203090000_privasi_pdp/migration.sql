-- AlterTable
ALTER TABLE "User" ADD COLUMN     "privacyAckAt" TIMESTAMP(3),
ADD COLUMN     "privacyNoticeVersion" TEXT;
