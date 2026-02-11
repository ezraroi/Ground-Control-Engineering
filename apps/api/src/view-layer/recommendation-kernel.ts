// apps/api/src/view-layer/recommendation-kernel.ts
// Recommendation Kernel — single source of truth for shared recommendation predicates,
// canonical priority order, and focus mode boosting.
//
// Two engines consume this kernel:
// - NBU (service-level): imports predicates for candidate enumeration + scoring
// - Fleet engines (team/org): imports predicates for aggregation + sorting
//
// Adding a new recommendation type? Update:
// 1. UpgradeType enum (shared package — compiler enforces)
// 2. Vocabulary provider (compiler enforces via exhaustive switch)
// 3. CANONICAL_PRIORITY below (kernel enforces)
// 4. Enumeration predicate below (if applicable)

import type { UpgradeType, ImpactLevel, EffortLevel, FocusMode, UpgradeRecommendation } from '@ground-control/shared';
import type { RulepackConfig } from '../domain/interfaces/rulepack.js';
import { deriveCircuitState } from '../enrichment/vitality-evaluator.js';
import { getVitalityThresholdsForRulepack } from '../config/loader.js';

/**
 * Minimal rulepack badge shape required for vitality detection.
 * Compatible with both the full RulepackResult (from enrichment) and the
 * lighter RulepackResultData (from DB snapshots in fleet engines).
 */
interface VitalityCheckable {
  badge?: {
    achievementType?: string;
    lastPassedAt?: string;
    baselineMet?: boolean;
  };
}

/**
 * Minimal rulepack badge shape required for baseline gap detection.
 * Compatible with both the full RulepackResult (from enrichment) and the
 * lighter RulepackResultData (from DB snapshots in fleet engines).
 */
