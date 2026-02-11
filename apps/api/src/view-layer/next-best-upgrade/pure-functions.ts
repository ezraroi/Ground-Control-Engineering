// apps/api/src/view-layer/next-best-upgrade/pure-functions.ts
// Pure functions for the Next Best Upgrade algorithm
// These are stateless, side-effect-free functions that can be unit tested in isolation

import type { EvaluationSnapshot, RulepackResult, TruthCheckResult, ReadinessStatus } from '../../domain/interfaces/snapshot.js';
import type { UpgradeType, ImpactLevel, EffortLevel } from '@ground-control/shared';
import type { SpotlightConfig } from '../../config/spotlight-schemas.js';
import type { FocusModeConfig } from '../../config/focus-mode-schemas.js';
import type { RulepackConfig } from '../../domain/interfaces/rulepack.js';
import type { RawCandidate, ScoredCandidate, SpotlightMatchResult, ReadinessConfig } from './types.js';

// Import and re-export shared predicates from the kernel so existing NBU imports remain stable
import { needsVitalityProtection } from '../recommendation-kernel.js';
export { needsVitalityProtection };

/**
 * Check if a rulepack is blocking telemetry for a required baseline
 */
export function isBlockingTelemetryForBaseline(
  pack: RulepackResult,
  check: TruthCheckResult,
  readinessConfig: ReadinessConfig,
): boolean {
  return (
    check.blockingStatus === 'BLOCKED' &&
    readinessConfig.isRulepackRequiredForPillar(pack.pillarId, pack.rulepackId)
  );
}

/**
 * Check if any Circuit across the snapshot needs vitality protection (DEGRADING or DOWN)
 * 
 * Reuses needsVitalityProtection (which delegates to deriveCircuitState in enrichment)
 * to ensure the damper and vitality candidate generation use the SAME logic.
 * 
 * Single source of truth: same function determines "does any circuit need protection"
 * for both the 0.1x damper and vitality candidate enumeration.
 */
