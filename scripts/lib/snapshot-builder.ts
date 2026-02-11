// scripts/lib/snapshot-builder.ts
// Build full EvaluationSnapshot from service state

import type { Service } from '../../apps/api/src/generated/prisma/client.js';
import type { ServiceState } from './state-machine.js';
import { countEarnedCores, countActiveCircuits, calculateDailyMomentum, pickRiskLevel } from './state-machine.js';
import { generateAllRulepackResults, getPillarIds, type RulepackResult } from './rulepack-generator.js';

type ReadinessStatus = 'FLIGHT_READY' | 'PRE_FLIGHT' | 'TELEMETRY_MISSING';
type RiskLevel = 'NOMINAL' | 'WATCHLIST' | 'HOLD';

/**
 * Go/No-Go pending status for a pillar
 */
interface GoNoGoPending {
  pillarId: string;
  remainingItems: number;
}

/**
 * Telemetry coverage metrics
 */
interface TelemetryCoverage {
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

  // Resilience metadata
  contextErrors: Record<string, { kind: string; message: string }>;

  // V2: Achievement metrics
  coreCount: number;
  circuitCount: number;

  // V2: Risk assessment
  riskLevel: RiskLevel;
  riskDrivers: string[];
  goNoGoPending?: GoNoGoPending[];

  // V2: Closest win metrics
  isClosestWin: boolean;
  failingRequiredCount: number;

  // Global score (average of pillar scores)
  globalScore: number;
}

/**
 * Scan input for database insertion
 */
export interface ScanInput {
  serviceId: string;
  serviceName: string;
  teamIdAtScan?: string | null;
  groupIdAtScan?: string | null;
  isActiveAtScan: boolean;
  globalScore: number;
  pillarScores: Record<string, number>;
  readinessStatus: string;
  coreCount: number;
  circuitCount: number;
  riskLevel: string;
  isClosestWin: boolean;
  failingRequiredCount: number;
  data: EvaluationSnapshot;
  createdAt: Date;
}

/**
 * Score mapping for badges
 */
const BADGE_LEVEL_SCORES: Record<string, number> = {
  GOLD: 100,
  SILVER: 80,
  BRONZE: 60,
  PASS: 100,
  NOT_MET: 0,
  NOT_EVALUATED: 0,
};

/**
 * Compute pillar scores from rulepack results
 */
function computePillarScores(rulepackResults: RulepackResult[]): Record<string, number> {
  const pillarIds = getPillarIds();
  const pillarScores: Record<string, number> = {};

  for (const pillarId of pillarIds) {
    const pillarRulepacks = rulepackResults.filter((r) => r.pillarId === pillarId);

    if (pillarRulepacks.length === 0) {
      pillarScores[pillarId] = 0;
      continue;
    }

    // Calculate score from badge levels
    const scores = pillarRulepacks.map((r) => {
      const level = r.badge.badgeLevel;
      return BADGE_LEVEL_SCORES[level] ?? 0;
    });

    pillarScores[pillarId] = Math.round(
      scores.reduce((sum, s) => sum + s, 0) / scores.length
    );
  }

  return pillarScores;
}

/**
 * Compute pillar readiness from rulepack results
 */
function computePillarReadiness(
  rulepackResults: RulepackResult[],
): { states: Record<string, ReadinessStatus>; reasons: Record<string, string> } {
  const pillarIds = getPillarIds();
  const states: Record<string, ReadinessStatus> = {};
  const reasons: Record<string, string> = {};

  for (const pillarId of pillarIds) {
    const pillarRulepacks = rulepackResults.filter((r) => r.pillarId === pillarId);

    if (pillarRulepacks.length === 0) {
      states[pillarId] = 'TELEMETRY_MISSING';
      reasons[pillarId] = 'No rulepacks evaluated for this pillar';
      continue;
    }

    // Check if all baselines are met
    const allBaselinesMet = pillarRulepacks.every((r) => r.badge.baselineMet);

    // Check for blocked checks
    const allChecks = pillarRulepacks.flatMap((r) => r.checks);
    const hasBlocked = allChecks.some((c) => c.blockingStatus === 'BLOCKED');

    if (hasBlocked) {
      states[pillarId] = 'TELEMETRY_MISSING';
      reasons[pillarId] = 'Some rulepacks blocked by missing telemetry';
    } else if (allBaselinesMet) {
      states[pillarId] = 'FLIGHT_READY';
      reasons[pillarId] = 'All baselines met';
    } else {
      states[pillarId] = 'PRE_FLIGHT';
      reasons[pillarId] = 'Some baselines not met';
    }
  }

  return { states, reasons };
}

