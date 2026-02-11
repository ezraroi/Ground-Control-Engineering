// apps/api/src/enrichment/scoring-policy.ts
// ScoringPolicyV1 - Fair, Stable, Versioned scoring
// 
// CRITICAL: This module owns ALL score computation.
// Enricher produces badge facts only; ScoringPolicy computes scores.

import type { PillarConfig } from '../domain/interfaces/pillar.js';
import type { RiskLevel } from '../domain/interfaces/rulepack.js';
import { CHECK_STATUS, BADGE_LEVEL } from '../domain/schemas/enums.js';
import type { 
  RulepackResult, 
  ReadinessStatus,
  TelemetryCoverage,
  GoNoGoPending,
  TruthCheckResult,
  RulepackBadgeResult,
} from '../domain/interfaces/snapshot.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('scoring-policy');

// Note: Momentum is now computed at view-time in momentum-calculator.ts
// to ensure scan-cadence independence

/**
 * V2: Go/No-Go pending threshold
 * Pillar is "Go/No-Go pending" when this many required items remain
 */
const GO_NO_GO_THRESHOLD = 2;

/**
 * Tier-to-score mapping for LADDER badges
 * GOLD = 100 (badge earned), SILVER = 80, BRONZE = 60, NOT_MET/NOT_EVALUATED = 0
 */
const LADDER_TIER_SCORES: Record<string, number> = {
  GOLD: 100,
  SILVER: 80,
  BRONZE: 60,
  [BADGE_LEVEL.NOT_MET]: 0,
  NOT_EVALUATED: 0,
};

/**
 * Tier hierarchy for comparison (higher = better)
 */
const LADDER_TIER_RANK: Record<string, number> = {
  GOLD: 3,
  SILVER: 2,
  BRONZE: 1,
  [BADGE_LEVEL.NOT_MET]: 0,
  PASS: 3, // PASS (gatekeeper) = GOLD equivalent
  NOT_EVALUATED: -1,
};

export interface ScoringOutput {
  scoringPolicyVersion: 'v1';
  rulepackScores: Record<string, number>;
  pillarScores: Record<string, number>;
  pillarReadiness: Record<string, ReadinessStatus>;
  pillarReadinessReasons: Record<string, string>;
  telemetryCoverage: TelemetryCoverage;
  
  // Signal coverage (how much of the required surface is evaluable)
  /** 0-100: evaluable required rulepacks / total required rulepacks */
  signalCoveragePct: number;
  /** IDs of required rulepacks that are blocked (badge = NOT_EVALUATED due to BLOCKED checks) */
  blockedRulepackIds: string[];

  // V2: Achievement metrics
  coreCount: number;
  circuitCount: number;
  
  // V2: Risk assessment
  riskLevel: RiskLevel;
  riskDrivers: string[];
  goNoGoPending: GoNoGoPending[];

  // V2: Closest win metrics (pre-computed for aggregation efficiency)
  /** True if service is exactly 1 step away from FLIGHT_READY */
  isClosestWin: boolean;
  /** Count of required rulepacks not meeting baseline */
  failingRequiredCount: number;

  /** Average of pillar scores (single source of truth — not computed elsewhere) */
  globalScore: number;
}

/**
 * ScoringPolicyV1 - The explicit fairness policy
 * 
 * Principles:
 * 1. ERROR with COLLECTOR_FAILED is score-neutral
 * 2. ERROR with NOT_APPLICABLE is excluded
 * 3. WARN is partial impact
 * 4. Rulepack score from badge + check statuses
 * 5. Pillar score is weighted aggregate
 * 
 * V2 Additions:
 * 6. Compute coreCount/circuitCount from achievement types
 * 7. Compute riskLevel (NOMINAL/WATCHLIST/HOLD) with evidence
 * 8. Compute goNoGoPending for near-mastery pillars
 */
export class ScoringPolicyV1 {
  constructor(private readonly pillars: PillarConfig[]) {}

