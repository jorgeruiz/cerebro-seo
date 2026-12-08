-- AlterTable
ALTER TABLE "PlanTask" ADD COLUMN     "previousAssignee" TEXT,
ADD COLUMN     "reassignedAt" TIMESTAMP(3),
ADD COLUMN     "reassignedBy" TEXT;
