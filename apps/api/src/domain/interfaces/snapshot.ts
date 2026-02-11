// apps/api/src/domain/interfaces/snapshot.ts
// Evaluation snapshot - the immutable record
//
// DESIGN: Truth vs. Configuration Separation
// - Check: Measures and returns observedValue (truth) - NO status/judgment
// - Enricher: Applies thresholds from YAML to determine status (meaning)
// - TruthCheckResult: Stores the enriched result (observedValue + computed status)
// - Configuration fields (implication, remediation, etc.) are looked up from YAML at view-time

import type { ErrorKind } from './context.js';
import type { BadgeType, BadgeLevel, AchievementType, RiskLevel } from './rulepack.js';
import type { CheckEvidence, BlockingStatus } from './check.js';
import type { RulepackApplicability } from '../schemas/enums.js';

/**
 * Check status - computed by enricher from threshold application
 * 
 * NOTE: This is NOT produced by the check. Checks only measure (observedValue).
 * The enricher applies thresholds from YAML config to compute this status.
 */
type CheckStatus = 'PASS' | 'NOT_MET' | 'WARN' | 'ERROR';

/**
 * Readiness status for a pillar
 * Answers: "Based on current evaluation, is this pillar ready?"
 */
export type ReadinessStatus = 'FLIGHT_READY' | 'PRE_FLIGHT' | 'TELEMETRY_MISSING';

/**
 * Truth check result - stored in EvaluationSnapshot (DB)
 * 
 * Contains the enriched evaluation result:
 * - Identity keys for config lookup
 * - Measurement from check (observedValue, displayValue)
 * - Status computed by enricher (from applying threshold to observedValue)
 * - Blocking semantics (derived from measurement error)
 * - Evidence (verification data from check)
 * 
 * TRUTH vs MEANING:
 * - observedValue/displayValue: Raw measurement from check (TRUTH)
 * - status: Computed by enricher applying threshold from YAML (MEANING)
 * 
 * Does NOT contain configuration (looked up at view-time):
 * - name, implication, remediation (coaching narrative)
 * - impact, effort (prioritization metadata)
 * - tags, missingSignalText (categorization)
 */
export interface TruthCheckResult {
  // Identity (required for config lookup)
  ruleId: string;
  checkId: string;
  pillarId: string;
  rulepackId: string;

  // Measurement from check (observedValue) + status from enricher (threshold application)
  /** Status computed by enricher from applying threshold to observedValue */
  status: CheckStatus;
  /** Raw measurement from check */
  observedValue: unknown;
  /** Human-readable summary of the observed value (for UI display) */
  displayValue: string;
  message?: string;
  
  /**
   * Per-rule tier for LADDER badges (Step 3: Meaning in unified model)
   * Only set for LADDER badge rules where threshold produced a tier.
   * - GOLD/SILVER/BRONZE: Value met the corresponding tier threshold
   * - NOT_MET: Value exceeded all tier thresholds
   * 
   * Step 4 (Aggregation) uses MIN across all rule tiers to determine badge level.
   */
  tier?: 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET';

  // Blocking semantics (derived from truth)
  /**
   * Pre-computed blocking status (set during enrichment)
   * - EVALUABLE: Check ran (PASS/NOT_MET/WARN)
   * - BLOCKED: COLLECTOR_FAILED (telemetry missing, blocks readiness)
   * - NEUTRAL: NOT_APPLICABLE (excluded from evaluation)
   */
  blockingStatus: BlockingStatus;
  errorKind?: ErrorKind;
  missingContextKey?: string;

  // Collector identification
  /** Context key identifying the collector (e.g., 'datadog', 'git', 'ci') */
  collector?: string;

  // Evidence (verification data from check)
  /** Evidence V2: Extended evidence for verification and debugging (passthrough from check) */
  evidence?: CheckEvidence;
}

/**
 * Badge result for a rulepack
 */
export interface RulepackBadgeResult {
  rulepackId: string;
  pillarId: string;
  badgeType: BadgeType;
  badgeLevel: BadgeLevel;
  
  /**
   * V2: Achievement type classification
   * - CORE: Permanent achievement (foundation)
   * - CIRCUIT: Temporary, windowed achievement (vitality)
   */
  achievementType: AchievementType;
  
  /**
   * The minimum badge level required for readiness (from rulepack badge config).
   * Undefined when baseline is NONE (rulepack intentionally not blocking Flight Readiness).
   */
  baselineRequired?: BadgeLevel;
  
  /**
   * Whether the achieved badge level meets the baseline requirement.
   * Only meaningful when baselineRequired is defined.
   */
  baselineMet: boolean;
  
  rationale?: string;
  