  /**
   * Apply scoring policy to rulepack results
   * 
   * CRITICAL: ScoringPolicyV1 now OWNS rulepack score computation.
   * RulepackResult may or may not include rulepackScore field - we compute it here.
   */
  apply(rulepackResults: RulepackResult[]): ScoringOutput {
    logger.debug({ rulepackCount: rulepackResults.length }, 'SCORE: start');

    // Compute rulepack scores from badge facts
    const rulepackScores: Record<string, number> = {};
    for (const pack of rulepackResults) {
      // Compute score from badge facts (not from pack.rulepackScore)
      rulepackScores[pack.rulepackId] = this.calculateRulepackScore(pack.badge, pack.checks);
    }

    // Compute pillar scores (weighted average of rulepack scores)
    const pillarScores: Record<string, number> = {};
    const pillarReadiness: Record<string, ReadinessStatus> = {};
    const pillarReadinessReasons: Record<string, string> = {};

    // Track signal coverage across ALL pillars
    let totalRequiredCount = 0;
    let evaluableRequiredCount = 0;
    const blockedRulepackIds: string[] = [];

    for (const pillar of this.pillars) {
      const pillarRulepacks = rulepackResults.filter(r => r.pillarId === pillar.id);
      
      if (pillarRulepacks.length === 0) {
        pillarScores[pillar.id] = 0;
        pillarReadiness[pillar.id] = 'TELEMETRY_MISSING';
        pillarReadinessReasons[pillar.id] = 'No rulepacks evaluated for this pillar';
        continue;
      }

      // Simple average for now (TODO: use weights from config)
      const total = pillarRulepacks.reduce((sum, r) => sum + rulepackScores[r.rulepackId], 0);
      pillarScores[pillar.id] = Math.round(total / pillarRulepacks.length);

      // Partition required rulepacks into evaluable vs blocked
      const requiredRulepacks = pillarRulepacks.filter(r => r.badge.baselineRequired !== undefined);
      const allChecks = pillarRulepacks.flatMap(r => r.checks);
      const allNeutral = allChecks.length > 0 &&
        allChecks.every(c => c.blockingStatus === 'NEUTRAL');

      if (allNeutral) {
        // Pillar doesn't apply to this service — neutral (PRE_FLIGHT, not blocking)
        pillarReadiness[pillar.id] = 'PRE_FLIGHT';
        pillarReadinessReasons[pillar.id] = 'Pillar not applicable to this service';
        continue;
      }

      // A required rulepack is "blocked" when its badge is NOT_EVALUATED
      // (which happens when all badge-affecting checks are BLOCKED)
      const blockedRequired = requiredRulepacks.filter(
        r => r.badge.badgeLevel === 'NOT_EVALUATED'
      );
      const evaluableRequired = requiredRulepacks.filter(
        r => r.badge.badgeLevel !== 'NOT_EVALUATED'
      );

      // Track signal coverage
      totalRequiredCount += requiredRulepacks.length;
      evaluableRequiredCount += evaluableRequired.length;
      for (const rp of blockedRequired) {
        blockedRulepackIds.push(rp.rulepackId);
      }

      // Readiness logic:
      // ALL required rulepacks blocked → TELEMETRY_MISSING (truly blind)
      // ALL evaluable required baselines met → FLIGHT_READY
      // else → PRE_FLIGHT
      if (requiredRulepacks.length > 0 && blockedRequired.length === requiredRulepacks.length) {
        pillarReadiness[pillar.id] = 'TELEMETRY_MISSING';
        pillarReadinessReasons[pillar.id] =
          `All ${requiredRulepacks.length} required rulepacks blocked by missing telemetry`;
      } else if (evaluableRequired.every(r => r.badge.baselineMet)) {
        pillarReadiness[pillar.id] = 'FLIGHT_READY';
        pillarReadinessReasons[pillar.id] = blockedRequired.length > 0
          ? `All evaluable baselines met (${blockedRequired.length} blocked, score-neutral)`
          : 'All baselines met';
      } else {
        pillarReadiness[pillar.id] = 'PRE_FLIGHT';
        pillarReadinessReasons[pillar.id] = 'Some baselines not met';
      }
    }

    // Compute coverage using pre-computed blockingStatus
    const allChecks = rulepackResults.flatMap(r => r.checks);
    const telemetryCoverage: TelemetryCoverage = {
      totalRuleCount: allChecks.length,
      evaluatedRuleCount: allChecks.filter(c => c.blockingStatus === 'EVALUABLE').length,
      blockedRuleCount: allChecks.filter(c => c.blockingStatus === 'BLOCKED').length,
      notApplicableRuleCount: allChecks.filter(c => c.blockingStatus === 'NEUTRAL').length,
    };

    // V2: Compute achievement metrics (Flight Hours computed at view-time)
    const { coreCount, circuitCount } = this.computeAchievementMetrics(rulepackResults);

    // V2: Compute risk level
    const { riskLevel, riskDrivers } = this.computeRiskLevel(rulepackResults, pillarReadiness);

    // V2: Compute go/no-go pending
    const goNoGoPending = this.computeGoNoGoPending(rulepackResults, pillarReadiness);

    // V2: Compute closest win metrics (single source of truth)
    const { isClosestWin, failingRequiredCount } = this.computeClosestWin(
      rulepackResults,
      pillarReadiness
    );

    // Signal coverage: what percentage of required surface is evaluable
    const signalCoveragePct = totalRequiredCount > 0
      ? Math.round((evaluableRequiredCount / totalRequiredCount) * 100)
      : 100; // No required rulepacks = 100% coverage (nothing to miss)

    // Global score: average of pillar scores (single source of truth)
    const pillarScoreValues = Object.values(pillarScores);
    const globalScore = pillarScoreValues.length > 0
      ? Math.round(pillarScoreValues.reduce((a, b) => a + b, 0) / pillarScoreValues.length)
      : 0;

    logger.debug({ 
      coreCount, 
      circuitCount,
      riskLevel,
      isClosestWin,
      signalCoveragePct,
      globalScore,
      blockedRulepackCount: blockedRulepackIds.length,
    }, 'SCORE: done');

    return {
      scoringPolicyVersion: 'v1',
      rulepackScores,
      pillarScores,
      pillarReadiness,
      pillarReadinessReasons,
      telemetryCoverage,
      signalCoveragePct,
      blockedRulepackIds,
      coreCount,
      circuitCount,
      riskLevel,
      riskDrivers,
      goNoGoPending,
      isClosestWin,
      failingRequiredCount,
      globalScore,
    };
  }