export function computeAnyCircuitNeedsProtection(
  snapshot: EvaluationSnapshot,
  rulepacks: RulepackConfig[],
): boolean {
  return snapshot.rulepackResults.some(pack => {
    const config = rulepacks.find(r => r.id === pack.rulepackId);
    return needsVitalityProtection(pack, config);
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// SCORING MATH: How valuable is each fix?
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Impact weight mapping (from spec)
 */
const IMPACT_WEIGHT: Record<ImpactLevel, number> = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

/**
 * Effort weight mapping (from spec)
 * Higher values = more effort = lower leverage
 */
const EFFORT_WEIGHT: Record<EffortLevel, number> = {
  SMALL: 1.0,
  MODERATE: 1.6,
  SIGNIFICANT: 2.4,
};

/**
 * Calculate confidence weight from telemetry coverage
 * Clamped to [0.3, 1.0] to prevent collapse to zero
 */
export function calculateConfidenceWeight(snapshot: EvaluationSnapshot): number {
  const { telemetryCoverage } = snapshot;
  if (telemetryCoverage.totalRuleCount === 0) return 0.3;
  
  const coveragePct = telemetryCoverage.evaluatedRuleCount / telemetryCoverage.totalRuleCount;
  return Math.max(0.3, Math.min(1.0, coveragePct));
}

/**
 * Calculate base leverage score
 * Formula: (impactWeight / effortWeight) * confidenceWeight
 */
export function calculateBaseLeverage(
  impact: ImpactLevel | undefined,
  effort: EffortLevel | undefined,
  confidence: number,
): number {
  const impactWeight = IMPACT_WEIGHT[impact ?? 'MEDIUM'];
  const effortWeight = EFFORT_WEIGHT[effort ?? 'MODERATE'];
  
  return (impactWeight / effortWeight) * confidence;
}

/**
 * Check if service is in telemetry missing state
 */
export function isServiceTelemetryMissing(snapshot: EvaluationSnapshot): boolean {
  return Object.values(snapshot.pillarReadiness).some(
    (state: ReadinessStatus) => state === 'TELEMETRY_MISSING'
  );
}

/**
 * Check if candidate tags match focus mode boost tags
 * Uses exact matching for precise control over tag boosts
 */
function matchesTagBoost(tags: string[] | undefined, boostTags: string[]): boolean {
  if (!tags || tags.length === 0 || boostTags.length === 0) return false;
  
  return tags.some(tag => boostTags.includes(tag));
}

/**
 * Calculate all multipliers for a candidate
 * 
 * Priority cascade (sealed model):
 * 1. Save the baby          (PROTECT_VITALITY)   -- non-negotiable 0.1x damper on others
 * 2. Connect instruments    (UNBLOCK_TELEMETRY)  -- 10x boost
 * 3. Build the foundation   (REACH_BASELINE)     -- 2.5x closest win, 2.0x Go/No-Go
 * 4. Reduce friction        (REDUCE_FRICTION)    -- 1.0x base
 * 5. Optimize               (OPTIMIZE)           -- 1.0x base
 * 
 * @param candidate - The upgrade candidate being scored
 * @param anyCircuitNeedsProtection - Pre-computed flag from computeAnyCircuitNeedsProtection
 * @param snapshot - Current evaluation snapshot
 * @param focusModeConfig - Focus mode configuration loaded from YAML (optional)
 * @param spotlightMatch - Spotlight match result (optional)
 */
export function calculateMultipliers(
  candidate: RawCandidate,
  anyCircuitNeedsProtection: boolean,
  snapshot: EvaluationSnapshot,
  focusModeConfig?: FocusModeConfig,
  spotlightMatch?: SpotlightMatchResult,
): number {
  let multiplier = 1.0;
  
  // HARD CONSTRAINT: Vitality protection is non-negotiable ("Keep the Baby Alive")
  // When any Circuit needs protection, non-vitality candidates cannot compete.
  // This ensures PROTECT_VITALITY always wins regardless of other multipliers.
  // Rationale: when the baby is dying, you save the baby before connecting more instruments.
  if (anyCircuitNeedsProtection && candidate.type !== 'PROTECT_VITALITY') {
    multiplier *= 0.1;
  }
  
  // 1. Telemetry blocking baseline multiplier (10x when service is telemetry missing)
  // Only UNBLOCK_TELEMETRY candidates blocking baselines get the boost.
  // Confidence weight already handles reduced visibility for other candidates.
  if (isServiceTelemetryMissing(snapshot) &&
      candidate.type === 'UNBLOCK_TELEMETRY' &&
      candidate.blocksBaseline) {
    multiplier *= 10.0;
  }
  
  // 2. Closest win bias (2.5x)
  if (candidate.isClosestWin) {
    multiplier *= 2.5;
  }
  
  // 3. Completes Go/No-Go bias (2.0x)
  if (candidate.completesGoNoGo) {
    multiplier *= 2.0;
  }
  
  // 4. Vitality protection bias (2.2x when Circuits need protection)
  if (anyCircuitNeedsProtection && candidate.type === 'PROTECT_VITALITY') {
    multiplier *= 2.2;
  }
  
  // 5. Focus mode multipliers (from YAML config)
  if (focusModeConfig) {
    const { categoryMultipliers, tagBoost, tagBoostMultiplier } = focusModeConfig;
    
    // Category multiplier
    switch (candidate.type) {
      case 'UNBLOCK_TELEMETRY':
        multiplier *= categoryMultipliers.unblock_telemetry;
        break;
      case 'REACH_BASELINE':
        multiplier *= categoryMultipliers.reach_baseline;
        break;
      case 'PROTECT_VITALITY':
        multiplier *= categoryMultipliers.protect_vitality;
        break;
      case 'REDUCE_FRICTION':
        multiplier *= categoryMultipliers.reduce_friction;
        break;
      case 'OPTIMIZE':
        multiplier *= categoryMultipliers.optimize;
        break;
    }
    
    // Tag boost (using configured multiplier if candidate has matching tags)
    if (matchesTagBoost(candidate.tags, tagBoost)) {
      multiplier *= tagBoostMultiplier;
    }
  }
  
  // 6. Spotlight multiplier (if spotlight is active and matches)
  if (spotlightMatch?.matched) {
    multiplier *= spotlightMatch.multiplier;
  }
  
  return multiplier;
}

// ═══════════════════════════════════════════════════════════════════════════════
// SELECTION LOGIC: Which one wins?
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Category priority order (lower = higher priority)
 * Used as last-resort lexicographic ordering
 */
/**
 * V3.1 sealed priority order (lower = higher priority)
 * Used as last-resort lexicographic ordering in tie-breaks
 * 
 * Sealed model -- "Keep the Baby Alive" takes absolute precedence:
 * 1. Protect vitality  (save the baby -- non-negotiable)
 * 2. Unblock telemetry (connect instruments -- can't fix what you can't see)
 * 3. Reach baseline    (build the foundation)
 * 4. Reduce friction   (quick wins)
 * 5. Optimize          (remaining improvements)
 */
const CATEGORY_PRIORITY: Record<UpgradeType, number> = {
  PROTECT_VITALITY: 1,
  UNBLOCK_TELEMETRY: 2,
  REACH_BASELINE: 3,
  REDUCE_FRICTION: 4,
  OPTIMIZE: 5,
};

/**
 * Impact priority order (higher = higher priority)
 */
const IMPACT_PRIORITY: Record<ImpactLevel, number> = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

/**
 * Effort priority order (lower effort = higher priority)
 */
const EFFORT_PRIORITY: Record<EffortLevel, number> = {
  SMALL: 3,
  MODERATE: 2,
  SIGNIFICANT: 1,
};

/**
 * Threshold for considering scores "equal" for tie-breaking
 */
const SCORE_TIE_THRESHOLD = 0.01;

/**
 * Compare two candidates for sorting
 * Returns negative if a should come before b, positive if b should come before a
 * 
 * Tie-breaking order:
 * 1. Score (higher first)
 * 2. completesGoNoGo (true first)
 * 3. isClosestWin (true first)
 * 4. Impact (HIGH > MEDIUM > LOW)
 * 5. Effort (S < M < L)
 * 6. Confidence (higher first)
 * 7. Lexicographic: (categoryPriority, pillarId, rulepackId, ruleId)
 */
export function compareCandidates(a: ScoredCandidate, b: ScoredCandidate): number {
  // 1. Score (higher first) - only apply tie-breakers if scores are within threshold
  const scoreDiff = b.score - a.score;
  if (Math.abs(scoreDiff) > SCORE_TIE_THRESHOLD) {
    return scoreDiff;
  }
  
  // Scores are effectively tied - apply tie-breakers
  
  // 2. completesGoNoGo (true first)
  if (a.completesGoNoGo !== b.completesGoNoGo) {
    return a.completesGoNoGo ? -1 : 1;
  }
  
  // 3. isClosestWin (true first)
  if (a.isClosestWin !== b.isClosestWin) {
    return a.isClosestWin ? -1 : 1;
  }
  
  // 4. Impact (HIGH > MEDIUM > LOW)
  const aImpact = IMPACT_PRIORITY[a.impact ?? 'MEDIUM'];
  const bImpact = IMPACT_PRIORITY[b.impact ?? 'MEDIUM'];
  if (aImpact !== bImpact) {
    return bImpact - aImpact;
  }
  
  // 5. Effort (S < M < L, lower is better)
  const aEffort = EFFORT_PRIORITY[a.effort ?? 'MODERATE'];
  const bEffort = EFFORT_PRIORITY[b.effort ?? 'MODERATE'];
  if (aEffort !== bEffort) {
    return bEffort - aEffort;
  }
  
  // 6. Confidence (higher first)
  if (a.confidence !== b.confidence) {
    return b.confidence - a.confidence;
  }
  
  // 7. Lexicographic ordering for determinism
  // 7a. Category priority
  const aCat = CATEGORY_PRIORITY[a.type];
  const bCat = CATEGORY_PRIORITY[b.type];
  if (aCat !== bCat) {
    return aCat - bCat;
  }
  
  // 7b. pillarId
  const pillarCompare = a.pillarId.localeCompare(b.pillarId);
  if (pillarCompare !== 0) {
    return pillarCompare;
  }
  
  // 7c. rulepackId
  const rulepackCompare = a.rulepackId.localeCompare(b.rulepackId);
  if (rulepackCompare !== 0) {
    return rulepackCompare;
  }
  
  // 7d. ruleId (may be undefined)
  const aRuleId = a.ruleId ?? '';
  const bRuleId = b.ruleId ?? '';
  return aRuleId.localeCompare(bRuleId);
}

/**
 * Check if two scores are effectively equal (within threshold)
 */
export function scoresEffectivelyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= SCORE_TIE_THRESHOLD;
}

// ═══════════════════════════════════════════════════════════════════════════════
// SPOTLIGHT MATCHING: Match candidates against active spotlight
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Default result when no spotlight is active or candidate doesn't match
 */
const NO_MATCH_RESULT: SpotlightMatchResult = {
  matched: false,
  multiplier: 1.0,
};

/**
 * Match a candidate against the active spotlight
 * 
 * Matching uses "matchAny" semantics - candidate matches if ANY of these are true:
 * - candidate.pillarId is in matchAny.pillarIds
 * - candidate.rulepackId is in matchAny.rulepackIds
 * - candidate.ruleId is in matchAny.ruleIds
 * - any of candidate.tags overlaps with matchAny.tags
 * 
 * @param candidate - The upgrade candidate to check
 * @param activeSpotlight - The currently enabled spotlight (null if none)
 * @returns SpotlightMatchResult with match status and multiplier
 */
export function matchCandidateToSpotlight(
  candidate: RawCandidate,
  activeSpotlight: SpotlightConfig | null,
): SpotlightMatchResult {
  // No active spotlight = no match
  if (!activeSpotlight) {
    return NO_MATCH_RESULT;
  }
  
  const { matchAny } = activeSpotlight;
  
  // Check pillarIds match
  const pillarMatch = matchAny.pillarIds?.includes(candidate.pillarId) ?? false;
  
  // Check rulepackIds match
  const rulepackMatch = matchAny.rulepackIds?.includes(candidate.rulepackId) ?? false;
  
  // Check ruleIds match (only if candidate has a ruleId)
  const ruleMatch = candidate.ruleId 
    ? (matchAny.ruleIds?.includes(candidate.ruleId) ?? false)
    : false;
  
  // Check tags match (any overlap)
  const tagMatch = candidate.tags?.some(
    candidateTag => matchAny.tags?.includes(candidateTag)
  ) ?? false;
  
  // matchAny semantics: ANY match succeeds
  const matched = pillarMatch || rulepackMatch || ruleMatch || tagMatch;
  
  if (matched) {
    return {
      matched: true,
      spotlightId: activeSpotlight.id,
      spotlightTitle: activeSpotlight.title,
      multiplier: activeSpotlight.multiplier,
    };
  }
  
  return NO_MATCH_RESULT;
}
