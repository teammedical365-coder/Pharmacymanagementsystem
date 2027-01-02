import crypto from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { WebsiteSyncConfig } from "../models/WebsiteSyncConfig.js";
import {
  ensureWebsiteSyncIndexesOnce,
  executeClaimedSchedulerRun,
} from "./website-sync.service.js";

const POLL_INTERVAL_MS = 60_000;
const LOCK_LEASE_MS = 10 * 60 * 1000;

let schedulerTimer: NodeJS.Timeout | null = null;
let tickInProgress = false;

export async function runDueWebsiteSyncJobsOnce(): Promise<number> {
  if (tickInProgress) {
    return 0;
  }
  tickInProgress = true;
  let processed = 0;

  try {
    await ensureWebsiteSyncIndexesOnce();
    if (mongoose.connection.readyState !== 1) {
      await connectDB();
    }

    const now = new Date();
    const dueCandidates = await WebsiteSyncConfig.find({
      enabled: true,
      autoSyncEnabled: true,
      nextRunAt: { $ne: null, $lte: now },
      $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }],
    })
      .select("_id")
      .sort({ nextRunAt: 1 })
      .limit(20)
      .lean();

    for (const candidate of dueCandidates) {
      try {
        const claimNow = new Date();
        const runId = crypto.randomUUID();
        const leaseUntil = new Date(claimNow.getTime() + LOCK_LEASE_MS);

        const claimed = await WebsiteSyncConfig.findOneAndUpdate(
          {
            _id: candidate._id,
            enabled: true,
            autoSyncEnabled: true,
            nextRunAt: { $ne: null, $lte: claimNow },
            $or: [{ lockUntil: null }, { lockUntil: { $lt: claimNow } }],
          },
          {
            $set: {
              lockUntil: leaseUntil,
              activeRunId: runId,
              lastRunId: runId,
              lastRunStatus: "running",
            },
          },
          { new: true }
        ).select("+secretKeyEncrypted");

        if (!claimed) {
          continue;
        }

        processed += 1;
        await executeClaimedSchedulerRun(claimed, runId);
      } catch (err) {
        console.error(
          `[website-sync-scheduler] Failed processing candidate ${candidate._id.toString()}:`,
          err
        );
      }
    }
  } catch (err) {
    console.error("[website-sync-scheduler] Poll tick failed:", err);
  } finally {
    tickInProgress = false;
  }

  return processed;
}

export function startWebsiteSyncScheduler(): void {
  if (schedulerTimer) {
    return;
  }
  schedulerTimer = setInterval(() => {
    void runDueWebsiteSyncJobsOnce();
  }, POLL_INTERVAL_MS);

  if (typeof schedulerTimer.unref === "function") {
    schedulerTimer.unref();
  }
  console.log("[website-sync-scheduler] In-process auto-scheduler started (60s interval)");
}

export function stopWebsiteSyncScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
    console.log("[website-sync-scheduler] Stopped cleanly");
  }
}