  /**
   * V2: Compute Core/Circuit counts
   * Note: Flight Hours are computed at view-time from badge states (scan-cadence independent)
   */
  private computeAchievementMetrics(rulepackResults: RulepackResult[]): {
    coreCount: number;
    circuitCount: number;
  } {
    let coreCount = 0;
    let circuitCount = 0;

    for (const pack of rulepackResults) {
      const { badge } = pack;
      
      // Skip NOT_EVALUATED badges
      if (badge.badgeLevel === 'NOT_EVALUATED') {
        continue;
      }

      // Achievement is "earned" when baseline is met (single source of truth)
      // This is the mastery truth - no derivation from badge level
      const isEarned = badge.baselineMet;

      if (badge.achievementType === 'CORE') {
        if (isEarned) {
          coreCount++;
        }
      } else if (badge.achievementType === 'CIRCUIT') {
        if (isEarned) {
          circuitCount++;
        }
      }
    }

    logger.debug(
      { coreCount, circuitCount },
      'V2: Achievement metrics computed'
    );

    return { coreCount, circuitCount };
  }

  /**
   * V2: Compute risk level with evidence
   * 
   * Risk levels:
   * - HOLD: Critical rulepacks in TELEMETRY_MISSING or multiple high-severity FAILs
   * - WATCHLIST: Some Circuits down or approaching baseline gaps
   * - NOMINAL: Default healthy state
   */
  private computeRiskLevel(
    rulepackResults: RulepackResult[],
    _pillarReadiness: Record<string, ReadinessStatus>,
  ): { riskLevel: RiskLevel; riskDrivers: string[] } {
    const riskDrivers: string[] = [];

    // Check for HOLD conditions
    const criticalTelemetryMissing = rulepackResults.filter(pack => 
      pack.badge.baselineRequired !== undefined && pack.badge.badgeLevel === 'NOT_EVALUATED'
    );

    // Count required rulepacks with any checks not meeting threshold
    const failingRequiredRulepacks = rulepackResults.filter(pack => {
      const hasAnyNotMet = pack.checks.some(c => c.status === CHECK_STATUS.NOT_MET);
      return pack.badge.baselineRequired !== undefined && hasAnyNotMet;
    });

    // HOLD: Critical telemetry missing in required rulepacks
    if (criticalTelemetryMissing.length > 0) {
      riskDrivers.push(
        `Telemetry missing for critical rulepacks: ${criticalTelemetryMissing.map(p => p.rulepackId).join(', ')}`
      );
    }

    // HOLD: Multiple required rulepacks failing
    if (failingRequiredRulepacks.length >= 2) {
      riskDrivers.push(
        `Multiple required rulepacks failing: ${failingRequiredRulepacks.map(p => p.rulepackId).join(', ')}`
      );
    }

    if (criticalTelemetryMissing.length > 0 || failingRequiredRulepacks.length >= 2) {
      logger.info({ riskLevel: 'HOLD', riskDrivers }, 'V2: Risk level HOLD');
      return { riskLevel: 'HOLD', riskDrivers };
    }

    // Check for WATCHLIST conditions
    // Down Circuits: CIRCUIT achievements that lost their baseline
    const downCircuits = rulepackResults.filter(pack =>
      pack.badge.achievementType === 'CIRCUIT' && 
      !pack.badge.baselineMet
    );

    const failingRequiredBaselines = rulepackResults.filter(pack =>
      pack.badge.baselineRequired !== undefined && !pack.badge.baselineMet && pack.badge.badgeLevel !== 'NOT_EVALUATED'
    );

    // WATCHLIST: Down Circuits
    if (downCircuits.length > 0) {
      riskDrivers.push(
        `Circuits down: ${downCircuits.map(p => p.rulepackId).join(', ')}`
      );
    }

    // WATCHLIST: Failing required baselines (but not blocked)
    if (failingRequiredBaselines.length > 0 && failingRequiredBaselines.length <= 3) {
      riskDrivers.push(
        `Baselines not met: ${failingRequiredBaselines.map(p => p.rulepackId).join(', ')}`
      );
    }

    if (downCircuits.length > 0 || (failingRequiredBaselines.length > 0 && failingRequiredBaselines.length <= 3)) {
      logger.info({ riskLevel: 'WATCHLIST', riskDrivers }, 'V2: Risk level WATCHLIST');
      return { riskLevel: 'WATCHLIST', riskDrivers };
    }

    // NOMINAL: Default healthy state
    logger.debug({ riskLevel: 'NOMINAL' }, 'V2: Risk level NOMINAL');
    return { riskLevel: 'NOMINAL', riskDrivers: [] };
  }

