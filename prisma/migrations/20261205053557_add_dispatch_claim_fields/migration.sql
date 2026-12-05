-- AlterTable
ALTER TABLE "PlanTask" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "claimExpiresAt" TIMESTAMP(3),
ADD COLUMN     "claimedAt" TIMESTAMP(3),
ADD COLUMN     "claimedBy" TEXT,
ADD COLUMN     "dispatchedAt" TIMESTAMP(3),
ADD COLUMN     "lastNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "notionTaskId" TEXT,
ADD COLUMN     "notionTaskUrl" TEXT,
ADD COLUMN     "waitingReason" TEXT;

-- CreateIndex
CREATE INDEX "PlanTask_status_approvedAt_idx" ON "PlanTask"("status", "approvedAt");
