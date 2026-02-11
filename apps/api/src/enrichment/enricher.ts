// apps/api/src/enrichment/enricher.ts
// Produces TruthCheckResult from MeasurementResult (truth only, no config)
//
// TRUTH vs MEANING SEPARATION:
// - Check returns MeasurementResult (observedValue, displayValue) - NO status/judgment
// - Enricher applies thresholds from YAML to compute status (PASS/NOT_MET)
// - Enricher derives achievementType from check's windowType
// - Configuration (implication, remediation) is looked up at view-time via ConfigResolver
//
// Badge evaluation is delegated to BadgeEvaluatorRegistry following the unified 4-step model.

import type { MeasurementResult, BlockingStatus, WindowType } from '../domain/interfaces/check.js';
import type { RulepackConfig, RuleConfig, AchievementType, LadderThresholds } from '../domain/interfaces/rulepack.js';
import { CHECK_STATUS, BADGE_LEVEL } from '../domain/schemas/enums.js';
import { deriveRulepackApplicability } from './core-evaluator.js';
import type { 
  TruthCheckResult, 
  RulepackResult, 
  RulepackBadgeResult,
} from '../domain/interfaces/snapshot.js';
import { createLogger } from '../lib/logger.js';
import { applyBinaryThreshold, applyTieredThreshold, extractNumericValue } from './threshold-applicator.js';
import { defaultBadgeEvaluatorRegistry } from './badge-evaluators/index.js';

const logger = createLogger('enricher');

/**
 * Derive achievement type from check's window type
 * 
 * TRUTH vs MEANING: This is automatic derivation, not YAML declaration.
 * - STATIC window → CORE (permanent achievement)
 * - ROLLING window → CIRCUIT (temporary, must be maintained)
 */
export function deriveAchievementType(windowType: WindowType): AchievementType {
  return windowType === 'STATIC' ? 'CORE' : 'CIRCUIT';
}

/**
 * Compute blocking status from measurement result
 * 
 * This is the single source of truth for blocking semantics:
 * - EVALUABLE: Measurement successful, can apply threshold
 * - BLOCKED: COLLECTOR_FAILED - telemetry missing, blocks mastery
 * - NEUTRAL: NOT_APPLICABLE - excluded from evaluation, never blocks
 */
export function computeBlockingStatus(measurement: MeasurementResult): BlockingStatus {
  if (!measurement.error) return 'EVALUABLE';
  if (measurement.error.kind === 'COLLECTOR_FAILED') return 'BLOCKED';
  if (measurement.error.kind === 'NOT_APPLICABLE') return 'NEUTRAL';
  // Unknown error kind - treat as blocked (safe default)
  return 'BLOCKED';
}

/**
 * Compute check status by applying threshold from rule config to measurement
 * 
 * Unified Badge Evaluation Model - Step 3 (Meaning):
 * - measurement.observedValue = TRUTH (from check)
 * - rule.threshold / badge.thresholds = MEANING (from YAML config)
 * - result = judgment (PASS/NOT_MET/ERROR)
 * 
 * Badge-type specific behavior:
 * - GATEKEEPER: Rule-level threshold is required (fail-fast).
 * - LADDER: Rulepack tier thresholds determine status. PASS = in any tier (>= BRONZE),
 *   NOT_MET = below all tiers. BRONZE is the rulepack's own minimum bar (capability),
 *   paralleling GATEKEEPER where each rule's threshold defines PASS/NOT_MET.
 */
export function computeCheckStatus(
  measurement: MeasurementResult,
  ruleConfig: RuleConfig,
  badgeType: 'GATEKEEPER' | 'LADDER' = 'GATEKEEPER',
  ladderThresholds?: LadderThresholds,
): 'PASS' | 'NOT_MET' | 'WARN' | 'ERROR' {
  // If measurement has error, return ERROR
  if (measurement.error) {
    return 'ERROR';
  }
  
  // If rule-level threshold is defined, apply it (works for both badge types)
  if (ruleConfig.threshold) {
    return applyBinaryThreshold(measurement.observedValue, ruleConfig.threshold);
  }
  
  // No rule-level threshold — behavior depends on badge type
  if (badgeType === 'LADDER') {
    if (!ladderThresholds) {
      // No tier thresholds available — measurement succeeded, defer to badge evaluator
      return 'PASS';
    }
    // Apply rulepack's tier thresholds: PASS if in any tier, NOT_MET if below all
    const value = extractNumericValue(measurement.observedValue);
    if (value === undefined) {
      // Cannot extract numeric value — defer to badge evaluator
      return 'PASS';
    }
    const tier = applyTieredThreshold(value, ladderThresholds);
    return tier === BADGE_LEVEL.NOT_MET ? CHECK_STATUS.NOT_MET : CHECK_STATUS.PASS;
  }
  
  // GATEKEEPER: threshold is required - config validation should have caught this
  throw new Error(
    `GATEKEEPER rule "${ruleConfig.ruleId}" missing threshold. ` +
    `This is a config validation bug - blocking GATEKEEPER rules must have a threshold defined. ` +
    `Check validateGatekeeperRulepacks() in loader.ts.`
  );
}

