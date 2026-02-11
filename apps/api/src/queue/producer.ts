// apps/api/src/queue/producer.ts
// Scan Producer - enqueues per-service evaluation jobs

import { Queue } from 'bullmq';
import { getRedisConnectionOptions } from './connection.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('scan-producer');

export interface ScanJobData {
  serviceId?: string;  // Present for evaluation, absent for scheduler fan-out trigger
  createdAt: string;
  /** True if this job was created by the scheduler (not API) */
  scheduled?: boolean;
}

const QUEUE_NAME = 'ground-control-scans';

let queue: Queue<ScanJobData> | null = null;

export function getScanQueue(): Queue<ScanJobData> {
  if (!queue) {
    queue = new Queue(QUEUE_NAME, {
      connection: getRedisConnectionOptions(),
      defaultJobOptions: {
        // Retry config optimized for GitLab API 429 rate limit recovery
        // Timing: 1 min, 2 min, 4 min (exponential with 60s base)
        attempts: 4, // 1 initial + 3 retries
        backoff: {
          type: 'exponential',
          delay: 60000, // 60 seconds base delay
        },
        // Queue is a trigger mechanism only - DB is source of truth for scan results
        removeOnComplete: true,
        removeOnFail: true,
      },
    });
  }
  
  return queue;
}

/**
 * Enqueue a single scan job (used by scheduler fan-out trigger)
 */
export async function enqueueScan(data: Omit<ScanJobData, 'createdAt'>): Promise<string> {
  const queue = getScanQueue();
  
  const jobData: ScanJobData = {
    ...data,
    createdAt: new Date().toISOString(),
  };
  
  const job = await queue.add('scan', jobData);
  
  logger.info({ jobId: job.id, serviceId: data.serviceId }, 'Enqueued scan job');
  
  return job.id!;
}

/**
 * Enqueue individual scan jobs for each service in a single Redis round-trip.
 * Each service becomes its own BullMQ job, enabling parallel evaluation across workers.
 */
export async function enqueueBulkServiceScans(serviceIds: string[]): Promise<void> {
  if (serviceIds.length === 0) {
    logger.warn('No services to enqueue');
    return;
  }

  const queue = getScanQueue();
  const now = new Date().toISOString();

  const jobs = serviceIds.map(serviceId => ({
    name: 'scan',
    data: { serviceId, createdAt: now } satisfies ScanJobData,
  }));

  await queue.addBulk(jobs);

  logger.info({ count: serviceIds.length }, 'Enqueued bulk service scans');
}

/**
 * Close the queue connection
 */
export async function closeScanQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}