interface BaselineCheckable {
  badge?: {
    achievementType?: string;
    baselineRequired?: string;
    baselineMet?: boolean;
    badgeLevel?: string;
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// CANONICAL PRIORITY ORDER
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Canonical priority values for recommendation types.
 * Higher value = higher priority. Used by fleet engines as the base priority.
 *
 * "Keep the Baby Alive" takes absolute precedence:
 * 1. PROTECT_VITALITY  — save the baby (non-negotiable)
 * 2. UNBLOCK_TELEMETRY — connect instruments (can't fix what you can't see)
 * 3. REACH_BASELINE    — build the foundation
 * 4. REDUCE_FRICTION   — quick wins
 * 5. OPTIMIZE          — remaining improvements
 */
export const CANONICAL_PRIORITY: Record<UpgradeType, number> = {
  PROTECT_VITALITY: 100,
  UNBLOCK_TELEMETRY: 90,
  REACH_BASELINE: 80,
  REDUCE_FRICTION: 60,
  OPTIMIZE: 40,
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// ENUMERATION PREDICATES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Check if a Circuit needs vitality protection (DEGRADING or DOWN).
 *
 * Uses scan-cadence independent time-based evaluation via deriveCircuitState:
 * - NOMINAL: Currently healthy or within grace period
 * - DEGRADING: Problem exists but not yet critical
 * - DOWN: Problem has persisted beyond down threshold
 *
 * Single source of truth — consumed by NBU and fleet engines alike.
 */
export function needsVitalityProtection(
  pack: VitalityCheckable,
  rulepackConfig: RulepackConfig | undefined,
): boolean {
  if (pack.badge?.achievementType !== 'CIRCUIT') {
    return false;
  }

  const thresholds = getVitalityThresholdsForRulepack(rulepackConfig);
  const circuitState = deriveCircuitState(
    pack.badge.lastPassedAt,
    thresholds,
    new Date(),
    pack.badge.baselineMet,
  );

  return circuitState === 'DEGRADING' || circuitState === 'DOWN';
}

/**
 * Check if impact/effort combo qualifies as high-impact / low-effort.
 *
 * Threshold: (HIGH or MEDIUM impact) AND (SMALL or MODERATE effort).
 * Single source of truth — consumed by NBU friction generator and fleet engines.
 */
export function isHighImpactLowEffort(
  impact: ImpactLevel | undefined,
  effort: EffortLevel | undefined,
): boolean {
  const isHighImpact = impact === 'HIGH' || impact === 'MEDIUM';
  const isLowEffort = effort === 'SMALL' || effort === 'MODERATE';
  return isHighImpact && isLowEffort;
}

/**
 * Check if a rulepack qualifies as a baseline gap (REACH_BASELINE candidate).
 *
 * A rulepack is a baseline gap when:
 * 1. It has a badge (was evaluated)
 * 2. It was not skipped (badgeLevel is not NOT_EVALUATED)
 * 3. Its baseline is required but not met
 * 4. It is NOT a CIRCUIT (Circuits are exclusively handled by PROTECT_VITALITY)
 *
 * Single source of truth — consumed by NBU and fleet engines alike.
 */
export function isBaselineGapCandidate(pack: BaselineCheckable): boolean {
  if (!pack.badge) return false;
  if (pack.badge.badgeLevel === 'NOT_EVALUATED') return false;
  if (pack.badge.baselineRequired === undefined) return false;
  if (pack.badge.baselineMet) return false;
  if (pack.badge.achievementType === 'CIRCUIT') return false;
  return true;
}

// ═══════════════════════════════════════════════════════════════════════════════
// RULEPACK CLASSIFICATION (MUTUAL EXCLUSION)
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Mutually exclusive rulepack classification for fleet engines.
 *
 * - BASELINE: Rulepack has a required baseline that is not met (CORE only).
 * - VITALITY: Circuit is DEGRADING or DOWN and needs protection.
 * - RULE_LEVEL: Neither — individual rules are evaluated for REDUCE_FRICTION / OPTIMIZE.
 *
 * Telemetry (BLOCKED checks) is handled independently per-check, not per-rulepack.
 */
export type RulepackCategory = 'BASELINE' | 'VITALITY' | 'RULE_LEVEL';

/**
 * Classify a rulepack into exactly one category.
 *
 * Priority: BASELINE > VITALITY > RULE_LEVEL (if/else if chain).
 * This prevents a rulepack from appearing in multiple recommendation types:
 * once classified as BASELINE, none of its rules leak into REDUCE_FRICTION.
 *
 * Single source of truth — consumed by both fleet engines (team + org).
 */
export function classifyRulepack(
  pack: BaselineCheckable & VitalityCheckable,
  rulepackConfig: RulepackConfig | undefined,
): RulepackCategory {
  if (isBaselineGapCandidate(pack)) return 'BASELINE';
  if (needsVitalityProtection(pack, rulepackConfig)) return 'VITALITY';
  return 'RULE_LEVEL';
}

// ═══════════════════════════════════════════════════════════════════════════════
// FOCUS MODE BOOST
// ═══════════════════════════════════════════════════════════════════════════════

const FOCUS_TAGS: Record<FocusMode, string[]> = {
  REDUCE_FRICTION: ['better-dx', 'cost-efficiency'],
  SHIP_FASTER: ['faster-delivery', 'change-confidence'],
  BREAK_LESS: ['faster-recovery', 'safer-deploys'],
  BASELINE_READY: [], // Special handling below
};

/**
 * Apply focus mode priority boost to a flat list of recommendations.
 *
 * - BASELINE_READY: +50 boost for UNBLOCK_TELEMETRY and REACH_BASELINE
 * - Other modes: +30 boost for recommendations whose tags match the mode's focus tags
 *
 * Uses generic to preserve extended properties (e.g., recommendationKey, affectedServicesCount).
 */
export function applyFocusModeBoost<T extends UpgradeRecommendation>(
  recommendations: T[],
  focusMode: FocusMode,
): T[] {
  return recommendations.map(rec => {
    let boost = 0;

    if (focusMode === 'BASELINE_READY') {
      if (rec.type === 'UNBLOCK_TELEMETRY' || rec.type === 'REACH_BASELINE') {
        boost = 50;
      }
    } else {
      const tags = rec.tags ?? [];
      const matches = tags.some(tag =>
        FOCUS_TAGS[focusMode].some(ft => tag.toLowerCase().includes(ft)),
      );
      if (matches) {
        boost = 30;
      }
    }

    return { ...rec, priority: (rec.priority ?? 0) + boost };
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// FLEET-LEVEL TYPE DIVERSITY
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Apply type diversity cap to a fleet-level recommendation list.
 * Ensures no single UpgradeType dominates the coaching summary.
 *
 * At fleet level (org/team), the audience needs to see the landscape of issue
 * types, not just the loudest category. Priority defines display ORDER, not
 * EXCLUSION. This function guarantees each type with candidates gets fair
 * representation before any type gets additional slots.
 *
 * Config-agnostic and scale-independent: works regardless of how many
 * rulepacks, circuits, or services are configured.
 *
 * Service-level (NBU) is NOT affected — it uses strict priority with no cap.
 *
 * Input MUST be pre-sorted by priority (highest first).
 * Output preserves the input ordering within each type.
 *
 * Algorithm:
 * 1. Count how many distinct types have candidates
 * 2. Compute maxPerType = ceil(max / typesWithCandidates)
 * 3. Walk the sorted list, keeping at most maxPerType per type
 * 4. Return the first `max` items
 */
export function applyTypeDiversityCap<T extends { type: UpgradeType }>(
  sorted: T[],
  max: number,
): T[] {
  if (sorted.length === 0 || max <= 0) {
    return [];
  }

  const typesWithCandidates = new Set(sorted.map(r => r.type)).size;
  const maxPerType = Math.ceil(max / typesWithCandidates);

  const typeCounts = new Map<UpgradeType, number>();
  const result: T[] = [];

  for (const item of sorted) {
    const count = typeCounts.get(item.type) ?? 0;
    if (count < maxPerType) {
      result.push(item);
      typeCounts.set(item.type, count + 1);
      if (result.length >= max) {
        break;
      }
    }
  }

  return result;
}
