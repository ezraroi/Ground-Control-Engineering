// scripts/lib/rulepack-generator.ts
// Generate RulepackResult with badge logic for all 11 rulepacks
//
// DESIGN: Minimal Truth Snapshots
// - Checks contain only truth (TruthCheckResult)
// - Config fields are NOT available here
// - Badge evaluation derives blocking status from config mirrors (NON_BLOCKING_RULES)

import type { SeededRandom } from './personas.js';
import type { ServiceState, CoreRulepackId, CircuitRulepackId } from './state-machine.js';
import { CORE_RULEPACKS, CIRCUIT_RULEPACKS } from './state-machine.js';
import { generateChecksForRulepack, type TruthCheckResult } from './check-generator.js';

type BadgeType = 'GATEKEEPER' | 'LADDER';
type BadgeLevel =
  | 'PASS'
  | 'NOT_MET'
  | 'BRONZE'
  | 'SILVER'
  | 'GOLD'
  | 'NOT_EVALUATED';
type AchievementType = 'CORE' | 'CIRCUIT';

// ─────────────────────────────────────────────────────────────────
// Achievement Type Derivation
// ─────────────────────────────────────────────────────────────────
// 
// Derive achievementType from check's windowType - same as the real enricher:
// - STATIC → CORE (point-in-time measurement, no vitality tracking)
// - ROLLING → CIRCUIT (time-windowed, tracked by VitalityEvaluator)
//
// This is the single source of truth - matches apps/api/src/enrichment/enricher.ts

/**
 * Checks with windowType: 'ROLLING' (all others are STATIC → CORE)
 */
const ROLLING_CHECKS = new Set([
  'ci_change_stability',
  'ci_deployment_speed',
  'runtime_stability',
  'resource_efficiency',
]);

/**
 * Derive achievementType from check's windowType
 * Same logic as enricher.ts: STATIC → CORE, ROLLING → CIRCUIT
 */
function deriveAchievementType(checkId: string): AchievementType {
  return ROLLING_CHECKS.has(checkId) ? 'CIRCUIT' : 'CORE';
}

/**
 * Badge result for a rulepack
 */
export interface RulepackBadgeResult {
  rulepackId: string;
  pillarId: string;
  badgeType: BadgeType;
  badgeLevel: BadgeLevel;
  achievementType: AchievementType;
  baselineRequired?: BadgeLevel;
  baselineMet: boolean;
  rationale?: string;
  /**
   * V3: For CIRCUIT achievements - timestamp when baselineMet was last true
   * 
   * SCAN-CADENCE INDEPENDENCE:
   * - This is TRUTH: ISO timestamp stored at scan-time
   * - CircuitState (NOMINAL/DEGRADING/DOWN) is MEANING: derived at view-time
   * - Duration in hours is independent of scan frequency
   * 
   * undefined when:
   * - CORE achievement (not applicable)
   * - Currently passing (baselineMet === true)
   */
  lastPassedAt?: string;
}

/**
 * Complete rulepack evaluation result
 */
export interface RulepackResult {
  rulepackId: string;
  pillarId: string;
  badge: RulepackBadgeResult;
  checks: TruthCheckResult[];
}

/**
 * Rulepack configuration for generation
 * Note: achievementType is DERIVED from checkId's windowType, not hardcoded
 */
interface RulepackConfig {
  id: string;
  pillarId: string;
  badgeType: BadgeType;
  /** Primary check ID - used to derive achievementType from windowType */
  checkId: string;
  baselineRequired: BadgeLevel;
}

/**
 * All rulepack configurations
 * achievementType is derived from checkId via deriveAchievementType()
 */
