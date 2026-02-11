// apps/api/src/db/queries/types.ts
// Shared query result types for DB layer services.
// Consolidates previously duplicated interfaces across aggregators.

import type { TruthCheckResult } from '../../domain/interfaces/snapshot.js';

/**
 * Base shape for "latest scan per service" queries (DISTINCT ON).
 * Returned by ScanQueryService — does NOT include the heavy `data` JSON column.
 */
export interface LatestScanRow {
  serviceId: string;
  teamIdAtScan: string | null;
  globalScore: number;
  pillarScores: Record<string, number>;
  pillarReadiness: Record<string, string>;
  readinessStatus: string;
  createdAt: Date;
  coreCount: number | null;
  circuitCount: number | null;
  riskLevel: string | null;
  isClosestWin: boolean;
  failingRequiredCount: number;
}

/**
 * Extended shape with the full scan `data` JSON column.
 * Used for detail views that need rulepack-level information.
 */
export interface LatestScanWithData {
  serviceId: string;
  teamIdAtScan: string | null;
  readinessStatus: string;
  data: {
    rulepackResults?: Array<{
      rulepackId: string;
      pillarId: string;
      badge?: {
        baselineRequired?: string;
        baselineMet?: boolean;
        achievementType?: string;
        badgeLevel?: string;
        lastPassedAt?: string;
      };
      checks?: TruthCheckResult[];
    }>;
  } | null;
}

/**
 * Team-scoped latest scan row — includes serviceName and full data.
 * `data` is a raw JSON column; consumers cast to their specific shape.
 */
export interface LatestScanForTeam {
  serviceId: string;
  serviceName: string;
  readinessStatus: string;
  globalScore: number;
  coreCount: number | null;
  circuitCount: number | null;
  riskLevel: string | null;
  createdAt: Date;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  isClosestWin: boolean;
  failingRequiredCount: number;
  pillarReadiness: Record<string, string>;
}

/**
 * Spotlight view latest scan row — minimal with data.
 * `data` is a raw JSON column; consumers cast to their specific shape.
 */
export interface SpotlightScanRow {
  serviceId: string;
  teamIdAtScan: string | null;
  readinessStatus: string;
  globalScore: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  createdAt: Date;
  isClosestWin: boolean;
}

/**
 * Org-wide closest-win scan row — pre-filtered to isClosestWin=true.
 * Includes serviceName and full data for building enriched service items.
 */
export interface LatestScanForClosestWin {
  serviceId: string;
  serviceName: string;
  teamIdAtScan: string | null;
  readinessStatus: string;
  createdAt: Date;
  isClosestWin: boolean;
  failingRequiredCount: number;
  pillarReadiness: Record<string, string>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

/**
 * Per-service momentum total for computing active fleet percentage.
 */
export interface ServiceDeltaRow {
  serviceId: string;
  total: bigint;
}
