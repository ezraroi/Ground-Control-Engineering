// apps/api/src/db/repositories/scan-repository.ts
// Scan persistence layer — owns all scan writes and single-service reads.
// Encapsulates isActiveAtScan filtering as part of its read contract.

import type { PrismaClient } from '../prisma.js';
import type { EvaluationSnapshot } from '../../domain/interfaces/snapshot.js';

export interface CreateScanInput {
  serviceId: string;
  serviceDisplayName: string;
  teamIdAtScan?: string;
  groupIdAtScan?: string;
  isActiveAtScan?: boolean;
  globalScore: number;
  pillarScores: Record<string, number>;
  readinessStatus: string;
  data: EvaluationSnapshot;
  // V2: Achievement metrics
  coreCount?: number;
  circuitCount?: number;
  riskLevel?: string;
  // V2: Closest win metrics (pre-computed)
  isClosestWin?: boolean;
  failingRequiredCount?: number;
}

/**
 * ScanRepository — Persistence layer for scan snapshots.
 *
 * Per Component Contracts (SnapshotRepository):
 * - Write EvaluationSnapshot atomically per scan completion
 * - Fetch latest snapshot per service
 * - Fetch time-series history
 *
 * All read methods filter isActiveAtScan: true (domain invariant).
 */
export class ScanRepository {
  constructor(private readonly db: PrismaClient) {}

  /**
   * Build Prisma create data from input (for use in batch transactions).
   * Keeps the data shape owned by the repository.
   */
  buildCreateData(input: CreateScanInput) {
    return {
      serviceId: input.serviceId,
      serviceDisplayName: input.serviceDisplayName,
      teamIdAtScan: input.teamIdAtScan,
      groupIdAtScan: input.groupIdAtScan,
      isActiveAtScan: input.isActiveAtScan,
      globalScore: input.globalScore,
      pillarScores: input.pillarScores,
      readinessStatus: input.readinessStatus,
      coreCount: input.coreCount,
      circuitCount: input.circuitCount,
      riskLevel: input.riskLevel,
      isClosestWin: input.isClosestWin ?? false,
      failingRequiredCount: input.failingRequiredCount ?? 0,
      data: input.data as object,
    };
  }

  /**
   * Create a new scan record
   */
  async create(input: CreateScanInput) {
    return this.db.scan.create({ data: this.buildCreateData(input) });
  }

  /**
   * Get latest scan for a service (active scans only)
   */
  async getLatestByServiceId(serviceId: string) {
    return this.db.scan.findFirst({
      where: { serviceId, isActiveAtScan: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Get scan history for a service (active scans only)
   */
  async getHistoryByServiceId(serviceId: string, limit = 30) {
    return this.db.scan.findMany({
      where: { serviceId, isActiveAtScan: true },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        createdAt: true,
        globalScore: true,
        pillarScores: true,
        readinessStatus: true,
      },
    });
  }
}
