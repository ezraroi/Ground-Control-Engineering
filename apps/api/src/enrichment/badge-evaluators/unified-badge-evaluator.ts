// apps/api/src/enrichment/badge-evaluators/unified-badge-evaluator.ts
// Unified evaluator implementing the 4-step model for both GATEKEEPER and LADDER
//
// The Unified Model:
// Step 1: Collection - Can we get data? (BLOCKED/NEUTRAL/EVALUABLE) - SHARED
// Step 2: Truth - What's the raw value? (observedValue) - SHARED
// Step 3: Meaning - Does it meet threshold? (per rule) - DIFFERS
// Step 4: Aggregation - Combine results - DIFFERS
//
// GATEKEEPER: Step 3 = PASS/NOT_MET, Step 4 = AND (all must pass)
// LADDER: Step 3 = GOLD/SILVER/BRONZE/NOT_MET, Step 4 = MIN (lowest tier wins)

import type { RulepackConfig, BadgeLevel, AchievementType } from '../../domain/interfaces/rulepack.js';
import type { TruthCheckResult, RulepackBadgeResult } from '../../domain/interfaces/snapshot.js';
import type { BadgeEvaluator } from './badge-evaluator.js';
import { CHECK_STATUS, BADGE_LEVEL } from '../../domain/schemas/enums.js';
import { createBadgeResult } from './badge-evaluator.js';
import { extractNumericValue } from '../threshold-applicator.js';
import { createLogger } from '../../lib/logger.js';

const logger = createLogger('unified-badge-evaluator');

/**
 * Tier hierarchy for comparison (higher = better)
 */
const TIER_RANK: Record<string, number> = {
  GOLD: 3,
  SILVER: 2,
  BRONZE: 1,
  PASS: 3,  // PASS equivalent to GOLD
  [BADGE_LEVEL.NOT_MET]: 0,
  NOT_EVALUATED: -1,
};

type LadderTier = 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET';

/**
 * Analyze blocking status of checks (shared for both badge types)
 * 
 * Step 1-2 of the unified model: Collection and Truth analysis
 * Derives badge-affecting rules from rulepack config (not stored in truth).
 * - GATEKEEPER: only rules with blocking !== false (default true)
 * - LADDER: all rules contribute via MIN aggregation
 */
function analyzeBlockingStatus(checks: TruthCheckResult[], rulepack: RulepackConfig) {
  const isLadder = rulepack.badge.type === 'LADDER';
  const blockingRuleIds = isLadder
    ? new Set(rulepack.rules.map(r => r.ruleId))
    : new Set(rulepack.rules.filter(r => r.blocking !== false).map(r => r.ruleId));

  const relevantChecks = checks.filter(c => blockingRuleIds.has(c.ruleId));

  return {
    hasBlocked: relevantChecks.some(c => c.blockingStatus === 'BLOCKED'),
    allNeutral: relevantChecks.length > 0 && relevantChecks.every(c => c.blockingStatus === 'NEUTRAL'),
    evaluableChecks: relevantChecks.filter(c => c.blockingStatus === 'EVALUABLE'),
    nonBlockingCount: checks.length - relevantChecks.length,
  };
}

/**
 * UnifiedGatekeeperEvaluator - GATEKEEPER badge evaluation
 * 
 * Implements the unified 4-step model:
 * 1. Collection - handled by checks (BLOCKED/NEUTRAL/EVALUABLE)
 * 2. Truth - observedValue from checks
 * 3. Meaning - status already computed (PASS/NOT_MET) per rule
 * 4. Aggregation - AND: all blocking rules must PASS
 */
export class UnifiedGatekeeperEvaluator implements BadgeEvaluator {
  readonly badgeType = 'GATEKEEPER' as const;

  evaluate(
    rulepack: RulepackConfig,
    checks: TruthCheckResult[],
    baselineRequired: BadgeLevel | undefined,
    achievementType: AchievementType,
  ): RulepackBadgeResult {
    const { hasBlocked, allNeutral, evaluableChecks, nonBlockingCount: _nonBlockingCount } = analyzeBlockingStatus(checks, rulepack);

    // Step 1-2: Shared blocking handling
    if (evaluableChecks.length === 0 && checks.length > 0) {
      if (hasBlocked) {
        logger.debug({ rulepackId: rulepack.id }, 'GATEKEEPER: Blocked by telemetry issues');
        return createBadgeResult(rulepack, 'NOT_EVALUATED', achievementType, baselineRequired, false,
          'Telemetry Missing: Some collectors failed');
      }
      if (allNeutral) {
        logger.debug({ rulepackId: rulepack.id }, 'GATEKEEPER: All checks NOT_APPLICABLE');
        return createBadgeResult(rulepack, 'NOT_EVALUATED', achievementType, baselineRequired, false,
          'Not applicable for this service');
      }
    }

    // Handle case where some checks are blocked but not all
    if (hasBlocked) {
      logger.debug({ rulepackId: rulepack.id }, 'GATEKEEPER: Some checks blocked');
      return createBadgeResult(rulepack, 'NOT_EVALUATED', achievementType, baselineRequired, false,
        'Telemetry Missing: Some collectors failed');
    }

    // Step 3: Per-rule status already computed (PASS/NOT_MET) by Enricher
    // Step 4: AND aggregation - all blocking rules must pass
    const hasFailures = evaluableChecks.some(c => c.status === CHECK_STATUS.NOT_MET);
    const baselineMet = !hasFailures;
    const badgeLevel: BadgeLevel = baselineMet ? BADGE_LEVEL.PASS : BADGE_LEVEL.NOT_MET;

    const blockingCount = evaluableChecks.length;
    const failedCount = evaluableChecks.filter(c => c.status === CHECK_STATUS.NOT_MET).length;
    const rationale = hasFailures
      ? `${failedCount} of ${blockingCount} blocking rules need attention`
      : `All ${blockingCount} blocking rules passed`;

    logger.debug({
      rulepackId: rulepack.id,
      badgeLevel,
      baselineMet,
      evaluableCount: evaluableChecks.length,
      blockingCount,
      failedCount,
    }, 'GATEKEEPER: Badge evaluated');

    return createBadgeResult(rulepack, badgeLevel, achievementType, baselineRequired, baselineMet, rationale);
  }
}

