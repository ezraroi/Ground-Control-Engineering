// apps/api/src/enrichment/vitality-evaluator.ts
// Vitality Layer - Derives CircuitState at view-time from lastPassedAt (truth)
//
// V3 ARCHITECTURE - SCAN-CADENCE INDEPENDENCE:
// The same real-world situation produces the same CircuitState regardless of scan frequency.
// This is achieved by using TIME (hours since last pass) instead of scan count.
//
// TRUTH vs MEANING:
// - lastPassedAt (timestamp) is TRUTH: stored in RulepackBadgeResult at scan-time
// - CircuitState is MEANING: derived at view-time from (now - lastPassedAt) using hour-based thresholds
//
// THE CORE TRUTH:
// DEGRADING/DOWN answers "how long has this problem existed?" - not how many scans failed.
// This is fair because: same problem duration = same state, regardless of activity level.
//
// CIRCUIT achievements (derived from ROLLING windowType checks) have vitality states:
// - NOMINAL: Currently passing OR recently passed (hoursSince < degradingAfterHours)
// - DEGRADING: Problem exists for a while (degradingAfterHours <= hoursSince < downAfterHours)
// - DOWN: Problem persists too long (hoursSince >= downAfterHours)

import type { VitalityThresholds } from '../domain/interfaces/rulepack.js';

/**
 * Circuit vitality state - MEANING derived at view-time
 * 
 * NOT stored in snapshots. Derived from lastPassedAt (truth)
 * using hour-based VitalityThresholds (config).
 */
export type CircuitState = 'NOMINAL' | 'DEGRADING' | 'DOWN';

// Re-export VitalityThresholds for convenience
export type { VitalityThresholds };

/**
 * V3: Derive CircuitState from lastPassedAt timestamp using hour-based thresholds
 * 
 * This is the PRIMARY function for vitality evaluation in V3.
 * It's a pure function that applies config thresholds to stored truth.
 * 
 * SCAN-CADENCE INDEPENDENCE:
 * By comparing hours (not scan count), the same real-world situation
 * produces the same CircuitState regardless of how often we scan.
 * 
 * TRUTH vs MEANING:
 * - lastPassedAt: TRUTH (stored in RulepackBadgeResult at scan-time)
 * - baselineMet: TRUTH (current scan result - is the circuit passing NOW?)
 * - VitalityThresholds: CONFIG (from getVitalityThresholdsForRulepack())
 * - CircuitState: MEANING (output, derived at view-time)
 * 
 * EDGE CASE - NEVER PASSED:
 * When baselineMet=false AND lastPassedAt=undefined, the circuit has NEVER passed.
 * This is DOWN because the problem has persisted beyond our lookback window.
 * 
 * @param lastPassedAt - ISO timestamp when baselineMet was last true (from snapshot)
 *                       undefined means currently passing OR never passed in history
 * @param thresholds - Hour-based vitality thresholds (from config)
 * @param now - Current time (injectable for testing)
 * @param baselineMet - Whether the circuit is currently passing (defaults to true for backward compat)
 * @returns CircuitState (NOMINAL, DEGRADING, or DOWN)
 */
export function deriveCircuitState(
  lastPassedAt: string | undefined,
  thresholds: VitalityThresholds,
  now: Date = new Date(),
  baselineMet: boolean = true,
): CircuitState {
  // If currently passing, always NOMINAL
  // This handles recovery scenarios where baselineMet=true even with old lastPassedAt
  if (baselineMet) {
    return 'NOMINAL';
  }
  
  // Currently failing (baselineMet=false) - check history
  if (!lastPassedAt) {
    // Never passed in history - problem has persisted beyond our lookback window
    // This is a DOWN circuit, not NOMINAL
    return 'DOWN';
  }
  
  // Has passed before - calculate time-based state
  const lastPassedTime = new Date(lastPassedAt).getTime();
  const nowTime = now.getTime();
  const hoursSinceLastPass = (nowTime - lastPassedTime) / (1000 * 60 * 60);
  
  // Check DOWN first (more severe)
  if (hoursSinceLastPass >= thresholds.downAfterHours) {
    return 'DOWN';
  }
  
  // Check DEGRADING
  if (hoursSinceLastPass >= thresholds.degradingAfterHours) {
    return 'DEGRADING';
  }

  // Within grace period but still failing - NOMINAL (recently started failing)
  return 'NOMINAL';
}

/**
 * Calculate hours since last pass
 * 
 * Utility function for components that need the raw hours value
 * (e.g., for displaying "failing for X hours" or calculating degrading progress)
 * 
 * @param lastPassedAt - ISO timestamp when baselineMet was last true
 * @param now - Current time (injectable for testing)
 * @returns Hours since last pass, or undefined if lastPassedAt is not set
 */
export function calculateHoursSinceLastPass(
  lastPassedAt: string | undefined,
  now: Date = new Date()
): number | undefined {
  if (!lastPassedAt) {
    return undefined;
  }
  
  const lastPassedTime = new Date(lastPassedAt).getTime();
  const nowTime = now.getTime();
  return (nowTime - lastPassedTime) / (1000 * 60 * 60);
}

/**
 * Calculate degrading progress (0 to 1) for UI animation
 * 
 * Progress represents how far through the DEGRADING state the Circuit is:
 * - 0: Just entered DEGRADING (at degradingAfterHours)
 * - 0.5: Halfway to DOWN
 * - 1: At DOWN threshold (downAfterHours)
 * 
 * Returns undefined if not in DEGRADING state or if hours cannot be calculated.
 * 
 * @param lastPassedAt - ISO timestamp when baselineMet was last true
 * @param thresholds - Hour-based vitality thresholds
 * @param now - Current time (injectable for testing)
 * @returns Degrading progress (0-1) or undefined
 */
export function calculateDegradingProgress(
  lastPassedAt: string | undefined,
  thresholds: VitalityThresholds,
  now: Date = new Date()
): number | undefined {
  const hours = calculateHoursSinceLastPass(lastPassedAt, now);
  if (hours === undefined) {
    return undefined;
  }
  
  // Only meaningful for DEGRADING state
  if (hours < thresholds.degradingAfterHours || hours >= thresholds.downAfterHours) {
    return undefined;
  }
  
  const degradingDuration = thresholds.downAfterHours - thresholds.degradingAfterHours;
  const hoursInDegrading = hours - thresholds.degradingAfterHours;
  
  return Math.min(1, hoursInDegrading / degradingDuration);
}

// Legacy alias for backward compatibility during migration
/** @deprecated Use deriveCircuitState instead */
export const deriveSparkState = deriveCircuitState;
/** @deprecated Use CircuitState instead */
export type SparkState = CircuitState;
/** @deprecated Use calculateDegradingProgress instead */
export const calculateFadeProgress = calculateDegradingProgress;
