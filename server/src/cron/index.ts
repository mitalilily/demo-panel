import cron, { type ScheduledTask } from "node-cron";
import logger from "../config/logger.js";

const TAG = "[CronManager]";

interface CronJob {
  name: string;
  schedule: string;
  handler: () => Promise<void>;
  timezone?: string;
}

const registry: CronJob[] = [];
const tasks: ScheduledTask[] = [];

/**
 * Register a cron job. Call this before `startAllCrons()`.
 *
 * @example
 *   registerCron({
 *     name: "invoice-generation",
 *     schedule: "0 11 1 * *",
 *     handler: async () => { ... },
 *   });
 */
export function registerCron(job: CronJob): void {
  if (!cron.validate(job.schedule)) {
    logger.error(`${TAG} Invalid cron expression for "${job.name}": ${job.schedule}`);
    return;
  }
  registry.push(job);
}

/**
 * Cron jobs call courier APIs, generate invoices and book real shipments, so by
 * default they do not run on a developer machine — local runs would hit courier
 * sandboxes on a timer and create orders nobody asked for.
 *
 * Set RUN_CRONS_IN_DEV=true to schedule them anyway. Worth doing while testing
 * bulk uploads: `bulk-order-awb-processor` is what picks a batch back up after a
 * restart kills the in-process chain.
 */
function cronsEnabled(): boolean {
  if (process.env.RUN_CRONS === "false") return false;
  if (process.env.NODE_ENV !== "development") return true;
  return process.env.RUN_CRONS_IN_DEV === "true";
}

/** Start all registered cron jobs. Call once after DB is connected. */
export function startAllCrons(): { scheduled: number; skipped: boolean } {
  if (!cronsEnabled()) {
    logger.info(
      `${TAG} Skipped in development — ${registry.length} job(s) registered but not scheduled ` +
        `(${registry.map((j) => j.name).join(", ") || "none"}). Set RUN_CRONS_IN_DEV=true to enable.`,
    );
    return { scheduled: 0, skipped: true };
  }

  for (const job of registry) {
    const task = cron.schedule(
      job.schedule,
      async () => {
        const start = Date.now();
        logger.info(`${TAG} [${job.name}] Running...`);
        try {
          await job.handler();
          logger.info(`${TAG} [${job.name}] Completed (${Date.now() - start}ms)`);
        } catch (err) {
          logger.error(`${TAG} [${job.name}] FAILED — ${(err as Error).message} (${Date.now() - start}ms)`);
        }
      },
      { timezone: job.timezone ?? "Asia/Kolkata" },
    );
    tasks.push(task);
    logger.info(`${TAG} Registered "${job.name}" — ${job.schedule}`);
  }

  return { scheduled: tasks.length, skipped: false };
}

/** Stop all running cron jobs (useful for graceful shutdown / tests). */
export function stopAllCrons(): void {
  for (const task of tasks) {
    task.stop();
  }
  tasks.length = 0;
  logger.info(`${TAG} All cron jobs stopped`);
}