/**
 * Compute global readiness status from pillar states
 */
function computeGlobalReadinessStatus(
  pillarReadiness: Record<string, ReadinessStatus>,
): ReadinessStatus {
  const states = Object.values(pillarReadiness);

  if (states.some((s) => s === 'TELEMETRY_MISSING')) {
    return 'TELEMETRY_MISSING';
  }

  if (states.every((s) => s === 'FLIGHT_READY')) {
    return 'FLIGHT_READY';
  }

  return 'PRE_FLIGHT';
}

/**
 * Compute telemetry coverage from rulepack results
 */
function computeTelemetryCoverage(rulepackResults: RulepackResult[]): TelemetryCoverage {
  const allChecks = rulepackResults.flatMap((r) => r.checks);

  return {
    totalRuleCount: allChecks.length,
    evaluatedRuleCount: allChecks.filter((c) => c.blockingStatus === 'EVALUABLE').length,
    blockedRuleCount: allChecks.filter((c) => c.blockingStatus === 'BLOCKED').length,
    notApplicableRuleCount: allChecks.filter((c) => c.blockingStatus === 'NEUTRAL').length,
  };
}

/**
 * Compute risk drivers based on rulepack results
 */
function computeRiskDrivers(
  rulepackResults: RulepackResult[],
  riskLevel: RiskLevel,
): string[] {
  if (riskLevel === 'NOMINAL') {
    return [];
  }

  const drivers: string[] = [];

  // Find failing required baselines
  const failingRequired = rulepackResults.filter(
    (r) => r.badge.baselineRequired !== undefined && !r.badge.baselineMet && r.badge.badgeLevel !== 'NOT_EVALUATED'
  );

  if (failingRequired.length > 0) {
    drivers.push(
      `Baselines not met: ${failingRequired.map((r) => r.rulepackId).join(', ')}`
    );
  }

  // Find down circuits (failing baseline)
  const downCircuits = rulepackResults.filter(
    (r) => r.badge.achievementType === 'CIRCUIT' && !r.badge.baselineMet
  );

  if (downCircuits.length > 0) {
    drivers.push(
      `Circuits down: ${downCircuits.map((r) => r.rulepackId).join(', ')}`
    );
  }

  return drivers;
}

/**
 * Compute closest win metrics
 * A service is a "closest win" if it has PRE_FLIGHT status and exactly 1 required rulepack failing baseline
 */
function computeClosestWin(
  rulepackResults: RulepackResult[],
  pillarReadiness: Record<string, ReadinessStatus>,
): { isClosestWin: boolean; failingRequiredCount: number } {
  const hasPreFlight = Object.values(pillarReadiness).some(
    (state) => state === 'PRE_FLIGHT'
  );

  if (!hasPreFlight) {
    return { isClosestWin: false, failingRequiredCount: 0 };
  }

  const failingRequiredCount = rulepackResults.filter(
    (pack) =>
      pack.badge.baselineRequired !== undefined &&
      !pack.badge.baselineMet &&
      pack.badge.badgeLevel !== 'NOT_EVALUATED'
  ).length;

  return { isClosestWin: failingRequiredCount === 1, failingRequiredCount };
}

/**
 * Compute go/no-go pending pillars
 */