  /**
   * V3: For CIRCUIT achievements - timestamp when baselineMet was last true
   * 
   * TRUTH vs MEANING (Scan-Cadence Independence):
   * - This is TRUTH: ISO timestamp stored at scan-time
   * - CircuitState (NOMINAL/DEGRADING/DOWN) is MEANING: derived at view-time from
   *   (now - lastPassedAt) using hour-based thresholds (VitalityThresholds)
   * - Duration in hours is independent of scan frequency
   * 
   * Core Design Principle:
   * > "Truth is window-based and deterministic at scan time; scan cadence must not change outcomes."
   * 
   * By storing a timestamp (not a scan count), the same real-world situation
   * produces the same CircuitState regardless of how often we scan.
   * 
   * Only meaningful when achievementType === 'CIRCUIT'.
   * Undefined when:
   * - CORE achievement (not applicable)
   * - Currently passing (baselineMet === true in current scan)
   * - Never passed (no historical pass found)
   */
  lastPassedAt?: string;
}

/**
 * V2: Go/No-Go pending status for a pillar
 */
export interface GoNoGoPending {
  pillarId: string;
  remainingItems: number;
}

/**
 * Complete rulepack evaluation result - stored in EvaluationSnapshot (DB)
 * 
 * TYPE BOUNDARY:
 * - Enricher produces RulepackResult with badge facts + TruthCheckResult[] (no config)
 * - ScoringPolicyV1 consumes RulepackResult and produces ScoringOutput with scores
 * - View layer hydrates config from YAML to produce ViewRulepackResult
 * 
 * This separation ensures:
 * - Scoring logic is versioned and isolated from enrichment
 * - Configuration is always current (not stored in snapshots)
 */
export interface RulepackResult {
  rulepackId: string;
  pillarId: string;
  /**
   * Rulepack-level applicability derived from check-level blockingStatus.
   * Single derivation point — all consumers read this field instead of
   * re-computing allNeutral/hasBlocked inline.
   */
  applicability: RulepackApplicability;
  badge: RulepackBadgeResult;
  /** 
   * @deprecated Field is computed by ScoringPolicyV1, not included in Enricher output.
   * When reading from Enricher, this will be undefined.
   * When reading from ScoringOutput.rulepackScores, use rulepackId as key.
   */
  rulepackScore?: number;
  /** Check results containing truth only (no config fields) */
  checks: TruthCheckResult[];
}

/**
 * Type alias for Enricher output - makes the boundary explicit
 * The Enricher produces RulepackResult WITHOUT rulepackScore
 */
export type EnrichedRulepackResult = Omit<RulepackResult, 'rulepackScore'>;

/**
 * Telemetry coverage metrics
 */
export interface TelemetryCoverage {
  evaluatedRuleCount: number;
  totalRuleCount: number;
  blockedRuleCount: number;
  notApplicableRuleCount: number;
}

/**
 * The immutable evaluation snapshot - stored in DB
 */
export interface EvaluationSnapshot {
  serviceId: string;
  timestamp: string;
  scoringPolicyVersion: string;

  // Coverage / fairness
  telemetryCoverage: TelemetryCoverage;

  // Pillar-level aggregation
  pillarScores: Record<string, number>;
  pillarReadiness: Record<string, ReadinessStatus>;
  pillarReadinessReasons?: Record<string, string>;

  // Rulepack-level details
  rulepackResults: RulepackResult[];

  // Signal coverage
  /** 0-100: evaluable required rulepacks / total required rulepacks */
  signalCoveragePct: number;
  /** IDs of required rulepacks that are blocked (badge = NOT_EVALUATED due to BLOCKED checks) */
  blockedRulepackIds: string[];

  // Resilience metadata
  contextErrors: Record<string, { kind: ErrorKind; message: string }>;

  // V2: Achievement metrics
  /** Count of earned Cores (permanent badges) */
  coreCount: number;
  /** Count of nominal Circuits (windowed badges with baselineMet) */
  circuitCount: number;

  // V2: Risk assessment
  /** Service risk level */
  riskLevel: RiskLevel;
  /** Evidence for risk level (why HOLD/WATCHLIST) */
  riskDrivers: string[];
  /** Pillars that are close to readiness (Go/No-Go pending) */
  goNoGoPending?: GoNoGoPending[];

  // V2: Closest win metrics (pre-computed for aggregation efficiency)
  /** True if service is exactly 1 step away from FLIGHT_READY */
  isClosestWin: boolean;
  /** Count of required rulepacks not meeting baseline */
  failingRequiredCount: number;

  /** Average of pillar scores — computed by ScoringPolicyV1 (single source of truth) */
  globalScore: number;
}