  /**
   * V2: Compute Go/No-Go pending status for pillars
   * 
   * A pillar is "Go/No-Go pending" when it's within N required items of mastery
   */
  private computeGoNoGoPending(
    rulepackResults: RulepackResult[],
    pillarReadiness: Record<string, ReadinessStatus>,
  ): GoNoGoPending[] {
    const goNoGoPending: GoNoGoPending[] = [];

    for (const pillar of this.pillars) {
      // Skip if already FLIGHT_READY or TELEMETRY_MISSING
      if (pillarReadiness[pillar.id] !== 'PRE_FLIGHT') {
        continue;
      }

      // Count required rulepacks that are NOT meeting baseline
      const pillarRulepacks = rulepackResults.filter(r => r.pillarId === pillar.id);
      const failingRequired = pillarRulepacks.filter(pack =>
        pack.badge.baselineRequired !== undefined && 
        !pack.badge.baselineMet && 
        pack.badge.badgeLevel !== 'NOT_EVALUATED'
      );

      // If within threshold, mark as Go/No-Go pending
      if (failingRequired.length > 0 && failingRequired.length <= GO_NO_GO_THRESHOLD) {
        goNoGoPending.push({
          pillarId: pillar.id,
          remainingItems: failingRequired.length,
        });
        logger.debug(
          { pillarId: pillar.id, remainingItems: failingRequired.length },
          'V2: Pillar is Go/No-Go pending'
        );
      }
    }

    return goNoGoPending;
  }