interface RawRuleResult {
  ruleId: string;
  checkId: string;
  rulepackId: string;
  pillarId: string;
  measurement: MeasurementResult;
  ruleConfig: RuleConfig;
  /** Window type from check definition - used to derive achievementType */
  windowType: WindowType;
}

/**
 * Enricher - Produces TruthCheckResult from raw CheckResults
 * 
 * Responsibilities:
 * - Extract truth from CheckResult (status, observedValue, displayValue)
 * - Compute blockingStatus from error semantics
 * - Evaluate badge outcomes (Gatekeeper/Ladder)
 * - Produce RulepackBadgeResult with rationale
 * 
 * Does NOT attach config fields (implication, remediation, impact, etc.)
 * Config is looked up at view-time via ConfigResolver.
 */
export class Enricher {
  /**
   * Enrich a measurement into a TruthCheckResult
   * 
   * TRUTH vs MEANING:
   * - measurement.observedValue/displayValue = TRUTH (from check)
   * - status = MEANING (computed by applying threshold from rule config)
   * 
   * Returns TruthCheckResult containing:
   * - Identity keys for config lookup
   * - Measurement from check (observedValue, displayValue)
   * - Status computed from threshold application
   * - Per-rule tier for LADDER badges (GOLD/SILVER/BRONZE/NOT_MET)
   * - Blocking semantics derived from measurement error
   * 
   * Config fields are looked up at view-time via ConfigResolver.
   * 
   * @param badgeType - Badge type determines threshold handling:
   *   - GATEKEEPER: requires rule-level threshold (fail-fast)
   *   - LADDER: applies rulepack tier thresholds. PASS = in any tier, NOT_MET = below all tiers.
   * @param ladderThresholds - Tier thresholds from rulepack badge config (LADDER only)
   */
  enrichCheckResult(
    raw: RawRuleResult,
    rulepackContextKey?: string,
    badgeType: 'GATEKEEPER' | 'LADDER' = 'GATEKEEPER',
    ladderThresholds?: LadderThresholds,
  ): TruthCheckResult {
    const { measurement, ruleConfig, pillarId, rulepackId } = raw;

    // Extract collector from rule params (contextKey), fallback to rulepack-level contextKey
    const ruleContextKey = typeof ruleConfig.params?.contextKey === 'string'
      ? ruleConfig.params.contextKey
      : undefined;
    const collector = ruleContextKey ?? rulepackContextKey;

    // Compute status from threshold application (MEANING from TRUTH)
    const status = computeCheckStatus(measurement, ruleConfig, badgeType, ladderThresholds);
    const blockingStatus = computeBlockingStatus(measurement);

    // Compute per-rule tier for LADDER badges
    // Only set when we can extract a numeric value and have tier thresholds
    let tier: TruthCheckResult['tier'];
    if (badgeType === 'LADDER' && ladderThresholds && !measurement.error) {
      const value = extractNumericValue(measurement.observedValue);
      if (value !== undefined) {
        tier = applyTieredThreshold(value, ladderThresholds);
      }
    }

    // Return truth only - no config fields (looked up at view-time)
    // Note: affectsBadge is config-derived (rule.blocking), resolved at view time
    return {
      // Identity (required for config lookup)
      ruleId: raw.ruleId,
      checkId: raw.checkId,
      pillarId,
      rulepackId,
      
      // Measurement from check + status from threshold
      status,
      observedValue: measurement.observedValue,
      displayValue: measurement.displayValue,

      // Per-rule tier for LADDER badges (Step 3: Meaning)
      tier,
      
      // Blocking semantics (derived from measurement error)
      blockingStatus,
      errorKind: measurement.error?.kind,
      missingContextKey: measurement.error?.missingContextKey,

      // Collector identification
      collector,

      // Evidence (verification data from check)
      evidence: measurement.evidence,
    };
  }