function computeGoNoGoPending(
  rulepackResults: RulepackResult[],
  pillarReadiness: Record<string, ReadinessStatus>,
): GoNoGoPending[] {
  const goNoGoPending: GoNoGoPending[] = [];
  const threshold = 2; // Pillars within 2 items of readiness

  for (const pillarId of getPillarIds()) {
    if (pillarReadiness[pillarId] !== 'PRE_FLIGHT') {
      continue;
    }

    const pillarRulepacks = rulepackResults.filter((r) => r.pillarId === pillarId);
    const failingRequired = pillarRulepacks.filter(
      (r) => r.badge.baselineRequired !== undefined && !r.badge.baselineMet && r.badge.badgeLevel !== 'NOT_EVALUATED'
    );

    if (failingRequired.length > 0 && failingRequired.length <= threshold) {
      goNoGoPending.push({
        pillarId,
        remainingItems: failingRequired.length,
      });
    }
  }

  return goNoGoPending;
}

/**
 * Build complete evaluation snapshot for a service state
 */
export function buildEvaluationSnapshot(
  service: Service,
  state: ServiceState,
  scanDate: Date,
): EvaluationSnapshot {
  // Generate all rulepack results (with lastPassedAt for CIRCUITs)
  const rulepackResults = generateAllRulepackResults(state, scanDate);

  // Compute pillar scores
  const pillarScores = computePillarScores(rulepackResults);

  // Compute pillar readiness
  const { states: pillarReadiness, reasons: pillarReadinessReasons } =
    computePillarReadiness(rulepackResults);

  // Compute telemetry coverage
  const telemetryCoverage = computeTelemetryCoverage(rulepackResults);

  // Compute achievement metrics
  const coreCount = countEarnedCores(state.cores);
  const circuitCount = countActiveCircuits(state.circuits);

  // Compute risk level
  const riskLevel = pickRiskLevel(state);
  const riskDrivers = computeRiskDrivers(rulepackResults, riskLevel);

  // Compute go/no-go pending
  const goNoGoPending = computeGoNoGoPending(rulepackResults, pillarReadiness);

  // Compute closest win metrics
  const { isClosestWin, failingRequiredCount } = computeClosestWin(
    rulepackResults,
    pillarReadiness
  );

  // Global score: average of pillar scores
  const pillarScoreValues = Object.values(pillarScores);
  const globalScore = pillarScoreValues.length > 0
    ? Math.round(pillarScoreValues.reduce((sum, s) => sum + s, 0) / pillarScoreValues.length)
    : 0;

  return {
    serviceId: service.id,
    timestamp: scanDate.toISOString(),
    scoringPolicyVersion: 'v1',
    telemetryCoverage,
    pillarScores,
    pillarReadiness,
    pillarReadinessReasons,
    rulepackResults,
    contextErrors: {},
    coreCount,
    circuitCount,
    riskLevel,
    riskDrivers,
    goNoGoPending: goNoGoPending.length > 0 ? goNoGoPending : undefined,
    isClosestWin,
    failingRequiredCount,
    globalScore,
  };
}

/**
 * Build scan input for database insertion
 */
export function buildScanInput(
  service: Service,
  state: ServiceState,
  snapshot: EvaluationSnapshot,
  scanDate: Date,
): ScanInput {
  // Compute global readiness status
  const readinessStatus = computeGlobalReadinessStatus(snapshot.pillarReadiness);

  return {
    serviceId: service.id,
    serviceName: service.title,
    teamIdAtScan: service.ownerTeamId,
    groupIdAtScan: service.ownerGroupId,
    isActiveAtScan: service.isActive,
    globalScore: snapshot.globalScore,
    pillarScores,
    readinessStatus,
    coreCount: snapshot.coreCount,
    circuitCount: snapshot.circuitCount,
    riskLevel: snapshot.riskLevel,
    isClosestWin: snapshot.isClosestWin,
    failingRequiredCount: snapshot.failingRequiredCount,
    data: snapshot,
    createdAt: scanDate,
  };
}

/**
 * Generate scan for a specific day
 */
export function generateScanForDay(
  service: Service,
  state: ServiceState,
  scanDate: Date,
): ScanInput {
  const snapshot = buildEvaluationSnapshot(service, state, scanDate);
  return buildScanInput(service, state, snapshot, scanDate);
}
