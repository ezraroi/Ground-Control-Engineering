// apps/api/src/view-layer/next-best-upgrade/algorithm.ts
// THE Next Best Upgrade Algorithm
// Three logical blocks: ENUMERATION → SCORING → SELECTION

import type { EvaluationSnapshot, TruthCheckResult, GoNoGoPending } from '../../domain/interfaces/snapshot.js';
import { RECOMMENDATION_TYPE_DEFAULTS } from '../recommendation-constants.js';
import type { NextBestUpgradeResult, CandidateUpgrade, UpgradeMove, ViewCheckResult } from '@ground-control/shared';
import type { ConfigResolver } from '../../config/config-resolver.js';
import type { RulepackConfig } from '../../domain/interfaces/rulepack.js';
import type { 
  RawCandidate, 
  ScoredCandidate, 
  ReadinessConfig, 
  SelectOptions,
  ScoreOptions,
  GenerateCandidatesOptions,
} from './types.js';
import {
  needsVitalityProtection,
  isBlockingTelemetryForBaseline,
  computeAnyCircuitNeedsProtection,
  calculateBaseLeverage,
  calculateConfidenceWeight,
  calculateMultipliers,
  compareCandidates,
  matchCandidateToSpotlight,
} from './pure-functions.js';
import { deriveCircuitState } from '../../enrichment/vitality-evaluator.js';
import { getVitalityThresholdsForRulepack } from '../../config/loader.js';
import { isBaselineGapCandidate } from '../recommendation-kernel.js';
import { buildTelemetryTitle, buildRecommendationKey } from '../recommendation-dedup.js';
import { getUpgradeTypeVocabulary } from '../vocabulary-provider.js';
import { CHECK_STATUS } from '../../domain/schemas/enums.js';
import { createLogger } from '../../lib/logger.js';

const logger = createLogger('next-best-upgrade');

// ═══════════════════════════════════════════════════════════════════════════════
// THE ALGORITHM: selectNextBestUpgrade
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Select the next best upgrade for a service
 * 
 * Algorithm:
 * 1. ENUMERATION: Generate candidates from telemetry, baseline, vitality, friction, and optimize sources
 * 2. SCORING: Score candidates using leverage formula: (impact/effort) * confidence * multipliers
 * 3. SELECTION: Sort with deterministic tie-breakers and build explainability output
 * 
 * @param snapshot - The evaluation snapshot for the service
 * @param readinessConfig - Configuration for checking pillar readiness requirements
 * @param options - Selection options (focus mode, max alternatives)
 * @returns NextBestUpgradeResult with primary and alternatives
 */
