// apps/api/src/enrichment/vitality-history.ts
// VitalityHistoryService - queries historical scans to find lastPassedAt timestamps
//
// SCAN-CADENCE INDEPENDENCE:
// This service finds the timestamp when a Circuit last passed (lastPassedAt).
// By storing a timestamp instead of a scan count, the derived CircuitState
// is independent of how frequently we scan.
//
// TRUTH vs MEANING:
// - This service finds TRUTH: the lastPassedAt timestamp
// - The timestamp is stored in snapshot at scan-time
// - CircuitState (meaning) is derived at view-time from (now - lastPassedAt) using hour-based thresholds

import type { PrismaClient } from '../db/prisma.js';
import type { EvaluationSnapshot, RulepackBadgeResult } from '../domain/interfaces/snapshot.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('vitality-history');

/**
 * Result of finding lastPassedAt for a rulepack
 */
export interface LastPassedResult {
  rulepackId: string;
  /**
   * ISO timestamp when baselineMet was last true, undefined if:
   * - Never passed (no historical pass found)
   * - Currently passing (baselineMet=true in most recent scan means Circuit is NOMINAL)
   */
  lastPassedAt?: string;
}

/**
 * VitalityHistoryService - finds lastPassedAt timestamps for CIRCUIT rulepacks
 * 
 * This service queries historical scans and finds the most recent scan where
 * baselineMet=true for each CIRCUIT rulepack. This timestamp is stored in the
 * snapshot as TRUTH. The CircuitState (NOMINAL/DEGRADING/DOWN) is then derived at
 * view-time by comparing (now - lastPassedAt) against hour-based thresholds.
 * 
 * SCAN-CADENCE INDEPENDENCE:
 * By storing a timestamp (not a scan count), the same real-world situation
 * produces the same CircuitState regardless of how often we scan. This ensures
 * fairness: same problem duration = same state, regardless of activity level.
 * 
 * Design:
 * - This is scan-time computation (produces truth)
 * - Query is bounded by maxLookback (engine config: vitalityLookbackScans)
 * - Returns undefined if currently passing (no need for lastPassedAt)
 * - Returns the timestamp of the last passing scan if currently failing
 */
export class VitalityHistoryService {
  constructor(private readonly db: PrismaClient) {}

  /**
   * Find lastPassedAt timestamps for CIRCUIT rulepacks
   * 
   * @param serviceId - Service to query history for
   * @param circuitRulepackIds - List of CIRCUIT rulepack IDs to check
   * @param maxLookback - Max historical scans to query (from engine config)
   * @param currentSnapshot - Current evaluation snapshot (to check if currently passing)
   * @returns Map of rulepackId → LastPassedResult
   */
  async findLastPassedAt(
    serviceId: string,
    circuitRulepackIds: string[],
    maxLookback: number,
    currentSnapshot: EvaluationSnapshot
  ): Promise<Map<string, LastPassedResult>> {
    if (circuitRulepackIds.length === 0) {
      return new Map();
    }

    const results = new Map<string, LastPassedResult>();

    // First pass: check which rulepacks need historical lookup
    // If currently passing, lastPassedAt is undefined (Circuit is NOMINAL)
    const needsHistoryLookup: string[] = [];

    for (const rulepackId of circuitRulepackIds) {
      const currentBadge = this.findBadgeInSnapshot(rulepackId, currentSnapshot);
      
      if (!currentBadge) {
        // Rulepack not in current scan - shouldn't happen but handle gracefully
        results.set(rulepackId, { rulepackId, lastPassedAt: undefined });
        continue;
      }

      if (currentBadge.baselineMet) {
        // Currently passing - no need for lastPassedAt (Circuit is NOMINAL)
        results.set(rulepackId, { rulepackId, lastPassedAt: undefined });
      } else {
        // Currently failing - need to find when it last passed
        needsHistoryLookup.push(rulepackId);
      }
    }

    // If all are currently passing, no need for historical query
    if (needsHistoryLookup.length === 0) {
      logger.debug(
        { serviceId, circuitRulepackIds },
        'All CIRCUIT rulepacks currently passing, no history lookup needed'
      );
      return results;
    }

    // Query recent active scans for this service (ordered newest first)
    const recentScans = await this.db.scan.findMany({
      where: { serviceId, isActiveAtScan: true },
      orderBy: { createdAt: 'desc' },
      take: maxLookback,
      select: {
        id: true,
        createdAt: true,
        data: true,
      },
    });

    logger.debug(
      { serviceId, scanCount: recentScans.length, maxLookback, needsHistoryLookup },
      'Queried historical scans for vitality lastPassedAt'
    );

    // Process each rulepack that needs history lookup
    for (const rulepackId of needsHistoryLookup) {
      const result = this.findLastPassedAtForRulepack(
        rulepackId,
        recentScans.map(scan => ({
          timestamp: scan.createdAt.toISOString(),
          data: scan.data as unknown as EvaluationSnapshot,
        }))
      );
      results.set(rulepackId, result);
    }

    return results;
  }

  /**
   * Find lastPassedAt for a single rulepack from historical scans
   * 
   * @param rulepackId - Rulepack to check
   * @param history - Historical scans, ordered newest first
   * @returns lastPassedAt timestamp (undefined if never passed in history)
   */
  private findLastPassedAtForRulepack(
    rulepackId: string,
    history: Array<{ timestamp: string; data: EvaluationSnapshot }>
  ): LastPassedResult {
    for (const scan of history) {
      // Find the badge result for this rulepack in this scan
      const badge = this.findBadgeInSnapshot(rulepackId, scan.data);
      
      if (!badge) {
        // Rulepack not found in this scan - continue looking
        // (This could happen if rulepack was added later)
        logger.debug(
          { rulepackId, timestamp: scan.timestamp },
          'Rulepack not found in historical scan, continuing search'
        );
        continue;
      }

      if (badge.baselineMet) {
        // Found a pass - return this timestamp
        logger.debug(
          { rulepackId, lastPassedAt: scan.timestamp },
          'Found lastPassedAt for rulepack'
        );
        return {
          rulepackId,
          lastPassedAt: scan.timestamp,
        };
      }
    }

    // No pass found in history
    logger.debug(
      { rulepackId, historyLength: history.length },
      'No passing scan found in history for rulepack'
    );
    return {
      rulepackId,
      lastPassedAt: undefined,
    };
  }

  /**
   * Find a rulepack's badge result in a snapshot
   */
  private findBadgeInSnapshot(
    rulepackId: string,
    snapshot: EvaluationSnapshot
  ): RulepackBadgeResult | undefined {
    const rulepackResult = snapshot.rulepackResults?.find(
      r => r.rulepackId === rulepackId
    );
    return rulepackResult?.badge;
  }
}

/**
 * Helper function to find lastPassedAt from an array of badge results with timestamps
 * 
 * Pure function - useful for testing and when history is already in memory.
 * 
 * @param history - Badge results with timestamps, ordered newest first
 * @returns The timestamp of the last passing scan, or undefined if never passed
 */
export function findLastPassedAtFromHistory(
  history: Array<{ timestamp: string; baselineMet: boolean }>
): string | undefined {
  for (const result of history) {
    if (result.baselineMet) {
      return result.timestamp;
    }
  }
  return undefined;
}

/**
 * Factory function for creating VitalityHistoryService
 */
export function createVitalityHistoryService(
  db: PrismaClient
): VitalityHistoryService {
  return new VitalityHistoryService(db);
}