  /**
   * Evaluate badge for a rulepack
   * 
   * Delegates to BadgeEvaluatorRegistry following the unified 4-step model:
   * 1. Collection - Can we get data? (BLOCKED/NEUTRAL/EVALUABLE)
   * 2. Truth - What's the raw value? (observedValue)
   * 3. Meaning - Does it meet threshold? (per rule)
   * 4. Aggregation - Combine results
   * 
   * Badge types:
   * - GATEKEEPER: Step 3=PASS/NOT_MET, Step 4=AND (all must pass)
   * - LADDER: Step 3=GOLD/SILVER/BRONZE/NOT_MET, Step 4=MIN (lowest tier wins)
   * 
   * @param achievementType - Derived from check windowType (STATIC→CORE, ROLLING→CIRCUIT)
   */
  evaluateBadge(
    rulepack: RulepackConfig,
    truthChecks: TruthCheckResult[],
    achievementType: AchievementType,
  ): RulepackBadgeResult {
    // Resolve baseline from rulepack config: NONE → undefined (informational only)
    const baselineRequired = rulepack.badge.baseline === 'NONE' ? undefined : rulepack.badge.baseline;
    const evaluator = defaultBadgeEvaluatorRegistry.get(rulepack.badge.type);
    return evaluator.evaluate(rulepack, truthChecks, baselineRequired, achievementType);
  }

  /**
   * Produce full rulepack result
   * 
   * TRUTH vs MEANING:
   * - Measurement results from checks contain TRUTH (observedValue, displayValue)
   * - Status is computed by applying thresholds (MEANING) to measurements
   * - Achievement type is derived from check's windowType (STATIC→CORE, ROLLING→CIRCUIT)
   * 
   * NOTE: rulepackScore is now computed by ScoringPolicyV1, not Enricher.
   * Enricher produces badge facts + TruthCheckResult[] (no config fields).
   * Config is looked up at view-time via ConfigResolver.
   * 
   * Baseline is read from rulepack.badge.baseline (NONE → informational only).
   */
  enrichRulepack(
    rulepack: RulepackConfig,
    rawResults: RawRuleResult[],
  ): RulepackResult {
    logger.debug({ 
      rulepackId: rulepack.id, 
      checkCount: rawResults.length,
      baseline: rulepack.badge.baseline,
    }, 'ENRICH: rulepack start');

    // Extract rulepack-level contextKey as fallback for rules without explicit contextKey
    const rulepackContextKey = typeof rulepack.applicableWhen?.contextKey === 'string'
      ? rulepack.applicableWhen.contextKey
      : undefined;
    const badgeType = rulepack.badge.type;

    // Extract tier thresholds for LADDER rulepacks so enrichCheckResult can apply them
    const ladderThresholds = rulepack.badge.type === 'LADDER'
      ? rulepack.badge.thresholds
      : undefined;

    const truthChecks = rawResults.map(r =>
      this.enrichCheckResult(r, rulepackContextKey, badgeType, ladderThresholds),
    );

    // Derive achievement type from check's windowType
    // All checks in a rulepack should have the same windowType, use first as representative
    const primaryWindowType = rawResults.length > 0 ? rawResults[0].windowType : 'STATIC';
    const achievementType = deriveAchievementType(primaryWindowType);

    const badge = this.evaluateBadge(rulepack, truthChecks, achievementType);

    logger.debug({ 
      rulepackId: rulepack.id, 
      badgeLevel: badge.badgeLevel, 
      baselineMet: badge.baselineMet,
    }, 'ENRICH: rulepack done');

    // Compute rulepack applicability from check-level blockingStatus (single derivation point)
    const applicability = deriveRulepackApplicability(truthChecks);

    // NOTE: rulepackScore is NOT computed here - ScoringPolicyV1 owns all scoring
    // NOTE: checks contain truth only - config is looked up at view-time
    return {
      rulepackId: rulepack.id,
      pillarId: rulepack.pillarId,
      applicability,
      badge,
      // rulepackScore: omitted - computed by ScoringPolicyV1
      checks: truthChecks,
    };
  }

}

// Re-export for external use
export type { RawRuleResult };

