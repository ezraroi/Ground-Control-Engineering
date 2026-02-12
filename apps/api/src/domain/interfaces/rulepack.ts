// apps/api/src/domain/interfaces/rulepack.ts
// Rulepack configuration interfaces
//
// TRUTH vs MEANING SEPARATION:
// - Check = TRUTH: Measures and returns observed facts
// - Rulepack = MEANING: Defines thresholds that determine pass/fail
// - achievementType is DERIVED from check's windowType, not declared here

import type { RuleLink } from '../../config/schemas.js';

/**
 * Badge types - how mastery is measured
 * 
 * - GATEKEEPER: Binary pass/fail based on threshold
 * - LADDER: Tiered achievement (GOLD/SILVER/BRONZE) based on thresholds
 */
export type BadgeType = 'GATEKEEPER' | 'LADDER';

/**
 * Badge levels - the achievement tiers + evaluation status
 */
export type BadgeLevel = 
  | 'PASS'          // Gatekeeper: met threshold
  | 'NOT_MET'       // Gatekeeper: below threshold
  | 'BRONZE'        // Ladder: first tier
  | 'SILVER'        // Ladder: second tier  
  | 'GOLD'          // Ladder: highest tier
  | 'NOT_EVALUATED';// All types: cannot evaluate (telemetry missing)

/**
 * Achievement type (V2) - Core/Circuit model
 * - CORE: Permanent achievement (foundation)
 * - CIRCUIT: Temporary, windowed achievement (vitality)
 */
export type AchievementType = 'CORE' | 'CIRCUIT';

/**
 * Risk level (V2) - Service/Team urgency state
 * - NOMINAL: Default healthy state
 * - WATCHLIST: Needs attention (medium urgency)
 * - HOLD: Requires immediate action (high urgency)
 */
export type RiskLevel = 'NOMINAL' | 'WATCHLIST' | 'HOLD';

/**
 * V3: Thresholds for deriving CircuitState from time since last pass
 * 
 * SCAN-CADENCE INDEPENDENCE:
 * The same real-world situation must produce the same CircuitState regardless
 * of how often we scan. This is achieved by using TIME (hours) not scan count.
 * 
 * TRUTH vs MEANING:
 * - lastPassedAt (timestamp) is TRUTH: stored in snapshot at scan-time
 * - CircuitState is MEANING: derived at view-time from (now - lastPassedAt) using these thresholds
 * 
 * THE CORE TRUTH:
 * DEGRADING/DOWN answers "how long has this problem existed?" - not how many scans failed.
 * This is fair because: same problem duration = same state, regardless of activity level.
 * 
 * TWO DIMENSIONS (conceptually separate):
 * - Check's window (e.g., 24h for crashes, 20 events for MRs) = measurement scope
 * - VitalityThresholds (degradingAfterHours, downAfterHours) = coaching urgency
 * 
 * This is MEANING config, applied at view-time:
 * - If thresholds change, ALL historical views update immediately
 * - Per-rulepack thresholds allow different urgency profiles (crashes more urgent than CI flakiness)
 */
export interface VitalityThresholds {
  /** Hours since lastPassedAt before DEGRADING (default: 12) */
  degradingAfterHours: number;
  /** Hours since lastPassedAt before DOWN (default: 36) */
  downAfterHours: number;
}

/**
 * Impact level for a rule
 */
export type ImpactLevel = 'LOW' | 'MEDIUM' | 'HIGH';

/**
 * Effort estimate for remediation
 * - SMALL: Config/file change, within a single PR
 * - MODERATE: Targeted code/infra change, may take a few hours
 * - SIGNIFICANT: Cross-concern change, needs planning, may span multiple PRs
 */
export type EffortLevel = 'SMALL' | 'MODERATE' | 'SIGNIFICANT';

/**
 * Threshold comparison operators
 */
export type ThresholdOperator = 'equals' | 'gt' | 'gte' | 'lt' | 'lte';

/**
 * Threshold configuration for GATEKEEPER rules
 * 
 * TRUTH vs MEANING: This is the "meaning" layer.
 * The check returns observedValue (truth), the threshold determines pass/fail (meaning).
 * 
 * Example:
 *   observedValue: { matchedFiles: ['README.md', 'CONTRIBUTING.md'] }
 *   threshold: { field: 'matchedFiles.length', operator: 'gt', value: 0 }
 *   → PASS because 2 > 0
 */
export interface ThresholdConfig {
  /** Path to field in observedValue (supports dot notation: 'matchedFiles.length') */
  field: string;
  /** Comparison operator */
  operator: ThresholdOperator;
  /** Value to compare against */
  value: unknown;
}

/**
 * Single rule configuration within a rulepack
 */
export interface RuleConfig {
  ruleId: string;           // Unique within rulepack
  checkId: string;          // References DefinedCheck.id
  name?: string;            // Human-readable name for UI display
  params?: Record<string, unknown>;
  
  /**
   * Threshold for GATEKEEPER rules - determines pass/fail from observedValue
   * 
   * TRUTH vs MEANING: Check measures (truth), threshold judges (meaning).
   * Required for GATEKEEPER badge type.
   */
  threshold?: ThresholdConfig;
  
