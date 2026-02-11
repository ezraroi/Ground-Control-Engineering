// apps/api/src/engine/checks/ci/types.ts
// Types for CI/CD checks
//
// TRUTH vs MEANING:
// - Checks return measurements (observedValue) - NO status/judgment
// - Thresholds in YAML determine PASS/FAIL via Enricher

import { z } from 'zod';

// ============================================================
// Change Stability Check (ROLLING window → CIRCUIT)
// ============================================================

/**
 * Change stability check parameters
 * 
 * TRUTH vs MEANING: This check has no params.
 * Thresholds are defined in YAML config and applied by the Enricher.
 */
export const ChangeStabilityParamsSchema = z.object({});

export type ChangeStabilityParams = z.infer<typeof ChangeStabilityParamsSchema>;

/**
 * Flaky event info for explainability
 */
export interface FlakyEventInfo {
  /** MR IID (project-scoped) */
  mrIid: number;
  /** MR title */
  title: string;
  /** Names of flaky jobs (retried) */
  flakyJobs: string[];
  /** Pipeline status */
  pipelineStatus: string;
}

// observedValue for change stability:
// { cleanMerges, totalMerges, cleanRate, flakyEvents[] }

// ============================================================
// Deployment Speed Check (LADDER)
// ============================================================

/**
 * Deployment speed check parameters
 * 
 * Note: Thresholds are NOT passed here - they live at the rulepack badge level.
 * The check outputs a raw value; LadderEvaluator maps value → tier.
 */
export const DeploymentSpeedParamsSchema = z.object({
  /** Percentile to calculate (0.0 - 1.0, default 0.90 for P90) */
  percentile: z.number().min(0).max(1).default(0.90),
  /** Minimum samples required for evaluation */
  minSamples: z.number().min(1).default(5),
});

export type DeploymentSpeedParams = z.infer<typeof DeploymentSpeedParamsSchema>;

// observedValue for deployment speed is free-form (no typed interface)
// The check returns: { value: p90DurationSeconds, p90DurationSeconds, sampleCount, ... }

// ============================================================
// Pure Functions (Testable)
// ============================================================

/**
 * Calculate percentile using nearest-rank method
 * 
 * @param sorted - Pre-sorted array of numbers (ascending)
 * @param p - Percentile (0.0 - 1.0)
 * @returns The value at the given percentile
 */
export function pNearestRank(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    throw new Error('Cannot calculate percentile of empty array');
  }
  
  const n = sorted.length;
  const rank = Math.ceil(p * n);
  return sorted[Math.max(0, rank - 1)];
}