const RULEPACK_CONFIGS: Record<string, RulepackConfig> = {
  // ROLLING checks → CIRCUIT achievement
  safety_net: {
    id: 'safety_net',
    pillarId: 'production_health',
    badgeType: 'LADDER',
    checkId: 'runtime_stability',
    baselineRequired: 'GOLD',

  },
  ci_stability: {
    id: 'ci_stability',
    pillarId: 'delivery_confidence',
    badgeType: 'GATEKEEPER',
    checkId: 'ci_change_stability',
    baselineRequired: 'PASS',

  },
  ci_performance: {
    id: 'ci_performance',
    pillarId: 'delivery_confidence',
    badgeType: 'LADDER',
    checkId: 'ci_deployment_speed',
    baselineRequired: 'BRONZE',

  },
  resource_efficiency: {
    id: 'resource_efficiency',
    pillarId: 'cloud_native',
    badgeType: 'LADDER',
    checkId: 'resource_efficiency',
    baselineRequired: 'BRONZE',

  },

  // STATIC checks → CORE achievement
  service_coupling: {
    id: 'service_coupling',
    pillarId: 'production_health',
    badgeType: 'LADDER',
    checkId: 'datadog_service_dependencies', // STATIC → CORE
    baselineRequired: 'SILVER',

  },
  cloud_native: {
    id: 'cloud_native',
    pillarId: 'cloud_native',
    badgeType: 'GATEKEEPER',
    checkId: 'gitops_configmap_used',
    baselineRequired: 'PASS',

  },
  safe_releases: {
    id: 'safe_releases',
    pillarId: 'delivery_confidence',
    badgeType: 'GATEKEEPER',
    checkId: 'gitops_canary_deployment',
    baselineRequired: 'PASS',

  },
  testing_readiness: {
    id: 'testing_readiness',
    pillarId: 'delivery_confidence',
    badgeType: 'GATEKEEPER',
    checkId: 'file_existence',
    baselineRequired: 'PASS',

  },
  ai_development_readiness: {
    id: 'ai_development_readiness',
    pillarId: 'ai_development_readiness',
    badgeType: 'GATEKEEPER',
    checkId: 'file_existence',
    baselineRequired: 'PASS',

  },
};

/** Non-blocking rules per rulepack — mirrors YAML config (blocking: false) */
const NON_BLOCKING_RULES: Record<string, Set<string>> = {
  cloud_native: new Set(['externalized_config', 'hpa_configured']),
  testing_readiness: new Set(['regression_pipeline_enabled']),
};

/**
 * Determine badge level for GATEKEEPER type based on checks
 * 
 * Derives blocking status from NON_BLOCKING_RULES config mirror.
 * Non-blocking rules do not influence the badge.
 */
function computeGatekeeperBadgeLevel(
  checks: TruthCheckResult[],
  isEarned: boolean,
  rulepackId: string,
): BadgeLevel {
  if (isEarned) return 'PASS';

  // Only badge-affecting checks determine pass/fail
  const nonBlocking = NON_BLOCKING_RULES[rulepackId];
  const badgeAffecting = nonBlocking
    ? checks.filter(c => !nonBlocking.has(c.ruleId))
    : checks;
  const allPass = badgeAffecting.every((c) => c.status === 'PASS' || c.status === 'WARN');

  return allPass ? 'PASS' : 'NOT_MET';
}

/**
 * Determine badge level for LADDER type based on checks
 */
function computeLadderBadgeLevel(
  checks: TruthCheckResult[],
  isEarned: boolean,
  random: SeededRandom,
): BadgeLevel {
  // Find checks with tier info
  const tieredChecks = checks.filter((c) => {
    const observed = c.observedValue as Record<string, unknown> | null;
    return observed && typeof observed === 'object' && 'tier' in observed;
  });

  if (tieredChecks.length > 0) {
    // Use lowest tier from checks
    const tiers = tieredChecks.map((c) => (c.observedValue as { tier: string }).tier);
    const tierRank: Record<string, number> = { GOLD: 3, SILVER: 2, BRONZE: 1, FAIL: 0 };
    const lowestTier = tiers.reduce((lowest, tier) =>
      (tierRank[tier] ?? 0) < (tierRank[lowest] ?? 0) ? tier : lowest
    );
    return lowestTier as BadgeLevel;
  }

  // Fallback: determine from isEarned
  if (isEarned) {
    return random.pick(['GOLD', 'SILVER', 'BRONZE'] as BadgeLevel[]);
  }
  return 'NOT_MET';
}

/**
 * Check if baseline is met based on badge type and level
 */
function isBaselineMet(
  badgeType: BadgeType,
  badgeLevel: BadgeLevel,
  baselineRequired: BadgeLevel,
): boolean {
  if (badgeLevel === 'NOT_EVALUATED') return false;

  if (badgeType === 'GATEKEEPER') {
    return badgeLevel === 'PASS';
  }

  if (badgeType === 'LADDER') {
    const tierRank: Record<string, number> = { GOLD: 3, SILVER: 2, BRONZE: 1, FAIL: 0, PASS: 3 };
    const achievedRank = tierRank[badgeLevel] ?? 0;
    const requiredRank = tierRank[baselineRequired] ?? 0;
    return achievedRank >= requiredRank;
  }

  return false;
}

