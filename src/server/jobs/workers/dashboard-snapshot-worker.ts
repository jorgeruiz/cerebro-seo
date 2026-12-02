/**
 * Worker: dashboard:snapshot
 *
 * Runs on the data-collection queue. Aggregates PageMetric/QueryMetric
 * into SeoDailySnapshot/QueryDailySnapshot for the client dashboard.
 */

import { Worker } from "bullmq";
import { redisBullMQ } from "@/lib/redis";
import {
  runDashboardSnapshotProcessor,
  type DashboardSnapshotJobData,
} from "../processors/dashboard-snapshot-processor";

const worker = new Worker(
  "data-collection",
  async (job) => {
    if (job.name !== "dashboard:snapshot") return;
    const data = job.data as DashboardSnapshotJobData;
    return runDashboardSnapshotProcessor(data);
  },
  { connection: redisBullMQ, concurrency: 1 },
);

worker.on("error", (err) => {
  console.error("[dashboard-snapshot-worker] Error:", err);
});

export { worker as dashboardSnapshotWorker };
