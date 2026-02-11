// apps/api/src/queue/scheduler.ts
// Simple scheduler - registers repeatable org-wide scans using BullMQ

import { getScanQueue } from './producer.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('scheduler');

export interface SchedulerConfig {
  /** Enable/disable the scheduler */
  enabled: boolean;
  /** Cron expression for scheduled scans (default: "0 6,18 * * *" = 6 AM and 6 PM UTC) */
  cronExpression: string;
}

const SCHEDULED_JOB_NAME = 'scheduled-org-scan';

/**
 * Start the scheduler - registers repeatable org-wide scans
 * 
 * Uses BullMQ's native repeatable jobs feature:
 * - Jobs survive server restarts (persisted in Redis)
 * - Fixed jobId prevents duplicate registrations
 * - Clean integration with existing worker
 */
export async function startScheduler(config: SchedulerConfig): Promise<void> {
  if (!config.enabled) {
    logger.info('Scheduler disabled');
    return;
  }

  const queue = getScanQueue();

  // Remove any existing repeatable job (clean slate on restart)
  const existingJobs = await queue.getRepeatableJobs();
  for (const job of existingJobs) {
    if (job.name === SCHEDULED_JOB_NAME) {
      await queue.removeRepeatableByKey(job.key);
      logger.debug({ key: job.key }, 'Removed existing scheduled job');
    }
  }

  // Register the repeatable org-wide scan fan-out trigger.
  // No serviceId = worker resolves all services and enqueues individual jobs.
  await queue.add(
    SCHEDULED_JOB_NAME,
    {
      createdAt: new Date().toISOString(),
      scheduled: true,
    },
    {
      repeat: {
        pattern: config.cronExpression,
      },
      jobId: SCHEDULED_JOB_NAME, // Prevents duplicate registrations
    }
  );

  logger.info({ cron: config.cronExpression }, 'Scheduled org-wide scans registered');
}

/**
 * Stop the scheduler
 * 
 * NOTE: We intentionally do NOT remove repeatable jobs from Redis on shutdown.
 * The repeatable job is a shared resource across all instances. Removing it
 * during a rolling deploy would break scheduling until another instance restarts.
 * 
 * The job registration is idempotent (same jobId = same job), so new instances
 * with updated cron config will naturally replace the old config.
 */
export async function stopScheduler(): Promise<void> {
  // Nothing to do - repeatable jobs persist in Redis across instance restarts
  logger.info('Scheduler stopped (repeatable jobs remain in Redis)');
}