/**
 * UnifiedLadderEvaluator - LADDER badge evaluation
 * 
 * Implements the unified 4-step model:
 * 1. Collection - handled by checks (BLOCKED/NEUTRAL/EVALUABLE)
 * 2. Truth - observedValue from checks
 * 3. Meaning - apply tiered threshold → GOLD/SILVER/BRONZE/NOT_MET per rule
 * 4. Aggregation - MIN: lowest tier wins (if ANY rule is NOT_MET, badge is NOT_MET)
 */
export class UnifiedLadderEvaluator implements BadgeEvaluator {
  readonly badgeType = 'LADDER' as const;

  evaluate(
    rulepack: RulepackConfig,
    checks: TruthCheckResult[],
    baselineRequired: BadgeLevel | undefined,
    achievementType: AchievementType,
  ): RulepackBadgeResult {
    const { hasBlocked, allNeutral, evaluableChecks } = analyzeBlockingStatus(checks, rulepack);

    // Step 1-2: Shared blocking handling
    if (hasBlocked) {
      logger.debug({ rulepackId: rulepack.id }, 'LADDER: Blocked by telemetry issues');
      return createBadgeResult(rulepack, 'NOT_EVALUATED', achievementType, baselineRequired, false,
        'Telemetry Missing: Some collectors failed');
    }
    if (allNeutral) {
      logger.debug({ rulepackId: rulepack.id }, 'LADDER: All checks NOT_APPLICABLE');
      return createBadgeResult(rulepack, 'NOT_EVALUATED', achievementType, baselineRequired, false,
        'Not applicable for this service');
    }

    // Step 3: Read pre-computed tier from each rule (set by Enricher)
    // Enricher owns per-rule tier computation; badge evaluator owns aggregation (step 4).
    const ruleTiers: LadderTier[] = [];
    for (const check of evaluableChecks) {
      if (check.tier) {
        ruleTiers.push(check.tier);
        logger.debug({ ruleId: check.ruleId, tier: check.tier }, 'LADDER: Rule tier read');
      }
    }

    // Thresholds needed for rationale text only (not for tier computation)
    const thresholds = rulepack.badge.type === 'LADDER' ? rulepack.badge.thresholds : undefined;

    if (ruleTiers.length === 0) {
      logger.warn({ rulepackId: rulepack.id }, 'LADDER: No tier data from checks');
      return createBadgeResult(rulepack, 'NOT_EVALUATED', achievementType, baselineRequired, false,
        'No tier data available from checks');
    }

    // Step 4: MIN aggregation - lowest tier wins
    const lowestTier = ruleTiers.reduce((lowest, current) => {
      const lowestRank = TIER_RANK[lowest] ?? 0;
      const currentRank = TIER_RANK[current] ?? 0;
      return currentRank < lowestRank ? current : lowest;
    }, 'GOLD' as LadderTier);

    // Badge level = the achieved tier (including NOT_MET)
    const badgeLevel: BadgeLevel = lowestTier;

    // Check if baseline is met
    const achievedRank = TIER_RANK[lowestTier] ?? 0;
    const requiredRank = baselineRequired ? (TIER_RANK[baselineRequired] ?? 0) : 0;
    const baselineMet = lowestTier !== BADGE_LEVEL.NOT_MET && achievedRank >= requiredRank;

    // Build user-facing rationale using first rule's value and thresholds (for display only)
    const firstValue = extractNumericValue(evaluableChecks[0]?.observedValue);
    let rationale: string;
    if (!thresholds) {
      rationale = `Tier: ${lowestTier} (value: ${firstValue})`;
    } else if (lowestTier === 'GOLD') {
      rationale = `Gold achieved (${firstValue} ≤ ${thresholds.gold})`;
    } else if (lowestTier === BADGE_LEVEL.NOT_MET) {
      rationale = `Below all tiers (${firstValue} > ${thresholds.bronze})`;
    } else {
      const nextTier = lowestTier === 'SILVER' ? 'Gold' : 'Silver';
      const nextThreshold = lowestTier === 'SILVER' ? thresholds.gold : thresholds.silver;
      const tierLabel = lowestTier === 'SILVER' ? 'Silver' : 'Bronze';
      rationale = `${tierLabel} achieved (${firstValue} ≤ ${lowestTier === 'SILVER' ? thresholds.silver : thresholds.bronze}). Next: ${nextTier} ≤ ${nextThreshold}`;
    }

    logger.info({
      rulepackId: rulepack.id,
      lowestTier,
      badgeLevel,
      baselineMet,
      ruleTiers,
    }, 'LADDER: Badge evaluated');

    return createBadgeResult(rulepack, badgeLevel, achievementType, baselineRequired, baselineMet, rationale);
  }
}
