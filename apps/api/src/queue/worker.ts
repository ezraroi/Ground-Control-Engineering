// apps/api/src/queue/worker.ts
// Scan Worker - evaluates a single service per job

import { Worker, Job } from 'bullmq';
import type { PrismaClient } from '../db/prisma.js';
import type { ScanJobData } from './producer.js';
import { enqueueBulkServiceScans } from './producer.js';
import type { GroundControlConfig } from '../config/loader.js';
import type { ServiceIdentity } from '../domain/entities/service.js';
import type { EvaluationSnapshot, RulepackResult } from '../domain/interfaces/snapshot.js';
import { deriveServiceReadiness } from '../domain/readiness.js';
import { getRedisConnectionOptions } from './connection.js';
import { createEngine } from '../engine/bootstrap.js';
import { ServiceDirectory } from '../catalog/directory/service-directory.js';
import type { ScanRepository } from '../db/repositories/scan-repository.js';
import { VitalityHistoryService } from '../enrichment/vitality-history.js';
import { createLogger } from '../lib/logger.js';
import { scanDuration, scanOutcome } from '../lib/metrics.js';

const logger = createLogger('scan-worker');

const QUEUE_NAME = 'ground-control-scans';

/**
 * V3: Enrich snapshot with lastPassedAt for CIRCUIT rulepacks
 * 
 * SCAN-CADENCE INDEPENDENCE:
 * By storing a timestamp (not a scan count), the derived CircuitState is
 * independent of how frequently we scan. The same real-world situation
 * produces the same CircuitState regardless of scan frequency.
 * 
 * This is scan-time truth computation:
 * - Queries historical scans to find lastPassedAt timestamp
 * - Updates each CIRCUIT rulepack's badge with lastPassedAt
 * - CircuitState is derived at view-time from (now - lastPassedAt) using hour-based thresholds
 */
async function enrichWithLastPassedAt(
  db: PrismaClient,
  config: GroundControlConfig,
  serviceId: string,
  snapshot: EvaluationSnapshot
): Promise<EvaluationSnapshot> {
  // Extract CIRCUIT rulepack IDs from current snapshot
  const circuitRulepackIds = snapshot.rulepackResults
    .filter(r => r.badge.achievementType === 'CIRCUIT')
    .map(r => r.rulepackId);

  if (circuitRulepackIds.length === 0) {
    logger.debug({ serviceId }, 'No CIRCUIT rulepacks, skipping vitality enrichment');
    return snapshot;
  }

  // Find lastPassedAt timestamps from history
  const vitalityService = new VitalityHistoryService(db);
  const lastPassedResults = await vitalityService.findLastPassedAt(
    serviceId,
    circuitRulepackIds,
    config.engineConfig.vitalityLookbackScans,
    snapshot
  );

  // Update rulepack results with lastPassedAt
  const enrichedRulepackResults: RulepackResult[] = snapshot.rulepackResults.map(result => {
    const lastPassedResult = lastPassedResults.get(result.rulepackId);
    
    if (lastPassedResult) {
      return {
        ...result,
        badge: {
          ...result.badge,
          lastPassedAt: lastPassedResult.lastPassedAt,
        },
      };
    }
    
    return result;
  });

  logger.debug(
    { serviceId, circuitCount: circuitRulepackIds.length },
    'Enriched snapshot with lastPassedAt'
  );

  return {
    ...snapshot,
    rulepackResults: enrichedRulepackResults,
  };
}

/**
 * Dependencies required by the worker
 */
export interface WorkerDependencies {
  db: PrismaClient;
  config: GroundControlConfig;
  serviceDirectory: ServiceDirectory;
  scanRepository: ScanRepository;
}

let workerDeps: WorkerDependencies | null = null;

/**
 * Map ServiceDirectory identity to domain ServiceIdentity
 * 
 * Constructs repoUrl from serviceMetadata.projectPath + GITLAB_URL
 * Exported for unit testing
 */
export function mapToServiceIdentity(s: Awaited<ReturnType<ServiceDirectory['getService']>>): ServiceIdentity | null {
  if (!s) return null;

  // Construct repoUrl from serviceMetadata.projectPath
  let repoUrl: string | undefined;
  const projectPath = s.serviceMetadata?.projectPath;
  if (projectPath) {
    const gitlabUrl = process.env.GITLAB_URL?.replace(/\/$/, '');
    if (gitlabUrl) {
      repoUrl = `${gitlabUrl}/${projectPath}`;
    }
  }

  // Extract cluster from serviceMetadata
  const cluster = s.serviceMetadata?.k8sCluster;

  return {
    id: s.id,
    displayName: s.displayName,
    teamId: s.ownerTeamId,
    groupId: s.ownerGroupId ?? undefined,
    repoUrl,
    lifecycle: s.lifecycle ?? undefined,
    cluster,
    serviceMetadata: s.serviceMetadata ?? undefined,
  };
}

/**
 * Handle scheduled fan-out trigger (no serviceId).
 * Resolves all org services and enqueues individual jobs for parallel processing.
 */
async function handleScheduledFanOut(jobId: string): Promise<void> {
  if (!workerDeps) {
    throw new Error('Worker dependencies not initialized');
  }

  const { serviceDirectory } = workerDeps;
  const allServices = await serviceDirectory.listServices({ limit: 10000 });
  const serviceIds = allServices.map(s => s.id);

  await enqueueBulkServiceScans(serviceIds);

  logger.info({ jobId, serviceCount: serviceIds.length }, 'Scheduled fan-out: enqueued individual service jobs');
}