export function selectNextBestUpgrade(
  snapshot: EvaluationSnapshot,
  readinessConfig: ReadinessConfig,
  options: SelectOptions,
): NextBestUpgradeResult {
  const { focusModeConfig, maxAlternatives = 3, activeSpotlight, configResolver, rulepacks } = options;
  const startTime = Date.now();
  
  // INFO: Entry - what are we working with?
  logger.info({ 
    serviceId: snapshot.serviceId, 
    focusMode: focusModeConfig?.id ?? null, 
    spotlight: activeSpotlight?.id ?? null,
  }, 'NBU: start');
  
  // ═══════════════════════════════════════════
  // ENUMERATION: What needs fixing?
  // ═══════════════════════════════════════════
  const rawCandidates = enumerateCandidates(snapshot, readinessConfig, { configResolver, rulepacks });
  
  if (rawCandidates.length === 0) {
    const durationMs = Date.now() - startTime;
    logger.info({ serviceId: snapshot.serviceId, durationMs }, 'NBU: no candidates');
    return {
      primary: null,
      alternatives: [],
      computedAtTs: new Date().toISOString(),
    };
  }
  
  // ═══════════════════════════════════════════
  // SCORING: How valuable is each fix?
  // ═══════════════════════════════════════════
  const scoredCandidates = scoreCandidates(rawCandidates, snapshot, { focusModeConfig, activeSpotlight, rulepacks });
  
  // ═══════════════════════════════════════════
  // SELECTION: Which one wins?
  // ═══════════════════════════════════════════
  const sortedCandidates = [...scoredCandidates].sort(compareCandidates);
  
  // Build output with explanations
  const candidateUpgrades = sortedCandidates.map(c => buildCandidateUpgrade(c, snapshot));
  
  // Return primary + alternatives
  const primary = candidateUpgrades[0] ?? null;
  const alternatives = candidateUpgrades.slice(1, 1 + maxAlternatives);
  const runnerUp = candidateUpgrades[1] ?? null;
  
  // INFO: Exit - what did we decide?
  const durationMs = Date.now() - startTime;
  logger.info({
    serviceId: snapshot.serviceId,
    winner: primary ? `${primary.type}:${primary.rulepackId}` : null,
    score: primary?.score,
    gap: runnerUp ? +(primary!.score - runnerUp.score).toFixed(2) : null,
    durationMs,
  }, 'NBU: done');
  
  return {
    primary,
    alternatives,
    computedAtTs: new Date().toISOString(),
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// ENUMERATION PHASE: Generate candidates from each source
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Hydrate a check with config fields from ConfigResolver
 * ConfigResolver is required — no fallbacks that mask undefined config
 */
function hydrateCheck(
  check: TruthCheckResult,
  configResolver: ConfigResolver,
): ViewCheckResult {
  return configResolver.hydrateCheck(check);
}

/**
 * Count failing required rulepacks per pillar
 */
function countFailingRequiredPerPillar(
  snapshot: EvaluationSnapshot,
): Map<string, number> {
  const counts = new Map<string, number>();
  
  for (const pack of snapshot.rulepackResults) {
    if (pack.badge?.baselineRequired !== undefined && !pack.badge.baselineMet && pack.badge.badgeLevel !== 'NOT_EVALUATED') {
      const current = counts.get(pack.pillarId) ?? 0;
      counts.set(pack.pillarId, current + 1);
    }
  }
  
  return counts;
}

/**
 * Generate telemetry candidates from COLLECTOR_FAILED errors
 */
function generateTelemetryCandidates(
  snapshot: EvaluationSnapshot,
  readinessConfig: ReadinessConfig,
  failingPerPillar: Map<string, number>,
  goNoGoPending: GoNoGoPending[],
  configResolver: ConfigResolver,
): RawCandidate[] {
  const candidates: RawCandidate[] = [];
  const seenSignals = new Set<string>();
  
  for (const pack of snapshot.rulepackResults) {
    for (const truthCheck of pack.checks) {
      if (!isBlockingTelemetryForBaseline(pack, truthCheck, readinessConfig)) continue;
      
      // One telemetry candidate per signal (missingContextKey), not per rulepack.
      // A single signal (e.g. "ci") can block multiple rulepacks — the action is the same.
      const signalKey = truthCheck.missingContextKey ?? 'unknown';
      if (seenSignals.has(signalKey)) continue;
      seenSignals.add(signalKey);
      
      // Hydrate check to access config fields
      const check = hydrateCheck(truthCheck, configResolver);
      
      const failingCount = failingPerPillar.get(pack.pillarId) ?? 0;
      const isClosestWin = failingCount === 1;
      const completesGoNoGo = goNoGoPending.some(g => g.pillarId === pack.pillarId && g.remainingItems === 1);
      
      candidates.push({
        type: 'UNBLOCK_TELEMETRY',
        title: buildTelemetryTitle(truthCheck.missingContextKey),
        action: check.missingSignalText ?? `Resolve missing context: ${truthCheck.missingContextKey}`,
        pillarId: pack.pillarId,
        rulepackId: pack.rulepackId,
        ruleId: truthCheck.ruleId,
        checkId: truthCheck.checkId,
        evidence: truthCheck.missingContextKey ? `Missing context: ${truthCheck.missingContextKey}` : undefined,
        tags: check.tags,
        impact: RECOMMENDATION_TYPE_DEFAULTS.UNBLOCK_TELEMETRY.impact,
        effort: RECOMMENDATION_TYPE_DEFAULTS.UNBLOCK_TELEMETRY.effort,
        missingContextKey: truthCheck.missingContextKey,
        
        moveKind: 'telemetry',
        moveDescription: 'Unblocks telemetry for baseline evaluation',
        isClosestWin,
        completesGoNoGo,
        blocksBaseline: true,
      });
    }
  }
  
  logger.debug({ source: 'telemetry', count: candidates.length }, 'NBU: generated');
  return candidates;
}

/**
 * Generate baseline candidates from required rulepacks with baselineMet=false
 * 
 * Note: CIRCUIT achievement types are excluded - their issues are handled by
 * vitality candidates (PROTECT_VITALITY). This prevents duplicate candidates
 * and ensures vitality protection takes priority.
 */
function generateBaselineCandidates(
  snapshot: EvaluationSnapshot,
  failingPerPillar: Map<string, number>,
  goNoGoPending: GoNoGoPending[],
  rulepacks: RulepackConfig[],
  configResolver: ConfigResolver,
): RawCandidate[] {
  const candidates: RawCandidate[] = [];
  
  for (const pack of snapshot.rulepackResults) {
    // Single kernel predicate covers: has badge, not NOT_EVALUATED,
    // baseline required but not met, and NOT a CIRCUIT (handled by vitality)
    if (!isBaselineGapCandidate(pack)) continue;
    
    // Get rulepack config for name (config validation guarantees it exists)
    const rulepackConfig = rulepacks.find(r => r.id === pack.rulepackId);
    if (!rulepackConfig) {
      logger.warn({ rulepackId: pack.rulepackId }, 'NBU: rulepack config not found, skipping');
      continue;
    }
    
    const failingCount = failingPerPillar.get(pack.pillarId) ?? 0;
    const isClosestWin = failingCount === 1;
    const completesGoNoGo = goNoGoPending.some(g => g.pillarId === pack.pillarId && g.remainingItems === 1);
    
    // Hydrate checks to access config fields for sorting and display
    const hydratedChecks = pack.checks
      .filter(c => c.status === CHECK_STATUS.NOT_MET)
      .map(c => hydrateCheck(c, configResolver));
    
    // Find the most impactful failing check to surface
    // Config validation guarantees impact exists
    const topCheck = hydratedChecks.sort((a, b) => {
      const impactOrder: Record<string, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
      return impactOrder[b.impact!] - impactOrder[a.impact!];
    })[0];
    
    // Skip if no failing checks with config (shouldn't happen with valid config)
    if (!topCheck) {
      logger.warn({ rulepackId: pack.rulepackId }, 'NBU: no failing checks found for baseline candidate');
      continue;
    }
    
    candidates.push({
      type: 'REACH_BASELINE',
      title: rulepackConfig.name,
      action: topCheck.remediation!,
      pillarId: pack.pillarId,
      rulepackId: pack.rulepackId,
      ruleId: topCheck.ruleId,
      checkId: topCheck.checkId,
      evidence: topCheck.observedValue != null ? `Observed: ${topCheck.displayValue}` : undefined,
      impact: topCheck.impact!,
      effort: topCheck.effort!,
      tags: topCheck.tags,
      
      moveKind: 'baseline',
      moveDescription: isClosestWin 
        ? `Completes baseline for ${pack.pillarId} → Flight Ready`
        : `Moves toward baseline for ${pack.pillarId}`,
      isClosestWin,
      completesGoNoGo,
      blocksBaseline: true,
    });
  }
  
  logger.debug({ source: 'baseline', count: candidates.length }, 'NBU: generated');
  return candidates;
}

/**
 * Generate vitality candidates from DEGRADING or DOWN Circuits
 * 
 * V3: Uses time-based CircuitState derivation (scan-cadence independent)
 */
function generateVitalityCandidates(
  snapshot: EvaluationSnapshot,
  rulepacks: RulepackConfig[],
  configResolver: ConfigResolver,
): RawCandidate[] {
  const candidates: RawCandidate[] = [];
  
  for (const pack of snapshot.rulepackResults) {
    const rulepackConfig = rulepacks.find(r => r.id === pack.rulepackId);
    
    // Config validation guarantees rulepack exists
    if (!rulepackConfig) {
      logger.warn({ rulepackId: pack.rulepackId }, 'NBU: rulepack config not found, skipping vitality candidate');
      continue;
    }
    
    // V3: Use time-based vitality check
    if (!needsVitalityProtection(pack, rulepackConfig)) continue;
    
    // Get thresholds and state for display/evidence
    const thresholds = getVitalityThresholdsForRulepack(rulepackConfig);
    
    // V3: Time-based state derivation with baselineMet parameter
    // deriveCircuitState handles all cases: currently passing, never passed, and time-based degradation
    const circuitState = deriveCircuitState(pack.badge.lastPassedAt, thresholds, new Date(), pack.badge.baselineMet);
    
    // Calculate hours since last pass for evidence
    const hoursSinceLastPass = pack.badge.lastPassedAt
      ? Math.round((Date.now() - new Date(pack.badge.lastPassedAt).getTime()) / (1000 * 60 * 60))
      : 0;
    
    // Find the check that caused the issue (config validation guarantees fields exist)
    const truthCheck = pack.checks.find(c => c.status === CHECK_STATUS.NOT_MET);
    const breakingCheck = truthCheck ? hydrateCheck(truthCheck, configResolver) : undefined;
    
    // Skip if no breaking check found (shouldn't happen with valid config)
    if (!breakingCheck) {
      logger.warn({ rulepackId: pack.rulepackId }, 'NBU: no failing check found for vitality candidate');
      continue;
    }
    
    // Build evidence based on state (using config values)
    let evidence: string;
    if (circuitState === 'DEGRADING') {
      const remainingHours = thresholds.downAfterHours - hoursSinceLastPass;
      evidence = `Circuit is degrading - ${hoursSinceLastPass}h since last pass, will be down in ${remainingHours}h`;
    } else {
      evidence = breakingCheck.displayValue ?? `Circuit is down - ${hoursSinceLastPass}h since last pass`;
    }
    
    candidates.push({
      type: 'PROTECT_VITALITY',
      title: `Restore ${rulepackConfig.name}`,
      action: breakingCheck.remediation!,
      pillarId: pack.pillarId,
      rulepackId: pack.rulepackId,
      ruleId: breakingCheck.ruleId,
      checkId: breakingCheck.checkId,
      evidence,
      impact: breakingCheck.impact!,
      effort: breakingCheck.effort!,
      tags: breakingCheck.tags,
      
      moveKind: 'vitality',
      moveDescription: `Protects vitality: ${rulepackConfig.name} Circuit is ${circuitState.toLowerCase()}`,
      isClosestWin: false,
      completesGoNoGo: false,
      blocksBaseline: pack.badge.baselineRequired !== undefined,
    });
  }
  
  logger.debug({ source: 'vitality', count: candidates.length }, 'NBU: generated');
  return candidates;
}

/**
 * Generate friction candidates (high-impact/low-effort items NOT blocking baseline)
 */
function generateFrictionCandidates(
  snapshot: EvaluationSnapshot,
  baselineBlockerRulepacks: Set<string>,
  configResolver: ConfigResolver,
): RawCandidate[] {
  const candidates: RawCandidate[] = [];
  
  for (const pack of snapshot.rulepackResults) {
    // Skip if this rulepack is blocking baseline
    if (baselineBlockerRulepacks.has(pack.rulepackId)) continue;
    
    for (const truthCheck of pack.checks) {
      if (truthCheck.status !== CHECK_STATUS.NOT_MET && truthCheck.status !== 'WARN') continue;
      
      // Hydrate to access config fields (config validation guarantees fields exist)
      const check = hydrateCheck(truthCheck, configResolver);
      
      // Skip if config fields not found (shouldn't happen with valid config)
      if (!check.name || !check.impact || !check.effort || !check.remediation) {
        logger.warn({ ruleId: check.ruleId }, 'NBU: missing config fields for friction candidate');
        continue;
      }
      
      // Only high-impact / low-effort items
      const isHighImpact = check.impact === 'HIGH' || check.impact === 'MEDIUM';
      const isLowEffort = check.effort === 'SMALL' || check.effort === 'MODERATE';
      if (!isHighImpact || !isLowEffort) continue;
      
      candidates.push({
        type: 'REDUCE_FRICTION',
        title: check.name,
        action: check.remediation,
        pillarId: pack.pillarId,
        rulepackId: pack.rulepackId,
        ruleId: check.ruleId,
        checkId: check.checkId,
        evidence: check.observedValue != null ? `Observed: ${check.displayValue}` : undefined,
        impact: check.impact,
        effort: check.effort,
        tags: check.tags,
        
        moveKind: 'friction',
        moveDescription: 'High impact / low effort improvement',
        isClosestWin: false,
        completesGoNoGo: false,
        blocksBaseline: false,
      });
    }
  }
  
  logger.debug({ source: 'friction', count: candidates.length }, 'NBU: generated');
  return candidates;
}

/**
 * Generate optimize candidates (remaining FAIL/WARN not covered by other categories)
 */
function generateOptimizeCandidates(
  snapshot: EvaluationSnapshot,
  existingCandidates: RawCandidate[],
  configResolver: ConfigResolver,
): RawCandidate[] {
  const candidates: RawCandidate[] = [];
  
  // Track already-added rule+rulepack combinations
  const alreadyAdded = new Set(
    existingCandidates
      .filter(c => c.ruleId)
      .map(c => `${c.rulepackId}:${c.ruleId}`)
  );
  
  for (const pack of snapshot.rulepackResults) {
    for (const truthCheck of pack.checks) {
      if (truthCheck.status !== CHECK_STATUS.NOT_MET && truthCheck.status !== 'WARN') continue;
      
      const key = `${pack.rulepackId}:${truthCheck.ruleId}`;
      if (alreadyAdded.has(key)) continue;
      
      // Hydrate to access config fields (config validation guarantees fields exist)
      const check = hydrateCheck(truthCheck, configResolver);
      
      // Skip if config fields not found (shouldn't happen with valid config)
      if (!check.name || !check.impact || !check.effort || !check.remediation) {
        logger.warn({ ruleId: check.ruleId }, 'NBU: missing config fields for optimize candidate');
        continue;
      }
      
      candidates.push({
        type: 'OPTIMIZE',
        title: check.name,
        action: check.remediation,
        pillarId: pack.pillarId,
        rulepackId: pack.rulepackId,
        ruleId: check.ruleId,
        checkId: check.checkId,
        evidence: check.observedValue != null ? `Observed: ${check.displayValue}` : undefined,
        impact: check.impact,
        effort: check.effort,
        tags: check.tags,
        
        moveKind: 'optimize',
        moveDescription: 'Optimization opportunity',
        isClosestWin: false,
        completesGoNoGo: false,
        blocksBaseline: false,
      });
    }
  }
  
  logger.debug({ source: 'optimize', count: candidates.length }, 'NBU: generated');
  return candidates;
}

/**
 * Generate all upgrade candidates from evaluation snapshot
 * 
 * Sources (in priority order):
 * 1. Telemetry candidates: COLLECTOR_FAILED errors blocking required baselines
 * 2. Baseline candidates: Required rulepacks with baselineMet=false
 * 3. Vitality candidates: DEGRADING or DOWN Circuits (V3 time-based vitality)
 * 4. Friction candidates: High-impact/low-effort items NOT blocking baseline
 * 5. Optimize candidates: Remaining FAIL/WARN checks
 */
function enumerateCandidates(
  snapshot: EvaluationSnapshot,
  readinessConfig: ReadinessConfig,
  options: GenerateCandidatesOptions,
): RawCandidate[] {
  const { configResolver, rulepacks } = options;
  
  // Pre-compute context for candidate generation
  const failingPerPillar = countFailingRequiredPerPillar(snapshot);
  const goNoGoPending = snapshot.goNoGoPending ?? [];
  
  // Track rulepacks blocking baseline
  const baselineBlockerRulepacks = new Set<string>();
  for (const pack of snapshot.rulepackResults) {
    if (pack.badge?.baselineRequired !== undefined && !pack.badge.baselineMet) {
      baselineBlockerRulepacks.add(pack.rulepackId);
    }
  }
  
  // Generate candidates from each source
  const telemetryCandidates = generateTelemetryCandidates(
    snapshot, readinessConfig, failingPerPillar, goNoGoPending, configResolver
  );
  
  const baselineCandidates = generateBaselineCandidates(
    snapshot, failingPerPillar, goNoGoPending, rulepacks, configResolver
  );
  
  const vitalityCandidates = generateVitalityCandidates(snapshot, rulepacks, configResolver);
  
  // Combine for deduplication tracking
  const existingCandidates = [
    ...telemetryCandidates,
    ...baselineCandidates,
    ...vitalityCandidates,
  ];
  
  const frictionCandidates = generateFrictionCandidates(
    snapshot, baselineBlockerRulepacks, configResolver
  );
  
  const optimizeCandidates = generateOptimizeCandidates(
    snapshot, [...existingCandidates, ...frictionCandidates], configResolver
  );
  
  const allCandidates = [
    ...telemetryCandidates,
    ...baselineCandidates,
    ...vitalityCandidates,
    ...frictionCandidates,
    ...optimizeCandidates,
  ];
  
  // INFO: Total count (per-source breakdown available in DEBUG logs above)
  logger.info({ serviceId: snapshot.serviceId, total: allCandidates.length }, 'NBU: enumerated');
  return allCandidates;
}

// ═══════════════════════════════════════════════════════════════════════════════
// SCORING PHASE: Calculate leverage for each candidate
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Score a single candidate
 * Computes spotlight match ONCE here and passes through for explainability + tag decoration
 */
function scoreCandidate(
  candidate: RawCandidate,
  snapshot: EvaluationSnapshot,
  anyCircuitNeedsProtection: boolean,
  options: ScoreOptions,
): ScoredCandidate {
  const confidence = calculateConfidenceWeight(snapshot);
  const baseLeverage = calculateBaseLeverage(candidate.impact, candidate.effort, confidence);
  
  // Compute spotlight match ONCE here - reused for multiplier, explainability, and tags
  const spotlightMatch = options.activeSpotlight
    ? matchCandidateToSpotlight(candidate, options.activeSpotlight)
    : undefined;
  
  const multiplier = calculateMultipliers(candidate, anyCircuitNeedsProtection, snapshot, options.focusModeConfig, spotlightMatch);
  const score = baseLeverage * multiplier;
  
  // DEBUG: Per-candidate scoring (logged where computation happens)
  logger.debug({
    c: `${candidate.type}:${candidate.rulepackId}`,
    base: +baseLeverage.toFixed(2),
    mult: +multiplier.toFixed(2),
    score: +score.toFixed(2),
    spotlight: spotlightMatch?.matched ?? false,
  }, 'NBU: scored');
  
  return {
    ...candidate,
    score,
    confidence,
    spotlightMatch, // Pass through for explainability + tag decoration
  };
}

/**
 * Score all candidates
 * Pre-computes the vitality protection flag ONCE and passes it to each candidate scorer.
 * Single source of truth: computeAnyCircuitNeedsProtection uses the same logic
 * as vitality candidate generation (needsVitalityProtection → deriveCircuitState).
 */
function scoreCandidates(
  candidates: RawCandidate[],
  snapshot: EvaluationSnapshot,
  options: ScoreOptions,
): ScoredCandidate[] {
  const anyCircuitNeedsProtection = computeAnyCircuitNeedsProtection(snapshot, options.rulepacks);
  return candidates.map(c => scoreCandidate(c, snapshot, anyCircuitNeedsProtection, options));
}

// ═══════════════════════════════════════════════════════════════════════════════
// EXPLAINABILITY: Build human-readable output
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Get pillar name from snapshot (fallback to pillarId if not found)
 */
function getPillarName(snapshot: EvaluationSnapshot, pillarId: string): string {
  // Pillar names aren't in snapshot, use ID formatted nicely
  return pillarId.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

/**
 * Format confidence as percentage
 */
function formatConfidence(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

/**
 * Format leverage score for display
 */
function formatScore(score: number): string {
  return score.toFixed(2);
}

/**
 * Build explanation for closest win
 */
function buildClosestWinExplanation(
  candidate: ScoredCandidate,
  snapshot: EvaluationSnapshot,
): string | null {
  if (!candidate.isClosestWin) return null;
  
  const pillarName = getPillarName(snapshot, candidate.pillarId);
  
  if (candidate.completesGoNoGo) {
    return `Closest win: completing this makes ${pillarName} Go/No-Go pending → Flight Ready.`;
  }
  
  return `Closest win: this is the only remaining blocker for ${pillarName} baseline.`;
}

/**
 * Build explanation for Go/No-Go completion
 */
function buildGoNoGoExplanation(
  candidate: ScoredCandidate,
  snapshot: EvaluationSnapshot,
): string | null {
  if (!candidate.completesGoNoGo) return null;
  
  const pillarName = getPillarName(snapshot, candidate.pillarId);
  return `Completes Go/No-Go: ${pillarName} will become Flight Ready.`;
}

/**
 * Build explanation for leverage score
 */
function buildLeverageExplanation(candidate: ScoredCandidate): string {
  return `High impact (${candidate.impact}) / low effort (${candidate.effort}) — leverage score: ${formatScore(candidate.score)}.`;
}

/**
 * Build explanation for confidence
 */
function buildConfidenceExplanation(candidate: ScoredCandidate): string {
  return `Evidence confidence: ${formatConfidence(candidate.confidence)} evaluated coverage.`;
}

/**
 * Build explanation for vitality protection
 */
function buildVitalityExplanation(candidate: ScoredCandidate): string | null {
  if (candidate.type !== 'PROTECT_VITALITY') return null;
  
  return `Protects vitality: ${candidate.rulepackId} Circuit is down.`;
}

/**
 * Build explanation for telemetry unblock
 */
function buildTelemetryExplanation(candidate: ScoredCandidate): string | null {
  if (candidate.type !== 'UNBLOCK_TELEMETRY') return null;
  
  return 'Unblocks required telemetry for baseline evaluation.';
}

/**
 * Build explanation for baseline reach
 */
function buildBaselineExplanation(
  candidate: ScoredCandidate,
  snapshot: EvaluationSnapshot,
): string | null {
  if (candidate.type !== 'REACH_BASELINE') return null;
  
  const pillarName = getPillarName(snapshot, candidate.pillarId);
  return `Required for ${pillarName} baseline readiness.`;
}

/**
 * Build explanation for spotlight priority boost
 * Uses pre-computed spotlightMatch from scoring phase
 */
function buildSpotlightExplanation(candidate: ScoredCandidate): string | null {
  const { spotlightMatch } = candidate;
  if (!spotlightMatch?.matched) return null;
  
  return `Spotlight: ${spotlightMatch.spotlightTitle} (×${spotlightMatch.multiplier} priority).`;
}

/**
 * Build all explanations for a candidate
 * Returns 2-4 bullet points explaining why this upgrade was chosen
 */
function buildExplanations(
  candidate: ScoredCandidate,
  snapshot: EvaluationSnapshot,
): string[] {
  const explanations: string[] = [];
  
  // Priority explanations (most important first)
  
  // 1. Closest win / Go-No-Go (highest priority)
  const closestWin = buildClosestWinExplanation(candidate, snapshot);
  if (closestWin) explanations.push(closestWin);
  
  const goNoGo = buildGoNoGoExplanation(candidate, snapshot);
  if (goNoGo && !closestWin) explanations.push(goNoGo);
  
  // 2. Category-specific explanation
  const telemetry = buildTelemetryExplanation(candidate);
  if (telemetry) explanations.push(telemetry);
  
  const vitality = buildVitalityExplanation(candidate);
  if (vitality) explanations.push(vitality);
  
  const baseline = buildBaselineExplanation(candidate, snapshot);
  if (baseline) explanations.push(baseline);
  
  // 3. Spotlight explanation (when matched)
  const spotlight = buildSpotlightExplanation(candidate);
  if (spotlight) explanations.push(spotlight);
  
  // 4. Leverage explanation (always include)
  explanations.push(buildLeverageExplanation(candidate));
  
  // 5. Confidence explanation (include if not 100%)
  if (candidate.confidence < 1.0) {
    explanations.push(buildConfidenceExplanation(candidate));
  }
  
  // Limit to 4 explanations
  return explanations.slice(0, 4);
}

/**
 * Build move metadata for a candidate
 */
function buildMove(candidate: ScoredCandidate): UpgradeMove {
  return {
    kind: candidate.moveKind,
    description: candidate.moveDescription,
    delta: candidate.completesGoNoGo ? 1 : undefined,
  };
}

/**
 * Convert a scored candidate to a full CandidateUpgrade with explanations
 */
function buildCandidateUpgrade(
  candidate: ScoredCandidate,
  snapshot: EvaluationSnapshot,
): CandidateUpgrade {
  const explanations = buildExplanations(candidate, snapshot);
  const move = buildMove(candidate);
  
  // Decorate tags with spotlight (using pre-computed match from scoring phase)
  let tags = candidate.tags;
  if (candidate.spotlightMatch?.matched && candidate.spotlightMatch.spotlightId) {
    tags = [...(tags ?? []), `spotlight:${candidate.spotlightMatch.spotlightId}`];
  }
  
  // Build spotlight decoration if matched (for frontend rendering)
  const spotlight = candidate.spotlightMatch?.matched && candidate.spotlightMatch.spotlightId
    ? {
        id: candidate.spotlightMatch.spotlightId,
        title: candidate.spotlightMatch.spotlightTitle ?? '',
        kind: 'org_focus' as const,
      }
    : undefined;
  
  const candidateVocab = getUpgradeTypeVocabulary(candidate.type);
  return {
    // Base UpgradeRecommendation fields
    type: candidate.type,
    typeLabel: candidateVocab.label,
    typeDescription: candidateVocab.description,
    recommendationKey: buildRecommendationKey(candidate.type, {
      rulepackId: candidate.rulepackId,
      ruleId: candidate.ruleId,
      missingContextKey: candidate.missingContextKey,
    }),
    title: candidate.title,
    action: candidate.action,
    priority: Math.round(candidate.score * 100), // Convert score to priority for backward compat
    pillarId: candidate.pillarId,
    rulepackId: candidate.rulepackId,
    ruleId: candidate.ruleId,
    checkId: candidate.checkId,
    evidence: candidate.evidence,
    impact: candidate.impact,
    effort: candidate.effort,
    tags,
    spotlight,
    
    // CandidateUpgrade extensions
    score: candidate.score,
    isClosestWin: candidate.isClosestWin,
    completesGoNoGo: candidate.completesGoNoGo,
    moves: move,
    explainWhyChosen: explanations,
    confidence: candidate.confidence,
  };
}