  /**
   * V2: Compute "closest win" status
   * 
   * A service is a "closest win" when:
   * 1. It's in PRE_FLIGHT state (not already mastered, not blocked)
   * 2. Exactly 1 required rulepack fails to meet baseline
   * 
   * This is the single source of truth - computed once here, stored in DB,
   * and used by all aggregators without re-computation.
   */
  private computeClosestWin(
    rulepackResults: RulepackResult[],
    pillarReadiness: Record<string, ReadinessStatus>,
  ): { isClosestWin: boolean; failingRequiredCount: number } {
    // Only PRE_FLIGHT services can be closest wins
    // (FLIGHT_READY = already ready, TELEMETRY_MISSING = blocked)
    const hasPreFlight = Object.values(pillarReadiness).some(
      state => state === 'PRE_FLIGHT'
    );
    
    if (!hasPreFlight) {
      return { isClosestWin: false, failingRequiredCount: 0 };
    }

    // Count required rulepacks not meeting baseline (excluding NOT_EVALUATED)
    const failingRequiredCount = rulepackResults.filter(
      pack => 
        pack.badge.baselineRequired !== undefined && 
        !pack.badge.baselineMet && 
        pack.badge.badgeLevel !== 'NOT_EVALUATED'
    ).length;

    const isClosestWin = failingRequiredCount === 1;

    logger.debug(
      { isClosestWin, failingRequiredCount },
      'V2: Closest win computed'
    );

    return { isClosestWin, failingRequiredCount };
  }

  /**
   * Calculate rulepack score based on badge type and achieved level
   * 
   * MOVED FROM ENRICHER: Score computation is a policy concern, not enrichment.
   * This ensures all scoring logic is versioned and isolated in ScoringPolicyV1.
   */
  private calculateRulepackScore(
    badge: RulepackBadgeResult,
    checks: TruthCheckResult[],
  ): number {
    const { badgeType, badgeLevel } = badge;

    // NOT_EVALUATED = 0 (score-neutral for fairness)
    if (badgeLevel === 'NOT_EVALUATED') {
      return 0;
    }

    // LADDER badges use tier-based scoring (lowest tier wins)
    if (badgeType === 'LADDER') {
      return this.calculateLadderScore(checks, badgeLevel);
    }

    // GATEKEEPER badges: binary (100 if met, 0 if not)
    if (badgeType === 'GATEKEEPER') {
      return badge.baselineMet ? 100 : 0;
    }

    // Default fallback
    return badge.baselineMet ? 100 : 0;
  }

  /**
   * Calculate score for LADDER badge type
   * Uses "lowest tier wins" logic when multiple tiered checks exist
   * Reads check.tier (set by Enricher) — not observedValue
   */
  private calculateLadderScore(checks: TruthCheckResult[], badgeLevel: string): number {
    // Read pre-computed tier from each check (set by Enricher)
    const tieredChecks = checks.filter(c => c.tier !== undefined);

    if (tieredChecks.length > 0) {
      // Find lowest tier using LADDER_TIER_RANK
      const lowestTier = tieredChecks.reduce((lowest, check) => {
        const lowestRank = LADDER_TIER_RANK[lowest] ?? 0;
        const currentRank = LADDER_TIER_RANK[check.tier!] ?? 0;
        return currentRank < lowestRank ? check.tier! : lowest;
      }, 'GOLD');

      return LADDER_TIER_SCORES[lowestTier] ?? 0;
    }

    // Fallback: use badgeLevel (when no checks have tier, e.g. all BLOCKED)
    return LADDER_TIER_SCORES[badgeLevel] ?? 0;
  }
}
