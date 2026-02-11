// apps/api/src/enrichment/badge-evaluators/badge-evaluator.ts
// Badge Evaluator Interface and Types
//
// TRUTH vs MEANING: Badge evaluators apply thresholds (MEANING) to measurements (TRUTH)
// - Checks return observedValue (TRUTH) with no status/judgment
// - Evaluators apply thresholds from YAML to determine badge level (MEANING)

import type { RulepackConfig, BadgeLevel, BadgeType, AchievementType } from '../../domain/interfaces/rulepack.js';
import type { TruthCheckResult, RulepackBadgeResult } from '../../domain/interfaces/snapshot.js';

/**
 * BadgeEvaluator interface - Strategy pattern for badge evaluation
 * 
 * Each badge type (GATEKEEPER, LADDER) has its own evaluator
 * implementing this interface. This enables:
 * - Open-Closed Principle: Add new badge types without modifying existing code
 * - Single Responsibility: Each evaluator handles one badge type
 * - Testability: Each evaluator is unit testable in isolation
 * 
 * TRUTH vs MEANING:
 * - Checks return measurements (observedValue) - NO status/judgment
 * - Evaluators apply thresholds from rulepack config to determine badge level
 * 
 * Contract:
 * - Must apply thresholds to observedValue to determine status
 * - Must NOT compute scores (that's ScoringPolicyV1's job)
 * - Must read blockingStatus field for blocking/neutral semantics
 * - Must return badge facts only (level, baselineMet, rationale)
 */
export interface BadgeEvaluator {
  /**
   * The badge type this evaluator handles
   */
  readonly badgeType: BadgeType;

  /**
   * Evaluate the badge for a rulepack
   * 
   * @param rulepack - The rulepack configuration (contains threshold config)
   * @param checks - Array of truth check results (with status computed from thresholds)
   * @param baselineRequired - Minimum badge level required for mastery (from pillar config)
   * @param achievementType - Achievement type classification (derived from check windowType)
   * @returns Badge result with level, baselineMet, and rationale
   */
  evaluate(
    rulepack: RulepackConfig,
    checks: TruthCheckResult[],
    baselineRequired: BadgeLevel | undefined,
    achievementType: AchievementType,
  ): RulepackBadgeResult;
}

/**
 * Base result builder for badge evaluators
 * Provides common functionality for creating RulepackBadgeResult
 */
export function createBadgeResult(
  rulepack: RulepackConfig,
  badgeLevel: BadgeLevel,
  achievementType: AchievementType,
  baselineRequired: BadgeLevel | undefined,
  baselineMet: boolean,
  rationale: string,
): RulepackBadgeResult {
  return {
    rulepackId: rulepack.id,
    pillarId: rulepack.pillarId,
    badgeType: rulepack.badge.type,
    badgeLevel,
    achievementType,
    baselineRequired,
    baselineMet,
    rationale,
  };
}
