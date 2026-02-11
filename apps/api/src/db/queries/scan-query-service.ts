// apps/api/src/db/queries/scan-query-service.ts
// Read model for cross-service aggregate queries.
// Reads from ServiceState (current truth) instead of DISTINCT ON Scan.
// All queries enforce a 3-day freshness guard on lastEvaluatedAt.

import type { PrismaClient } from '../prisma.js';
import type {
  LatestScanRow,
  LatestScanWithData,
  LatestScanForTeam,
  LatestScanForClosestWin,
  SpotlightScanRow,
} from './types.js';

/** Freshness guard: only include services evaluated within this window */
const FRESHNESS_DAYS = 3;

/** Compute a Date representing "now minus FRESHNESS_DAYS" for use in parameterized queries */
function freshnessCutoff(): Date {
  return new Date(Date.now() - FRESHNESS_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * ScanQueryService — Read model for aggregate queries.
 *
 * Reads from ServiceState table (upserted by worker after each scan).
 * For queries that need full snapshot data, joins ServiceState → Scan via latestScanId.
 * Freshness guard: excludes services not evaluated within FRESHNESS_DAYS.
 */
export class ScanQueryService {
  constructor(private readonly db: PrismaClient) {}

  /**
   * Get the current state of every service across the org.
   * Light-weight: reads directly from ServiceState (no JSON column).
   */
  async getLatestScansForOrg(): Promise<LatestScanRow[]> {
    const cutoff = freshnessCutoff();
    return this.db.$queryRaw<LatestScanRow[]>`
      SELECT
        ss."serviceId",
        ss."teamId" AS "teamIdAtScan",
        ss."globalScore",
        ss."pillarScores",
        ss."pillarReadiness",
        ss."readinessStatus",
        ss."lastEvaluatedAt" AS "createdAt",
        ss."coreCount",
        ss."circuitCount",
        ss."riskLevel",
        ss."isClosestWin",
        ss."failingRequiredCount"
      FROM "ServiceState" ss
      WHERE ss."lastEvaluatedAt" > ${cutoff}
    `;
  }

  /**
   * Get current state with full snapshot data (joins to Scan for the data JSON).
   * Used for detail views needing rulepack-level information.
   */
  async getLatestScansWithData(): Promise<LatestScanWithData[]> {
    const cutoff = freshnessCutoff();
    return this.db.$queryRaw<LatestScanWithData[]>`
      SELECT
        ss."serviceId",
        ss."teamId" AS "teamIdAtScan",
        ss."readinessStatus",
        s."data"
      FROM "ServiceState" ss
      JOIN "Scan" s ON s."id" = ss."latestScanId"
      WHERE ss."lastEvaluatedAt" > ${cutoff}
    `;
  }

  /**
   * Get current state for a specific team's services.
   * Joins to Scan for full data and serviceName.
   */
  async getLatestScansForTeam(teamId: string): Promise<LatestScanForTeam[]> {
    const cutoff = freshnessCutoff();
    return this.db.$queryRaw<LatestScanForTeam[]>`
      SELECT
        ss."serviceId",
        s."serviceDisplayName" AS "serviceName",
        ss."readinessStatus",
        ss."globalScore",
        ss."coreCount",
        ss."circuitCount",
        ss."riskLevel",
        ss."lastEvaluatedAt" AS "createdAt",
        s."data",
        ss."isClosestWin",
        ss."failingRequiredCount",
        ss."pillarReadiness"
      FROM "ServiceState" ss
      JOIN "Scan" s ON s."id" = ss."latestScanId"
      WHERE ss."teamId" = ${teamId}
        AND ss."lastEvaluatedAt" > ${cutoff}
    `;
  }

  /**
   * Get current state for spotlight view.
   * Joins to Scan for full data.
   */
  async getLatestScansForSpotlight(): Promise<SpotlightScanRow[]> {
    const cutoff = freshnessCutoff();
    return this.db.$queryRaw<SpotlightScanRow[]>`
      SELECT
        ss."serviceId",
        ss."teamId" AS "teamIdAtScan",
        ss."readinessStatus",
        ss."globalScore",
        s."data",
        ss."lastEvaluatedAt" AS "createdAt",
        ss."isClosestWin"
      FROM "ServiceState" ss
      JOIN "Scan" s ON s."id" = ss."latestScanId"
      WHERE ss."lastEvaluatedAt" > ${cutoff}
    `;
  }

  /**
   * Get org-wide closest-win scans with full data.
   * Pre-filtered to isClosestWin=true for efficiency — only fetches services 1 step from FLIGHT_READY.
   * Joins to Scan for serviceName and rulepack-level data.
   */
  async getLatestScansForClosestWins(): Promise<LatestScanForClosestWin[]> {
    const cutoff = freshnessCutoff();
    return this.db.$queryRaw<LatestScanForClosestWin[]>`
      SELECT
        ss."serviceId",
        s."serviceDisplayName" AS "serviceName",
        ss."teamId" AS "teamIdAtScan",
        ss."readinessStatus",
        ss."lastEvaluatedAt" AS "createdAt",
        ss."isClosestWin",
        ss."failingRequiredCount",
        ss."pillarReadiness",
        s."data"
      FROM "ServiceState" ss
      JOIN "Scan" s ON s."id" = ss."latestScanId"
      WHERE ss."isClosestWin" = true
        AND ss."lastEvaluatedAt" > ${cutoff}
    `;
  }

  /**
   * Get the timestamp of the most recent evaluation.
   */
  async getLatestEvalTimestamp(): Promise<string> {
    const result = await this.db.$queryRaw<{ lastEvaluatedAt: Date }[]>`
      SELECT "lastEvaluatedAt" FROM "ServiceState"
      ORDER BY "lastEvaluatedAt" DESC LIMIT 1
    `;
    return result[0]?.lastEvaluatedAt?.toISOString() ?? new Date().toISOString();
  }

  /**
   * Count services evaluated within the freshness window.
   * Used for the totalEvaluated field in MissionMapSummary.
   */
  async countEvaluatedServices(): Promise<number> {
    const cutoff = freshnessCutoff();
    const result = await this.db.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*) as count FROM "ServiceState"
      WHERE "lastEvaluatedAt" > ${cutoff}
    `;
    return Number(result[0]?.count ?? 0);
  }
}
