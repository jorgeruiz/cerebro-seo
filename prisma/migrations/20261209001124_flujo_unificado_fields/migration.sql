-- AlterTable
ALTER TABLE "MonthlyPlan" ADD COLUMN     "finalReportSentAt" TIMESTAMP(3),
ADD COLUMN     "preliminaryReportAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PlanTask" ADD COLUMN     "appliedChanges" JSONB,
ADD COLUMN     "approvalClass" TEXT,
ADD COLUMN     "approvalReason" TEXT,
ADD COLUMN     "changeApprovalChangeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "changeApprovalNotionId" TEXT,
ADD COLUMN     "changeApprovalNotionUrl" TEXT,
ADD COLUMN     "changeApprovalStatus" TEXT DEFAULT 'none',
ADD COLUMN     "changeApprovedAt" TIMESTAMP(3),
ADD COLUMN     "changeApprovedBy" TEXT,
ADD COLUMN     "notionClosedAt" TIMESTAMP(3),
ADD COLUMN     "notionClosedStatus" TEXT,
ADD COLUMN     "proposedChange" JSONB;