/**
 * Evaluate a single service: collect, evaluate, enrich, persist.
 */
async function evaluateService(jobId: string, serviceId: string): Promise<void> {
  if (!workerDeps) {
    throw new Error('Worker dependencies not initialized');
  }

  const { db, config, serviceDirectory } = workerDeps;
  const startTime = Date.now();

  try {
    // Fetch fresh service identity from catalog
    const service = await serviceDirectory.getService(serviceId);
    const identity = mapToServiceIdentity(service);
    if (!identity) {
      throw new Error(`Service not found: ${serviceId}`);
    }

    logger.debug({ jobId, serviceId }, 'Evaluating service');

    // Create engine and run evaluation
    const { orchestrator } = createEngine(config);
    const baseSnapshot = await orchestrator.evaluate(identity);

    // V3: Find lastPassedAt timestamps for CIRCUIT rulepacks
    const snapshot = await enrichWithLastPassedAt(db, config, serviceId, baseSnapshot);

    // Derive service-level readiness from pillar states (pure function)
    const readinessStatus = deriveServiceReadiness(snapshot.pillarReadiness);

    // Persist Scan (immutable history)
    const savedScan = await workerDeps.scanRepository.create({
      serviceId: identity.id,
      serviceDisplayName: identity.displayName,
      teamIdAtScan: identity.teamId,
      groupIdAtScan: identity.groupId,
      isActiveAtScan: true,
      globalScore: snapshot.globalScore,
      pillarScores: snapshot.pillarScores,
      readinessStatus,
      coreCount: snapshot.coreCount,
      circuitCount: snapshot.circuitCount,
      riskLevel: snapshot.riskLevel,
      isClosestWin: snapshot.isClosestWin,
      failingRequiredCount: snapshot.failingRequiredCount,
      data: snapshot,
    });

    // Upsert ServiceState (current truth — read by aggregators)
    const stateFields = {
      readinessStatus,
      pillarReadiness: snapshot.pillarReadiness,
      pillarScores: snapshot.pillarScores,
      globalScore: snapshot.globalScore,
      signalCoveragePct: snapshot.signalCoveragePct,
      blockedRulepackIds: snapshot.blockedRulepackIds,
      coreCount: snapshot.coreCount,
      circuitCount: snapshot.circuitCount,
      riskLevel: snapshot.riskLevel,
      isClosestWin: snapshot.isClosestWin,
      failingRequiredCount: snapshot.failingRequiredCount,
      lastEvaluatedAt: new Date(),
      latestScanId: savedScan.id,
      teamId: identity.teamId,
      groupId: identity.groupId,
    };

    await db.serviceState.upsert({
      where: { serviceId: identity.id },
      create: { serviceId: identity.id, ...stateFields },
      update: stateFields,
    });

    // Record per-service metrics
    const duration = Date.now() - startTime;
    scanDuration.record(duration);
    scanOutcome.add(1, { status: 'completed' });

    logger.debug({ jobId, serviceId }, 'Service evaluation saved');
  } catch (error) {
    // Record failure metrics
    const duration = Date.now() - startTime;
    scanDuration.record(duration);
    scanOutcome.add(1, { status: 'failed' });

    logger.error({ error, jobId, serviceId }, 'Service evaluation failed');
    throw error; // Re-throw for BullMQ retry
  }
}

/**
 * Process a scan job.
 *
 * Two paths:
 * - Fan-out trigger (no serviceId): resolve all services, enqueue individual jobs
 * - Service evaluation (serviceId present): evaluate a single service
 */
async function processScanJob(job: Job<ScanJobData>): Promise<void> {
  if (!workerDeps) {
    throw new Error('Worker dependencies not initialized');
  }

  const { serviceId } = job.data;
  const jobId = job.id ?? 'unknown';

  if (!serviceId) {
    // Scheduled fan-out: resolve services and enqueue individual jobs
    await handleScheduledFanOut(jobId);
    return;
  }

  // Single-service evaluation (the hot path)
  await evaluateService(jobId, serviceId);
}

let worker: Worker<ScanJobData> | null = null;

/**
 * Start the scan worker
 */
export function startScanWorker(deps: WorkerDependencies): Worker<ScanJobData> {
  if (worker) {
    return worker;
  }

  // Store dependencies for job processing
  workerDeps = deps;
  
  const concurrency = parseInt(process.env.WORKER_CONCURRENCY ?? '3', 10);
  
  worker = new Worker(QUEUE_NAME, processScanJob, {
    connection: getRedisConnectionOptions(),
    concurrency,
  });
  
  logger.info({ concurrency }, 'Worker concurrency configured');
  
  worker.on('completed', (job) => {
    logger.debug({ jobId: job.id }, 'Job completed');
  });
  
  worker.on('failed', (job, error) => {
    logger.error({ jobId: job?.id, error }, 'Job failed');
  });
  
  logger.info('Scan worker started');
  
  return worker;
}

/**
 * Stop the scan worker
 */
export async function stopScanWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
    workerDeps = null;
    logger.info('Scan worker stopped');
  }
}
