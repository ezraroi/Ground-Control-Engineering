// packages/shared/src/types/evaluation.ts
// Evaluation snapshot types for API responses
//
// DESIGN: Truth vs. Configuration Separation
// - TruthCheckResult: What was observed (stored in DB snapshot)
// - ViewCheckResult: Truth + config hydrated at view-time (returned to UI)
// - This ensures engineers always see current guidance

import type {
  CheckStatus,
  ErrorKind,
  BadgeType,
  BadgeLevel,
  ReadinessStatus,
  ImpactLevel,
  EffortLevel,
  AchievementType,
  RiskLevel,
  CheckEvidence,
  BlockingStatus,
} from './check.js';

/**
 * Truth check result - what was observed at scan time
 * 
 * This is stored in EvaluationSnapshot (DB). Contains only TRUTH:
 * - Identity keys for config lookup
 * - Evaluation result (status, observedValue, displayValue)
 * - Blocking semantics (derived from truth)
 * - Evidence (verification data)
 * 
 * Configuration fields are NOT stored - looked up at view-time.
 */
export interface TruthCheckResult {
  // Identity (required for config lookup)
  ruleId: string;
  checkId: string;
  pillarId: string;
  rulepackId: string;

  // Truth (what was observed)
  status: CheckStatus;
  observedValue: unknown;
  /** Human-readable summary of the observed value (for UI display) */
  displayValue: string;
  message?: string;
  
  /**
   * Per-rule tier for LADDER badges (Step 3: Meaning in unified model)
   * Only set for LADDER badge rules where threshold produced a tier.
   * - GOLD/SILVER/BRONZE: Value met the corresponding tier threshold
   * - FAIL: Value exceeded all tier thresholds
   * 
   * Step 4 (Aggregation) uses MIN across all rule tiers to determine badge level.
   */
  tier?: 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET';

  // Blocking semantics (derived from truth)
  blockingStatus: BlockingStatus;
  errorKind?: ErrorKind;
  missingContextKey?: string;

  // Collector identification
  collector?: string;

  // Evidence (verification data from check)
  evidence?: CheckEvidence;
}

/**
 * View check result - returned to UI with config hydrated
 * 
 * Extends TruthCheckResult with configuration fields looked up from YAML.
 * This ensures engineers always see the current best guidance.
 */
export interface ViewCheckResult extends TruthCheckResult {
  // Badge evaluation role (derived from config at view-time)
  /** Whether this rule contributed to badge determination (GATEKEEPER: rule.blocking !== false; LADDER: always true) */
  affectsBadge: boolean;

  // Config (looked up at view-time from YAML)
  /** Human-readable name for UI display */
  name?: string;
  /** Why this matters - risk/cost explanation */
  implication?: string;
  /** How to fix - practical guidance */
  remediation?: string;
  /** Impact level for prioritization */
  impact?: ImpactLevel;
  /** Effort estimate for prioritization */
  effort?: EffortLevel;
  /** Tags for filtering and grouping */
  tags?: string[];
  /** What to show when telemetry is missing */
  missingSignalText?: string;
}

export interface RulepackBadgeResult {
  rulepackId: string;
  pillarId: string;
  badgeType: BadgeType;
  badgeLevel: BadgeLevel;
  /** Achievement type classification (Core/Circuit) */
  achievementType: AchievementType;
  baselineRequired?: BadgeLevel;
  baselineMet: boolean;
  rationale?: string;
}

/** V2: Go/No-Go pending status for a pillar */
export interface GoNoGoPending {
  pillarId: string;
  remainingItems: number;
}

/**
 * Rulepack result - stored in EvaluationSnapshot (DB)
 * Contains badge facts and truth-only check results.
 */
export interface RulepackResult {
  rulepackId: string;
  pillarId: string;
  badge: RulepackBadgeResult;
  /** Rulepack score - computed by ScoringPolicyV1 */
  rulepackScore?: number;
  /** Check results containing truth only */
  checks: TruthCheckResult[];
}

/**
 * View rulepack result - returned to UI with config hydrated
 * Extends RulepackResult with ViewCheckResult instead of TruthCheckResult.
 */
export interface ViewRulepackResult extends Omit<RulepackResult, 'checks'> {
  /** Check results with config fields hydrated */
  checks: ViewCheckResult[];
}

export interface TelemetryCoverage {
  evaluatedRuleCount: number;
  totalRuleCount: number;
  blockedRuleCount: number;
  notApplicableRuleCount: number;
}

export interface EvaluationSnapshot {
  serviceId: string;
  timestamp: string;
  scoringPolicyVersion: string;
  telemetryCoverage: TelemetryCoverage;
  pillarScores: Record<string, number>;
  pillarReadiness: Record<string, ReadinessStatus>;
  pillarReadinessReasons?: Record<string, string>;
  rulepackResults: RulepackResult[];
  contextErrors: Record<string, { kind: ErrorKind; message: string }>;
  
  // V2: Achievement metrics
  /** Count of earned Cores (permanent badges) */
  coreCount: number;
  /** Count of nominal Circuits (windowed badges) */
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
}