/**
 * Generate rulepack result for a single rulepack
 * 
 * @param rulepackId - The rulepack ID to generate
 * @param state - Current service state
 * @param scanDate - Scan timestamp (for calculating lastPassedAt)
 */
export function generateRulepackResult(
  rulepackId: string,
  state: ServiceState,
  scanDate: Date,
): RulepackResult {
  const config = RULEPACK_CONFIGS[rulepackId];
  if (!config) {
    throw new Error(`Unknown rulepack: ${rulepackId}`);
  }

  // Determine if achievement is earned
  const isCore = CORE_RULEPACKS.includes(rulepackId as CoreRulepackId);
  const isCircuit = CIRCUIT_RULEPACKS.includes(rulepackId as CircuitRulepackId);

  let isEarned = false;
  let circuitState: { active: boolean; lastActiveDay?: number } | undefined;
  
  if (isCore) {
    const coreState = state.cores.get(rulepackId as CoreRulepackId);
    isEarned = coreState?.earned ?? false;
  } else if (isCircuit) {
    circuitState = state.circuits.get(rulepackId as CircuitRulepackId);
    isEarned = circuitState?.active ?? false;
  }

  // Generate checks
  const checks = generateChecksForRulepack(
    rulepackId,
    config.pillarId,
    isEarned,
    state.random,
  );

  // Compute badge level based on badge type
  let badgeLevel: BadgeLevel;
  switch (config.badgeType) {
    case 'GATEKEEPER':
      badgeLevel = computeGatekeeperBadgeLevel(checks, isEarned, rulepackId);
      break;
    case 'LADDER':
      badgeLevel = computeLadderBadgeLevel(checks, isEarned, state.random);
      break;
  }

  // Check if baseline is met
  const baselineMet = isBaselineMet(config.badgeType, badgeLevel, config.baselineRequired);

  // Derive achievementType from check's windowType (same as enricher)
  const achievementType = deriveAchievementType(config.checkId);

  // V3: Calculate lastPassedAt for CIRCUIT achievements
  // Scan-cadence independence: use timestamp, not scan count
  let lastPassedAt: string | undefined;
  if (achievementType === 'CIRCUIT' && !baselineMet && circuitState?.lastActiveDay !== undefined) {
    // Calculate days since last pass
    const daysSinceLastPass = state.currentDay - circuitState.lastActiveDay;
    // Convert to hours (each day = 24 hours, add some random hours for variety)
    const hoursSinceLastPass = daysSinceLastPass * 24 + state.random.nextInt(0, 12);
    // Calculate timestamp
    const lastPassedTime = new Date(scanDate.getTime() - hoursSinceLastPass * 60 * 60 * 1000);
    lastPassedAt = lastPassedTime.toISOString();
  }

  const badge: RulepackBadgeResult = {
    rulepackId,
    pillarId: config.pillarId,
    badgeType: config.badgeType,
    badgeLevel,
    achievementType,
    baselineRequired: config.baselineRequired,
    baselineMet,
    lastPassedAt,
  };

  return {
    rulepackId,
    pillarId: config.pillarId,
    badge,
    checks,
  };
}

/**
 * Generate all rulepack results for a service state
 * 
 * @param state - Current service state
 * @param scanDate - Scan timestamp (for calculating lastPassedAt)
 */
export function generateAllRulepackResults(state: ServiceState, scanDate: Date): RulepackResult[] {
  const allRulepacks = [...CORE_RULEPACKS, ...CIRCUIT_RULEPACKS];
  return allRulepacks.map((rulepackId) => generateRulepackResult(rulepackId, state, scanDate));
}

/**
 * Get pillar IDs from rulepack results
 */
export function getPillarIds(): string[] {
  return [
    'production_health',
    'delivery_confidence',
    'cloud_native',
    'ai_development_readiness',
  ];
}

/**
 * Get rulepack config
 */
export function getRulepackConfig(rulepackId: string): RulepackConfig | undefined {
  return RULEPACK_CONFIGS[rulepackId];
}