  // Narrative (the "meaning")
  implication?: string;
  remediation?: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  missingSignalText?: string;
  tags?: string[];
  
  /**
   * Human-readable pass/fail criteria for the evidence drawer.
   * If absent, auto-formatted from threshold config at view time.
   * Example: "README.md must exist at repository root"
   */
  criteriaText?: string;
  
  /**
   * Whether this rule blocks badge evaluation (default: true)
   * 
   * - blocking: true (default) - Rule must pass for GATEKEEPER badge to PASS
   * - blocking: false - Rule is evaluated and shown in UI, but doesn't affect badge outcome
   * 
   * Non-blocking rules appear in Suggested Upgrades under REDUCE_FRICTION category.
   * Use for optional/aspirational rules that shouldn't block readiness.
   */
  blocking?: boolean;
  
  /**
   * V9: External links to documentation/resources (rule-specific)
   * 
   * Links are optional at the rule level. If provided, they appear in the
   * BriefDrawer's Resources section BEFORE any rulepack-level links.
   * Use for rule-specific how-to guides, company Notion pages, or external docs.
   */
  links?: RuleLink[];
}

/**
 * LADDER thresholds - simple numeric thresholds for tier mapping
 * 
 * Design principle: "Checks expose facts, evaluators apply meaning"
 * - Checks output raw facts (observedValue.value)
 * - Thresholds map value → tier: value <= gold → GOLD, etc.
 * - Lower value = better (convention)
 */
export interface LadderThresholds {
  gold: number;
  silver: number;
  bronze: number;
}

// ─────────────────────────────────────────────────────────────────
// Badge Configuration — Discriminated Union
// ─────────────────────────────────────────────────────────────────
// Two badge types, each with its own valid baseline and fields.
// TypeScript narrows automatically when code checks badge.type.

/**
 * GATEKEEPER badge config: binary pass/fail
 * - baseline: PASS (required for readiness) or NONE (informational)
 * - No thresholds (thresholds are per-rule in RuleConfig.threshold)
 */
export interface GatekeeperBadgeConfig {
  type: 'GATEKEEPER';
  baseline: 'PASS' | 'NONE';
}

/**
 * LADDER badge config: tiered achievement (GOLD/SILVER/BRONZE)
 * - baseline: tier level required for readiness, or NONE (informational)
 * - thresholds: required numeric tiers for score → tier mapping
 */
export interface LadderBadgeConfig {
  type: 'LADDER';
  baseline: 'NONE' | 'BRONZE' | 'SILVER' | 'GOLD';
  thresholds: LadderThresholds;
}

/**
 * Badge configuration — discriminated on `type`.
 * GATEKEEPER and LADDER each have distinct valid fields and baselines.
 */
export type BadgeConfig = GatekeeperBadgeConfig | LadderBadgeConfig;

/**
 * Applicability condition for a rulepack
 * If specified, the rulepack only evaluates when the context is available
 */
export interface ApplicableWhen {
  /** Context key that must be available (not NOT_APPLICABLE) for this rulepack to run */
  contextKey: string;
}

/**
 * Rulepack definition (loaded from YAML)
 * 
 * NOTE: achievementType is DERIVED, not declared here.
 * The system derives it from the check's windowType:
 * - STATIC window → CORE (permanent achievement)
 * - ROLLING window → CIRCUIT (temporary, must be maintained)
 */
export interface RulepackConfig {
  id: string;
  name: string;
  description: string;      // Required — surfaced in Flight Manual Ambition section
  pillarId: string;
  weight?: number;          // For scoring (default: 100)
  
  /** Optional applicability gate - skip rulepack if context is NOT_APPLICABLE */
  applicableWhen?: ApplicableWhen;
  
  badge: BadgeConfig;
  rules: RuleConfig[];
  
  // achievementType is DERIVED from check windowType, not declared
  // See enricher.deriveAchievementType()
  
  /** Optional icon identifier for Cores display (lucide icon name, e.g., 'rocket', 'shield') */
  icon?: string;
  
  /** Rationale: "Why this matters" — surfaced in Flight Manual Ambition section */
  rationale: string;
  
  /**
   * V3: Optional per-rulepack vitality thresholds for CIRCUIT achievements
   * 
   * Different Circuits may have different urgency profiles:
   * - Runtime stability (crashes): very urgent → degradingAfterHours: 6, downAfterHours: 24
   * - CI stability (flaky tests): moderately urgent → degradingAfterHours: 24, downAfterHours: 72
   * 
   * If not specified, global defaults from engine config are used.
   * Only meaningful for CIRCUIT achievements (ROLLING windowType checks).
   */
  vitalityThresholds?: VitalityThresholds;
  
  /**
   * V9: External links to documentation/resources (rulepack-level)
   * 
   * Links are optional at the rulepack level. If provided, they appear in the
   * BriefDrawer's Resources section AFTER any rule-level links (less specific).
   * Use for general capability resources shared across all rules in this rulepack.
   */
  links?: RuleLink[];
}
