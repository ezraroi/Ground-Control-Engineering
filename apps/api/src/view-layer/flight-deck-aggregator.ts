// apps/api/src/view-layer/flight-deck-aggregator.ts
// Flight Deck - Service-level data aggregation
//
// DESIGN: Truth vs. Configuration
// - Snapshot contains TruthCheckResult (truth only)
// - ConfigResolver hydrates config fields at view-time
// - This ensures engineers always see current guidance

import type { PrismaClient } from '../db/prisma.js';
import type { MomentumQueryService } from '../db/queries/momentum-query-service.js';
import type {
  ServiceDeck,
  ServiceCockpit,
  NextBestUpgrade,
  FlightReadiness,
  ProtocolSummary,
  ProtocolDetail,
  ProtocolRule,
  Core,
  Circuit,
  ReadinessState,
  EvidencePayload,
  EvidenceTarget,
  EvidenceConclusion,
  SignalEvidence,
  ServiceDeckOptions,
  EvidenceOptions,
  TelemetrySignalDetail,
} from '@ground-control/shared';
import { masteryToReadiness } from '@ground-control/shared';
import type { EvaluationSnapshot, RulepackResult, TruthCheckResult, ReadinessStatus } from '../domain/interfaces/snapshot.js';
import type { PillarConfig } from '../domain/interfaces/pillar.js';
import type { RulepackConfig } from '../domain/interfaces/rulepack.js';
import type { UpgradeType } from '@ground-control/shared';
import { selectNextBestUpgrade, type ReadinessConfig } from './next-best-upgrade/index.js';
import type { FocusModeConfig } from '../config/focus-mode-schemas.js';
import { buildRuleKey } from './recommendation-dedup.js';
import { RECOMMENDATION_TYPE_DEFAULTS } from './recommendation-constants.js';
import type { RuleLink } from '../config/schemas.js';
import type { ImpactLevel, EffortLevel } from '../domain/interfaces/rulepack.js';
import { createLogger } from '../lib/logger.js';
import type { CheckRegistry } from '../engine/registries/check-registry.js';
import type { ConfigResolver } from '../config/config-resolver.js';
import type { MomentumTimeframe } from '@ground-control/shared';
import { 
  buildMomentumData,
  generateEmptyMomentumData,
} from '../domain/momentum/index.js';
import { deriveCircuitState, calculateDegradingProgress, calculateHoursSinceLastPass } from '../enrichment/vitality-evaluator.js';
import { deriveCoreState, deriveProtocolState } from '../enrichment/core-evaluator.js';
import { getVitalityThresholdsForRulepack } from '../config/loader.js';
import {
  getUpgradeTypeVocabulary,
  getReadinessStateVocabulary,
  getCircuitStateVocabulary,
  getCircuitStateDescription,
  getCoreStateVocabulary,
  getCoreReadinessHint,
  getProtocolStateVocabulary,
  getBadgeTypeVocabulary,
  getCoachingTopicVocabulary,
  getEvidenceConclusionVocabulary,
  mapCheckStatusToConclusion,
  mapProtocolStateToConclusion,
  mapReadinessToConclusion,
  formatRuleCriteria,
  formatLadderCriteria,
  formatGatekeeperProtocolCriteria,
  getBlockedSignalLabel,
} from './vocabulary-provider.js';
import type { CheckStatus, ErrorKind } from '../domain/schemas/enums.js';
import { CHECK_STATUS } from '../domain/schemas/enums.js';
import { resolveCelebrationTier } from '../domain/celebration.js';
import { buildCelebrationText } from './celebration-vocabulary.js';
import { buildTelemetrySignals } from './telemetry-signals.js';

const logger = createLogger('flight-deck-aggregator');

// ─────────────────────────────────────────────────────────────────
// Config-derived helpers (resolve at view time, not stored in truth)
// ─────────────────────────────────────────────────────────────────

/**
 * Determine if a rule affects badge outcome, derived from rulepack config.
 * - GATEKEEPER: true when rule.blocking !== false (default true)
 * - LADDER: always true (all rules contribute via MIN aggregation)
 */
function isRuleAffectingBadge(rulepackConfig: RulepackConfig | undefined, ruleId: string): boolean {
  if (!rulepackConfig) return true;
  if (rulepackConfig.badge.type === 'LADDER') return true;
  const ruleConfig = rulepackConfig.rules.find(r => r.ruleId === ruleId);
  return ruleConfig?.blocking !== false;
}

// ─────────────────────────────────────────────────────────────────
// Icon Resolution (OCP-compliant: config-driven with pillar fallback)
// ─────────────────────────────────────────────────────────────────

/**
 * Pillar-based fallback icons (pillars are stable, ~5 total)
 * Used when rulepack doesn't specify an explicit icon
 */
const PILLAR_ICONS: Record<string, string> = {
  production_health: 'heart-pulse',
  delivery_confidence: 'rocket',
  cloud_native: 'cloud',
  ai_development_readiness: 'brain',
};

/** Default icon when no pillar match */
const DEFAULT_CORE_ICON = 'award';

// ─────────────────────────────────────────────────────────────────
// Internal types
// ─────────────────────────────────────────────────────────────────

interface ServiceInfo {
  id: string;
  displayName: string;
  ownerTeamId: string;
  ownerTeamDisplayName?: string;
  repoRef: string | null;
  lifecycle: string | null;
  language: string | null;
  serviceMetadata?: {
    projectPath?: string;
    projectId?: string;
    k8sCluster?: string;
  } | null;
}


// ─────────────────────────────────────────────────────────────────
// Service-scoped upgrade brief types
// ─────────────────────────────────────────────────────────────────

interface ParsedServiceRecommendationKey {
  type: UpgradeType;
  missingContextKey?: string;
  rulepackId?: string;
  ruleId?: string;
}

/** Service-scoped upgrade brief result (single-service altitude) */
export interface ServiceUpgradeBriefResult {
  recommendationKey: string;
  type: UpgradeType;
  typeLabel: string;
  typeDescription: string;
  title: string;
  upgradeTitle?: string;
  whyItMatters?: string;
  nextStep: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  scope: { servicesCount: number; teamsCount: number };
  coverage: { evaluatedPct: number; lastEvalTs: string };
  statusSummary: { blocked: number; failing: number; oneStepAway: number };
  topTeams: Array<{ teamId: string; teamName: string; servicesCount: number }>;
  links?: RuleLink[];
}

/**
 * Merge links from rule and rulepack levels (deduplicates by URL)
 */
function mergeLinks(
  ruleLinks?: RuleLink[],
  rulepackLinks?: RuleLink[],
): RuleLink[] | undefined {
  const merged = [...(ruleLinks ?? []), ...(rulepackLinks ?? [])];
  if (merged.length === 0) return undefined;
  const seen = new Set<string>();
  return merged.filter(link => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  });
}

// ─────────────────────────────────────────────────────────────────
// FlightDeckAggregator
// ─────────────────────────────────────────────────────────────────

/**
 * FlightDeckAggregator - Produces service-level views for Flight Deck
 *
 * Responsibilities:
 * - Transform EvaluationSnapshot + Service + Config into ServiceDeck
 * - Derive Cores from badges with achievementType: CORE
 * - Derive Circuits from badges with achievementType: CIRCUIT
 * - Build FlightReadiness progress from required rulepacks + baseline status
 * - Build filtered/sorted ProtocolSummary list from rulepack results
 * - Produce Evidence payloads for the Evidence Drawer
 */
export class FlightDeckAggregator {
  private readonly rulepacksByPillar: Map<string, string[]>;

  constructor(
    private readonly db: PrismaClient,
    private readonly pillars: PillarConfig[],
    private readonly rulepacks: RulepackConfig[],
    private readonly checkRegistry: CheckRegistry,
    private readonly configResolver: ConfigResolver,
    private readonly momentumQueryService: MomentumQueryService,
  ) {
    // Build lookup: pillarId → rulepackIds[]
    this.rulepacksByPillar = new Map();
    for (const rp of rulepacks) {
      const existing = this.rulepacksByPillar.get(rp.pillarId) ?? [];
      existing.push(rp.id);
      this.rulepacksByPillar.set(rp.pillarId, existing);
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // Main: getDeck
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get combined Flight Deck data for a service
   */
  async getDeck(
    serviceId: string,
    service: ServiceInfo,
    snapshot: EvaluationSnapshot | null,
    options: ServiceDeckOptions & { focusModeConfig?: FocusModeConfig } = {},
  ): Promise<ServiceDeck> {
    const startTime = Date.now();
    const { pillar = 'all', timeframe = '7d' } = options;

    logger.info({ 
      serviceId, 
      pillar,
      focus: options.focus ?? null,
    }, 'DECK: start');

    // If no snapshot, return empty deck
    if (!snapshot) {
      const durationMs = Date.now() - startTime;
      logger.info({ serviceId, hasSnapshot: false, durationMs }, 'DECK: done (empty)');
      return this.emptyDeck(serviceId, service);
    }

    // Build cockpit
    const cockpit = await this.buildCockpit(serviceId, service, snapshot, timeframe);

    // Build next best upgrade (focusModeConfig passed from caller who has access to focusModes)
    const nextBestUpgrade = this.buildNextBestUpgrade(snapshot, options.focusModeConfig);

    // Build flight readiness (replaces mastery ladder)
    const flightReadiness = this.buildFlightReadiness(snapshot, pillar);

    // Build protocols list (default priority order, client re-sorts as needed)
    const protocols = this.buildProtocols(snapshot, pillar);

    // Check for telemetry missing
    const hasTelemetryMissing = this.hasTelemetryMissing(snapshot);
    const telemetrySignals = hasTelemetryMissing
      ? this.buildTelemetrySignalDetails(snapshot)
      : undefined;

    const durationMs = Date.now() - startTime;
    logger.info({ 
      serviceId, 
      hasSnapshot: true,
      hasNBU: !!nextBestUpgrade,
      protocolCount: protocols.length,
      durationMs,
    }, 'DECK: done');

    return {
      cockpit,
      nextBestUpgrade,
      flightReadiness,
      protocols,
      hasTelemetryMissing,
      telemetrySignals,
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Protocol Detail
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get detailed protocol view with all rules
   */
  getProtocolDetail(
    snapshot: EvaluationSnapshot | null,
    protocolId: string,
  ): ProtocolDetail | null {
    if (!snapshot) {
      return null;
    }

    const rulepackResult = snapshot.rulepackResults.find(r => r.rulepackId === protocolId);
    if (!rulepackResult) {
      return null;
    }

    const rulepackConfig = this.rulepacks.find(r => r.id === protocolId);
    const state = deriveProtocolState(rulepackResult.applicability, rulepackResult.badge.baselineMet);
    const baselineMet = rulepackResult.badge.baselineMet;

    // Hydrate checks with config for display
    const rules: ProtocolRule[] = rulepackResult.checks.map(truthCheck => {
      const check = this.configResolver.hydrateCheck(truthCheck);
      
      // Determine if this rule is baseline-critical
      // A rule is baseline-critical if:
      // 1. It's failing (NOT_MET or BLOCKED)
      // 2. AND the protocol baseline is not met
      // This means fixing this rule contributes to reaching baseline
      const isBaselineCritical = 
        (check.status === CHECK_STATUS.NOT_MET || check.blockingStatus === 'BLOCKED') &&
        !baselineMet;
      
      return {
        ruleId: check.ruleId,
        // Use human-readable name from YAML, fallback to ruleId (not displayValue which is observed value)
        title: check.name || check.ruleId,
        state: this.checkStatusToRuleState(check.status, check.blockingStatus),
        implication: check.implication,
        remediation: check.remediation,
        impact: check.impact,
        effort: check.effort,
        tags: check.tags,
        displayValue: check.displayValue,
        isBaselineCritical,
        remediationUrl: undefined, // TODO: Add to YAML config if needed
        evidenceUrl: `/services/${snapshot.serviceId}/evidence?targetType=rule&targetId=${check.ruleId}`,
      };
    });

    const detailVocab = getProtocolStateVocabulary(state);
    return {
      protocolId,
      name: rulepackConfig?.name,
      description: rulepackConfig?.description,
      state,
      stateLabel: detailVocab.label,
      stateDescription: detailVocab.description,
      badgeType: rulepackConfig?.badge.type,
      // Note: achievementType is now derived from check windowType, stored in badge result
      achievementType: rulepackResult.badge.achievementType,
      baseline: rulepackResult.badge.baselineRequired,
      currentLevel: rulepackResult.badge.badgeLevel,
      rules,
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Evidence Payload
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get evidence payload for the Evidence Drawer
   */
  getEvidence(
    snapshot: EvaluationSnapshot | null,
    options: EvidenceOptions,
  ): EvidencePayload | null {
    if (!snapshot) {
      return null;
    }

    const { targetType, targetId } = options;

    let target: EvidenceTarget;
    let conclusion: EvidenceConclusion;
    let signals: SignalEvidence[] = [];
    let telemetryMissing: EvidencePayload['telemetryMissing'];
    
    // Badge fields - for mechanism icon display in drawer
    let badgeType: EvidencePayload['badgeType'];
    let badgeLevel: EvidencePayload['badgeLevel'];
    let baselineRequired: EvidencePayload['baselineRequired'];
    
    // Rules summary - for protocol evidence shortlist
    let rulesSummary: EvidencePayload['rulesSummary'];
    
    // Coaching fields - for "Evidence → Action" loop
    let implication: string | undefined;
    let remediation: string | undefined;
    let impact: EvidencePayload['impact'];
    let effort: EvidencePayload['effort'];
    
    // Evidence fields
    let displayValue: string | undefined;
    
    // Evidence V2 fields - links and raw from check
    let links: EvidencePayload['links'];
    let raw: EvidencePayload['raw'];
    let evidenceVersion: EvidencePayload['evidenceVersion'];

    if (targetType === 'rule' || targetType === 'check') {
      // Find the truth check
      let truthCheck: TruthCheckResult | undefined;
      for (const rp of snapshot.rulepackResults) {
        truthCheck = rp.checks.find(c => 
          targetType === 'rule' ? c.ruleId === targetId : c.checkId === targetId
        );
        if (truthCheck) break;
      }

      if (!truthCheck) {
        return null;
      }

      // Hydrate with config for display
      const check = this.configResolver.hydrateCheck(truthCheck);

      target = {
        type: targetType,
        id: targetId,
        title: check.name || check.ruleId,
      };

      const conclusionState = mapCheckStatusToConclusion(
        check.status as CheckStatus,
        check.errorKind as ErrorKind | undefined,
      );
      const conclusionVocab = getEvidenceConclusionVocabulary(conclusionState);
      
      // Resolve rule config for criteria
      const ruleConfig = this.rulepacks
        .flatMap(rp => rp.rules)
        .find(r => r.ruleId === truthCheck.ruleId);
      
      conclusion = {
        state: conclusionState,
        stateLabel: conclusionVocab.label,
        stateDescription: conclusionVocab.description,
        summary: check.displayValue,
        criteria: formatRuleCriteria(ruleConfig?.criteriaText, ruleConfig?.threshold),
      };

      signals = this.buildSignalsForCheck(truthCheck, snapshot);

      if (check.blockingStatus === 'BLOCKED' && check.missingContextKey) {
        const contextError = snapshot.contextErrors[check.missingContextKey];
        telemetryMissing = {
          missingSignals: [check.missingContextKey],
          howToConnect: check.missingSignalText,
          reason: contextError?.kind === 'COLLECTOR_FAILED' ? contextError.message : undefined,
        };
      }
      
      // Extract coaching fields from rule config
      implication = check.implication;
      // Only include remediation for NOT_MET states (actionable)
      if (check.status === CHECK_STATUS.NOT_MET || check.status === 'WARN') {
        remediation = check.remediation;
      }
      impact = check.impact;
      effort = check.effort;
      
      // Evidence field - what was observed
      displayValue = check.displayValue;
      
      // Evidence V2 - extended evidence from check
      links = check.evidence?.links;
      raw = check.evidence?.raw;
      evidenceVersion = check.evidence?.version;
    } else if (targetType === 'protocol') {
      const rulepackResult = snapshot.rulepackResults.find(r => r.rulepackId === targetId);
      if (!rulepackResult) {
        return null;
      }

      const rulepackConfig = this.rulepacks.find(r => r.id === targetId);
      const state = deriveProtocolState(rulepackResult.applicability, rulepackResult.badge.baselineMet);

      target = {
        type: 'protocol',
        id: targetId,
        title: rulepackConfig?.name,
      };

      const conclusionState = mapProtocolStateToConclusion(state);
      const conclusionVocab = getEvidenceConclusionVocabulary(conclusionState);
      
      // Resolve criteria based on badge type
      const pillar = this.pillars.find(p => p.id === rulepackResult.pillarId);
      let criteria: string | undefined;
      if (rulepackConfig?.badge.type === 'LADDER') {
        criteria = formatLadderCriteria(rulepackConfig.badge.thresholds);
      } else if (rulepackConfig?.badge.type === 'GATEKEEPER') {
        const blockingCount = rulepackResult.checks.filter(c => {
          const rule = rulepackConfig.rules.find(r => r.ruleId === c.ruleId);
          return rule?.blocking !== false;
        }).length;
        criteria = formatGatekeeperProtocolCriteria(blockingCount);
      }
      
      conclusion = {
        state: conclusionState,
        stateLabel: conclusionVocab.label,
        stateDescription: conclusionVocab.description,
        summary: rulepackResult.badge.rationale ?? conclusionVocab.description,
        criteria,
        baseline: rulepackResult.badge.baselineRequired ? {
          required: rulepackResult.badge.baselineRequired,
          pillarName: pillar!.name,
          baselineMet: rulepackResult.badge.baselineMet,
        } : undefined,
      };
      
      // Badge info for mechanism icon display
      badgeType = rulepackConfig?.badge.type;
      badgeLevel = rulepackResult.badge.badgeLevel;
      baselineRequired = rulepackResult.badge.baselineRequired;

      // Build rules summary for protocol evidence — all applicable rules with state
      rulesSummary = rulepackResult.checks
        .filter(c => c.blockingStatus !== 'NEUTRAL')
        .map(c => {
          const hydrated = this.configResolver.hydrateCheck(c);
          return {
            ruleId: c.ruleId,
            title: hydrated.name || c.ruleId,
            state: this.checkStatusToRuleState(c.status, c.blockingStatus),
            affectsBadge: isRuleAffectingBadge(rulepackConfig, c.ruleId),
          };
        });

      // Aggregate signals from all checks
      for (const truthCheck of rulepackResult.checks) {
        signals.push(...this.buildSignalsForCheck(truthCheck, snapshot));
      }

      // Check for missing telemetry in protocol (blocked checks)
      // Need to hydrate to get missingSignalText
      const missingChecks = rulepackResult.checks.filter(
        c => c.blockingStatus === 'BLOCKED' && c.missingContextKey
      );
      if (missingChecks.length > 0) {
        const hydratedFirst = this.configResolver.hydrateCheck(missingChecks[0]);
        const firstKey = missingChecks[0].missingContextKey!;
        const contextError = snapshot.contextErrors[firstKey];
        telemetryMissing = {
          missingSignals: [...new Set(missingChecks.map(c => c.missingContextKey!))],
          howToConnect: hydratedFirst.missingSignalText,
          reason: contextError?.kind === 'COLLECTOR_FAILED' ? contextError.message : undefined,
        };
      }
      
      // For protocol, prefer a badge-affecting failing check for coaching text
      const failingTruthCheck =
        rulepackResult.checks.find(c => isRuleAffectingBadge(rulepackConfig, c.ruleId) && c.status === CHECK_STATUS.NOT_MET)
        ?? rulepackResult.checks.find(c => c.status === CHECK_STATUS.NOT_MET);
      if (failingTruthCheck) {
        const failingCheck = this.configResolver.hydrateCheck(failingTruthCheck);
        implication = failingCheck.implication;
        remediation = failingCheck.remediation;
        impact = failingCheck.impact;
        effort = failingCheck.effort;
      }
      
      // Evidence V2 - aggregate links from all checks, use first check's raw/version
      const allLinks = rulepackResult.checks
        .flatMap(c => c.evidence?.links ?? []);
      if (allLinks.length > 0) {
        links = allLinks;
      }
      // Use the first check with evidence for raw and version
      const checkWithEvidence = rulepackResult.checks.find(c => c.evidence?.raw);
      if (checkWithEvidence?.evidence) {
        raw = checkWithEvidence.evidence.raw;
        evidenceVersion = checkWithEvidence.evidence.version;
      }
    } else {
      // Service-level evidence
      target = {
        type: 'service',
        id: snapshot.serviceId,
        title: 'Service Overview',
      };

      const overallState = this.getOverallReadinessStatus(snapshot);
      const readinessState = masteryToReadiness(overallState);
      const conclusionState = mapReadinessToConclusion(readinessState);
      const conclusionVocab = getEvidenceConclusionVocabulary(conclusionState);
      conclusion = {
        state: conclusionState,
        stateLabel: conclusionVocab.label,
        stateDescription: conclusionVocab.description,
        summary: conclusionVocab.description,
      };
      // No specific implication/remediation at service level
    }

    const { evaluatedRuleCount, totalRuleCount } = snapshot.telemetryCoverage;
    const evaluatedPct = totalRuleCount > 0
      ? Math.round((evaluatedRuleCount / totalRuleCount) * 100)
      : 0;

    const evalCoverageVocab = getCoachingTopicVocabulary('evaluationCoverage');

    return {
      target,
      conclusion,
      coverage: {
        evaluatedPct,
        lastEvaluatedAt: snapshot.timestamp,
        label: evalCoverageVocab.label,
        description: evalCoverageVocab.description,
      },
      signals,
      versions: {
        protocolVersion: snapshot.scoringPolicyVersion,
      },
      telemetryMissing,
      // Badge fields (for protocol evidence)
      badgeType,
      badgeLevel,
      baselineRequired,
      // Rules summary (for protocol evidence shortlist)
      rulesSummary,
      // Coaching fields
      implication,
      remediation,
      impact,
      effort,
      // Evidence fields
      displayValue,
      // Evidence V2 - extended evidence from check
      links,
      raw,
      evidenceVersion,
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: Build Cockpit
  // ─────────────────────────────────────────────────────────────────

  private async buildCockpit(
    serviceId: string,
    service: ServiceInfo,
    snapshot: EvaluationSnapshot,
    timeframe: '7d' | '30d' | '90d',
  ): Promise<ServiceCockpit> {
    // Get overall readiness state
    const overallReadinessStatus = this.getOverallReadinessStatus(snapshot);
    const overallReadiness = masteryToReadiness(overallReadinessStatus);

    // Get per-pillar readiness
    const byPillar: Record<string, ReadinessState> = {};
    for (const [pillarId, state] of Object.entries(snapshot.pillarReadiness)) {
      byPillar[pillarId] = masteryToReadiness(state);
    }

    // Compute coverage
    const { evaluatedRuleCount, totalRuleCount } = snapshot.telemetryCoverage;
    const evaluatedPct = totalRuleCount > 0
      ? Math.round((evaluatedRuleCount / totalRuleCount) * 100)
      : 0;

    // Build cores and circuits
    const cores = this.buildCores(snapshot);
    const circuits = this.buildCircuits(snapshot);

    // Get momentum history (raw values, excludes incomplete today)
    const momentumHistory = await this.getServiceMomentumHistory(serviceId, timeframe);

    // Construct external URLs
    const repoUrl = this.constructRepoUrl(service);
    const backstageUrl = this.constructBackstageUrl(service);

    const readinessVocab = getReadinessStateVocabulary(overallReadiness);

    return {
      serviceId,
      serviceName: service.displayName,
      ownerTeamId: service.ownerTeamId,
      ownerTeamName: service.ownerTeamDisplayName,
      repoUrl,
      backstageUrl,
      stack: service.language ?? undefined,
      readiness: {
        overall: overallReadiness,
        overallLabel: readinessVocab.label,
        overallDescription: readinessVocab.description,
        byPillar,
      },
      coverage: {
        evaluatedPct,
        lastEvaluatedAt: snapshot.timestamp,
        label: getCoachingTopicVocabulary('evaluationCoverage').label,
        description: getCoachingTopicVocabulary('evaluationCoverage').description,
      },
      cores,
      totalCoresAvailable: this.computeTotalCoresAvailable(snapshot),
      totalCoresRequired: this.computeTotalCoresRequired(snapshot),
      circuits,
      momentum: buildMomentumData(momentumHistory, timeframe),
      celebration: this.buildCelebration(cores, circuits, overallReadiness),
    };
  }

  /**
   * Compute celebration from circuits + cores + readiness.
   * Domain function resolves the tier; vocabulary builds the text.
   */
  private buildCelebration(
    cores: Core[],
    circuits: Circuit[],
    readiness: ReadinessState,
  ) {
    const allCircuitsNominal = circuits.length > 0 && circuits.every(c => c.state === 'nominal');
    const isFlightReady = readiness === 'flight_ready';
    const coresEarned = cores.filter(c => c.state === 'earned').length;
    const totalCores = cores.filter(c => c.state !== 'not_applicable').length;
    const allCoresEarned = totalCores > 0 && coresEarned === totalCores;

    const tier = resolveCelebrationTier({ allCircuitsNominal, isFlightReady, allCoresEarned });
    if (!tier) return undefined;

    const requiredCoresRemaining = cores.filter(c => c.requiredForReadiness && c.state !== 'earned').length;

    return {
      tier,
      ...buildCelebrationText({ altitude: 'service', tier, coresEarned, totalCores, requiredCoresRemaining }),
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: Build Next Best Upgrade
  // ─────────────────────────────────────────────────────────────────

  private buildNextBestUpgrade(
    snapshot: EvaluationSnapshot,
    focusModeConfig?: FocusModeConfig,
  ): NextBestUpgrade | null {
    // Build readiness config: a rulepack is "required" when it has a defined baseline
    const readinessConfig: ReadinessConfig = {
      isRulepackRequiredForPillar: (_pillarId: string, rulepackId: string) => {
        const rp = snapshot.rulepackResults.find(r => r.rulepackId === rulepackId);
        return rp?.badge.baselineRequired !== undefined;
      },
    };

    // Pass configResolver and rulepacks for check hydration and vitality threshold lookup
    const result = selectNextBestUpgrade(snapshot, readinessConfig, {
      focusModeConfig,
      configResolver: this.configResolver,
      rulepacks: this.rulepacks,
    });

    if (!result.primary) {
      return null;
    }

    const primary = result.primary;
    // Use the algorithm's pre-computed recommendationKey (from buildRecommendationKey).
    // For UNBLOCK_TELEMETRY this is telemetry:<signal>, for others it's type-specific.
    const recommendationKey = primary.recommendationKey;

    // Find the check/rule for more details and hydrate
    const rulepackResult = snapshot.rulepackResults.find(r => r.rulepackId === primary.rulepackId);
    const truthCheck = rulepackResult?.checks.find(c => c.ruleId === primary.ruleId);
    const check = truthCheck ? this.configResolver.hydrateCheck(truthCheck) : undefined;

    // Filter out alternatives sharing the primary's recommendationKey (same signal/action)
    const alternatives = result.alternatives
      .filter(alt => alt.recommendationKey !== primary.recommendationKey)
      .slice(0, 3)
      .map(alt => {
        const altVocab = getUpgradeTypeVocabulary(alt.type);
        // Look up achievement type from rulepack result (Charter P6: Foundation vs Vitality must be obvious)
        const altRulepackResult = snapshot.rulepackResults.find(r => r.rulepackId === alt.rulepackId);
        // impact and effort are required in RawCandidate (config validated at startup)
        // Non-null assertions are safe here because config validation guarantees these exist
        return {
          id: alt.recommendationKey,
          type: alt.type,
          recommendationKey: alt.recommendationKey,
          title: alt.title,
          typeLabel: altVocab.label,
          typeDescription: altVocab.description,
          achievementType: altRulepackResult?.badge.achievementType,
          impact: alt.impact!,
          effort: alt.effort!,
        };
      });

    const { evaluatedRuleCount, totalRuleCount } = snapshot.telemetryCoverage;
    const evaluatedPct = totalRuleCount > 0
      ? Math.round((evaluatedRuleCount / totalRuleCount) * 100)
      : 0;

    // Config validation guarantees implication/remediation exist on check
    // If check hydration failed (shouldn't happen), use action as contextual fallback
    // Non-null assertions for impact/effort are safe due to config validation at startup
    const primaryVocab = getUpgradeTypeVocabulary(primary.type);
    return {
      id: recommendationKey,
      type: primary.type,
      recommendationKey,
      title: primary.title,
      typeLabel: primaryVocab.label,
      typeDescription: primaryVocab.description,
      implication: check?.implication,
      remediation: check?.remediation,
      impact: primary.impact!,
      effort: primary.effort!,
      moves: {
        kind: primary.moves.kind,
        description: primary.moves.description,
      },
      evidence: {
        evaluatedCoveragePct: evaluatedPct,
        lastEvalTs: snapshot.timestamp,
        ruleId: primary.ruleId,
        checkId: primary.checkId,
        protocolId: primary.rulepackId,
      },
      rulepackId: primary.rulepackId,
      ruleId: primary.ruleId,
      alternatives,
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: Build Flight Readiness (replaces Mastery Ladder)
  // ─────────────────────────────────────────────────────────────────

  private buildFlightReadiness(snapshot: EvaluationSnapshot, pillarFilter: string): FlightReadiness {
    // Filter rulepacks by pillar if specified
    const relevantRulepacks = pillarFilter === 'all'
      ? snapshot.rulepackResults
      : snapshot.rulepackResults.filter(r => r.pillarId === pillarFilter);

    // Only count required rulepacks (baselineRequired defined), excluding not_applicable
    const requiredRulepacks = relevantRulepacks.filter(r => {
      if (r.badge.baselineRequired === undefined) return false;
      return r.applicability !== 'NOT_APPLICABLE';
    });

    const totalProtocols = requiredRulepacks.length;
    const metCount = requiredRulepacks.filter(r =>
      deriveProtocolState(r.applicability, r.badge.baselineMet) === 'met'
    ).length;
    const belowCount = totalProtocols - metCount;

    return {
      totalProtocols,
      metCount,
      belowCount,
      isFlightReady: belowCount === 0 && totalProtocols > 0,
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: Build Protocols List (filtered + sorted)
  // ─────────────────────────────────────────────────────────────────

  private buildProtocols(
    snapshot: EvaluationSnapshot,
    pillarFilter: string,
  ): ProtocolSummary[] {
    // Filter by pillar if specified
    const relevantRulepacks = pillarFilter === 'all'
      ? snapshot.rulepackResults
      : snapshot.rulepackResults.filter(r => r.pillarId === pillarFilter);

    // Exclude not_applicable protocols entirely (read from pre-computed applicability)
    const applicableRulepacks = relevantRulepacks.filter(rp =>
      rp.applicability !== 'NOT_APPLICABLE'
    );

    // Build all protocol summaries
    const allSummaries = applicableRulepacks.map(rp => this.buildProtocolSummary(snapshot, rp));

    // Default priority sort for a deterministic API response
    // Client re-sorts as needed using the sort-support fields on each summary
    return [...allSummaries].sort((a, b) => {
      const aPriority = this.getProtocolPriority(a);
      const bPriority = this.getProtocolPriority(b);
      if (aPriority !== bPriority) return aPriority - bPriority;
      const aBlockers = a.blockerCount ?? 0;
      const bBlockers = b.blockerCount ?? 0;
      if (aBlockers !== bBlockers) return aBlockers - bBlockers;
      return a.name.localeCompare(b.name);
    });
  }

  /**
   * Build a single ProtocolSummary from a rulepack result
   */
  private buildProtocolSummary(snapshot: EvaluationSnapshot, rulepackResult: RulepackResult): ProtocolSummary {
    const rulepackConfig = this.rulepacks.find(r => r.id === rulepackResult.rulepackId);
    const state = deriveProtocolState(rulepackResult.applicability, rulepackResult.badge.baselineMet);

    // Only return topRule if there's an actionable failing check
    const topTruthCheck = rulepackResult.checks.find(
      c => c.status === CHECK_STATUS.NOT_MET && c.errorKind !== 'NOT_APPLICABLE'
    );

    const topRule = topTruthCheck
      ? (() => {
          const topCheck = this.configResolver.hydrateCheck(topTruthCheck);
          return {
            ruleId: topCheck.ruleId,
            title: topCheck.name || topCheck.ruleId,
            state: topCheck.status.toLowerCase(),
          };
        })()
      : undefined;

    // Sort-support fields — materialized once so the client can sort without a round-trip
    const blockerCount = rulepackResult.checks
      .filter(c => isRuleAffectingBadge(rulepackConfig, c.ruleId) && (c.status === CHECK_STATUS.NOT_MET || c.blockingStatus === 'BLOCKED')).length;

    const hydratedTopBlocker = topTruthCheck
      ? this.configResolver.hydrateCheck(topTruthCheck)
      : undefined;

    const protocolVocab = getProtocolStateVocabulary(state);
    const badgeVocab = rulepackConfig?.badge.type
      ? getBadgeTypeVocabulary(rulepackConfig.badge.type)
      : undefined;

    return {
      protocolId: rulepackResult.rulepackId,
      name: rulepackConfig?.name ?? rulepackResult.rulepackId,
      purpose: rulepackConfig?.description ?? '',
      state,
      stateLabel: protocolVocab.label,
      stateDescription: protocolVocab.description,
      badgeTypeLabel: badgeVocab?.label,
      badgeTypeDescription: badgeVocab?.description,
      achievementType: rulepackResult.badge.achievementType,
      badgeType: rulepackConfig?.badge.type,
      baseline: rulepackResult.badge.baselineRequired,
      currentLevel: rulepackResult.badge.badgeLevel,
      topRule,
      urls: {
        openUrl: `/services/${snapshot.serviceId}/protocols/${rulepackResult.rulepackId}`,
        evidenceUrl: `/services/${snapshot.serviceId}/evidence?targetType=protocol&targetId=${rulepackResult.rulepackId}`,
      },
      pillarId: rulepackResult.pillarId,
      blockerCount,
      topBlockerEffort: hydratedTopBlocker?.effort,
      topBlockerImpact: hydratedTopBlocker?.impact,
      requiredForReadiness: rulepackResult.badge.baselineRequired !== undefined,
    };
  }

  /**
   * Priority rank for protocol sort:
   * 1 = telemetry_missing (highest priority — unblock telemetry first)
   * 2 = below + CIRCUIT (vitality — protect live health)
   * 3 = below + CORE (foundation — reach baseline)
   * 4 = met (lowest priority)
   */
  private getProtocolPriority(protocol: ProtocolSummary): number {
    if (protocol.state === 'telemetry_missing') return 1;
    if (protocol.state === 'below' && protocol.achievementType === 'CIRCUIT') return 2;
    if (protocol.state === 'below') return 3;
    return 4; // met
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: Build Cores and Circuits
  // ─────────────────────────────────────────────────────────────────

  /**
   * Build ALL cores (not just earned) with state for popover display
   * State: earned | not_earned | telemetry_missing
   */
  private buildCores(snapshot: EvaluationSnapshot): Core[] {
    const cores: Core[] = [];
    
    // Get all CORE-type rulepack results (achievementType is derived from check windowType)
    const coreResults = snapshot.rulepackResults.filter(r => r.badge.achievementType === 'CORE');

    for (const rulepackResult of coreResults) {
      // Find the config for this rulepack result
      const rulepackConfig = this.rulepacks.find(rp => rp.id === rulepackResult.rulepackId);
      
      // Icon priority: explicit config > pillar fallback > default
      const icon = rulepackConfig?.icon 
        ?? PILLAR_ICONS[rulepackResult.pillarId] 
        ?? DEFAULT_CORE_ICON;
      
      // Get pillar name for tooltip
      const pillar = this.pillars.find(p => p.id === rulepackResult.pillarId);
      
      // Determine state using deriveCoreState (domain logic in enrichment layer)
      const state = deriveCoreState(rulepackResult.applicability, rulepackResult.badge.baselineMet);
      
      // For not-earned cores: resolve the top blocking rule for drawer routing
      // Skip recommendation for not_applicable cores (nothing to fix)
      let recommendationKey: string | undefined;
      let upgradeType: UpgradeType | undefined;

      if (state === 'not_earned') {
        const failingCheck = rulepackResult.checks.find(
          c => c.status !== 'PASS' && c.blockingStatus !== 'BLOCKED'
        );
        if (failingCheck) {
          recommendationKey = buildRuleKey({
            pillarId: rulepackResult.pillarId,
            rulepackId: rulepackResult.rulepackId,
            ruleId: failingCheck.ruleId,
          });
          upgradeType = 'REACH_BASELINE';
        }
      }

      const coreVocab = getCoreStateVocabulary(state);
      const requiredForReadiness = rulepackResult.badge.baselineRequired !== undefined;
      cores.push({
        id: rulepackResult.rulepackId,
        title: rulepackConfig?.name ?? rulepackResult.rulepackId,
        description: rulepackConfig?.description,
        icon,
        rationale: rulepackConfig?.rationale,
        earnedAt: state === 'earned' ? snapshot.timestamp : undefined,
        verifiedAt: snapshot.timestamp,
        rulepackId: rulepackResult.rulepackId,
        pillarId: rulepackResult.pillarId,
        pillarName: pillar?.name,
        state,
        stateLabel: coreVocab.label,
        stateDescription: coreVocab.description,
        requiredForReadiness,
        readinessHint: getCoreReadinessHint(requiredForReadiness),
        recommendationKey,
        upgradeType,
      });
    }

    return cores;
  }

  /**
   * Compute total number of cores available (CORE-type rulepacks)
   * Used for progress display: "5/8 earned"
   * 
   * Note: achievementType is now derived from check windowType and stored in results.
   * For fallback cases, we count all rulepacks since we don't know achievementType without evaluation.
   */
  private computeTotalCoresAvailable(snapshot?: EvaluationSnapshot): number {
    if (snapshot) {
      // Count CORE-type results from snapshot (achievementType is derived)
      return snapshot.rulepackResults.filter(r => r.badge.achievementType === 'CORE').length;
    }
    // Fallback: count all rulepacks (conservative estimate)
    return this.rulepacks.length;
  }

  /**
   * Count CORE-type rulepacks that are required for Flight Ready.
   * A Core is required when its baseline is defined (not NONE).
   */
  private computeTotalCoresRequired(snapshot?: EvaluationSnapshot): number {
    if (snapshot) {
      return snapshot.rulepackResults.filter(
        r => r.badge.achievementType === 'CORE' && r.badge.baselineRequired !== undefined,
      ).length;
    }
    return 0;
  }

  private buildCircuits(snapshot: EvaluationSnapshot): Circuit[] {
    const circuits: Circuit[] = [];

    for (const rulepackResult of snapshot.rulepackResults) {
      if (rulepackResult.badge.achievementType === 'CIRCUIT') {
        const rulepackConfig = this.rulepacks.find(r => r.id === rulepackResult.rulepackId);
        
        // V3: Get per-rulepack thresholds (allows different urgency profiles)
        const thresholds = getVitalityThresholdsForRulepack(rulepackConfig);
        
        // V3: Get lastPassedAt from stored truth and derive CircuitState
        // Scan-cadence independence: state is based on hours, not scan count
        // Pass baselineMet to handle "never passed" edge case correctly
        const lastPassedAt = rulepackResult.badge.lastPassedAt;
        const derivedState = deriveCircuitState(lastPassedAt, thresholds, new Date(), rulepackResult.badge.baselineMet);
        
        // Map internal CircuitState (uppercase) to shared CircuitState (lowercase)
        const state: Circuit['state'] = derivedState.toLowerCase() as Circuit['state'];
        
        // V3: Health ratio based on state (time-based calculation)
        // NOMINAL = 1.0, DEGRADING = intermediate based on time progress, DOWN = 0
        let healthRatio = 1.0;
        if (derivedState === 'DOWN') {
          healthRatio = 0;
        } else if (derivedState === 'DEGRADING') {
          // Calculate degrading progress using time-based thresholds
          const degradingProgress = calculateDegradingProgress(lastPassedAt, thresholds) ?? 0.5;
          healthRatio = 1.0 - (degradingProgress * 0.5); // 0.5 to 1.0 during degrading
        }

        // V3.1: Populate windowHint with time-in-state for tooltips
        // Domain logic (calculateHoursSinceLastPass) stays in enrichment layer
        let windowHint: string | undefined;
        if (derivedState !== 'NOMINAL') {
          const hours = calculateHoursSinceLastPass(lastPassedAt);
          if (hours !== undefined) {
            windowHint = `${state} for ${Math.round(hours)}h`;
          }
        }

        // Build contextual circuit state description with threshold info
        const circuitVocab = getCircuitStateVocabulary(state);
        const circuitDescription = (state === 'degrading' || state === 'down')
          ? getCircuitStateDescription(state, {
              hoursSinceLastPass: calculateHoursSinceLastPass(lastPassedAt),
              degradingAfterHours: thresholds.degradingAfterHours,
              downAfterHours: thresholds.downAfterHours,
            })
          : circuitVocab.description;

        circuits.push({
          id: rulepackResult.rulepackId,
          title: rulepackConfig?.name ?? rulepackResult.rulepackId,
          state,
          stateLabel: circuitVocab.label,
          stateDescription: circuitDescription,
          healthRatio,
          windowHint,
          rulepackId: rulepackResult.rulepackId,
        });
      }
    }

    return circuits;
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: Helpers
  // ─────────────────────────────────────────────────────────────────

  private getOverallReadinessStatus(snapshot: EvaluationSnapshot): ReadinessStatus {
    const states = Object.values(snapshot.pillarReadiness);
    if (states.includes('TELEMETRY_MISSING')) {
      return 'TELEMETRY_MISSING';
    }
    if (states.includes('PRE_FLIGHT')) {
      return 'PRE_FLIGHT';
    }
    return 'FLIGHT_READY';
  }


  private hasTelemetryMissing(snapshot: EvaluationSnapshot): boolean {
    return Object.values(snapshot.pillarReadiness).includes('TELEMETRY_MISSING');
  }

  /**
   * Delegate to the pure buildTelemetrySignals function, injecting
   * the class-level dependencies (config resolver, rulepack names).
   */
  private buildTelemetrySignalDetails(snapshot: EvaluationSnapshot): TelemetrySignalDetail[] {
    const resolveMissingSignalText = (rulepackId: string, ruleId: string): string | undefined => {
      const config = this.configResolver.getRuleConfigFields(rulepackId, ruleId);
      return config?.missingSignalText;
    };

    const rulepackNames: Record<string, string> = {};
    for (const rp of this.rulepacks) {
      rulepackNames[rp.id] = rp.name;
    }

    return buildTelemetrySignals(snapshot, resolveMissingSignalText, rulepackNames);
  }

  private checkStatusToRuleState(
    status: string,
    blockingStatus: string,
  ): ProtocolRule['state'] {
    if (blockingStatus === 'BLOCKED') {
      return 'missing_signal';
    }
    switch (status) {
      case 'PASS':
        return 'pass';
      case CHECK_STATUS.NOT_MET:
        return 'not_met';
      case 'WARN':
        return 'warn';
      default:
        return 'missing_signal';
    }
  }

  // Note: getWindowHint removed - windowDays no longer exists in badge config
  // Temporal patterns are handled by VitalityEvaluator using check's windowType


  private buildSignalsForCheck(
    check: TruthCheckResult,
    snapshot: EvaluationSnapshot,
  ): SignalEvidence[] {
    const signals: SignalEvidence[] = [];

    // Look up rulepack name for display
    const rulepackConfig = this.rulepacks.find(r => r.id === check.rulepackId);
    
    // Look up check name from registry for display
    const checkDef = this.checkRegistry.get(check.checkId);

    if (check.observedValue !== undefined) {
      // Evaluable check: truth observation with optional debug provenance
      signals.push({
        key: check.checkId,
        keyName: checkDef?.name,
        source: check.rulepackId,
        sourceName: rulepackConfig?.name,
        collector: check.collector,
        lastUpdatedTs: snapshot.timestamp,
        sample: [
          {
            label: 'Observed Value',
            value: check.displayValue || String(check.observedValue),
          },
        ],
        // Evidence V2 - passthrough extended evidence from check
        links: check.evidence?.links,
        raw: check.evidence?.raw,
        evidenceVersion: check.evidence?.version,
      });
    } else if (check.blockingStatus === 'BLOCKED') {
      // Blocked check: failed collection is still truth — surface collector error in raw
      const contextError = check.missingContextKey
        ? snapshot.contextErrors[check.missingContextKey]
        : undefined;
      signals.push({
        key: check.checkId,
        keyName: checkDef?.name,
        source: check.rulepackId,
        sourceName: rulepackConfig?.name,
        collector: check.collector,
        lastUpdatedTs: snapshot.timestamp,
        sample: [
          {
            label: 'Status',
            value: getBlockedSignalLabel(check.errorKind),
          },
        ],
        raw: contextError ? {
          errorKind: contextError.kind,
          message: contextError.message,
          missingContextKey: check.missingContextKey,
          blockingStatus: check.blockingStatus,
        } : undefined,
      });
    }
    // NEUTRAL checks (NOT_APPLICABLE) produce nothing — intentionally excluded

    return signals;
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: Flight Hours History
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get momentum history for a service (delegates to MomentumQueryService)
   */
  private async getServiceMomentumHistory(
    serviceId: string,
    timeframe: MomentumTimeframe,
  ): Promise<number[]> {
    return this.momentumQueryService.getServiceHistory(serviceId, timeframe);
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: Empty Deck
  // ─────────────────────────────────────────────────────────────────

  private emptyDeck(serviceId: string, service: ServiceInfo): ServiceDeck {
    const emptyReadinessVocab = getReadinessStateVocabulary('telemetry_missing');
    return {
      cockpit: {
        serviceId,
        serviceName: service.displayName,
        ownerTeamId: service.ownerTeamId,
        ownerTeamName: service.ownerTeamDisplayName,
        repoUrl: this.constructRepoUrl(service),
        backstageUrl: this.constructBackstageUrl(service),
        stack: service.language ?? undefined,
        readiness: {
          overall: 'telemetry_missing',
          overallLabel: emptyReadinessVocab.label,
          overallDescription: emptyReadinessVocab.description,
          byPillar: {},
        },
        coverage: {
          evaluatedPct: 0,
          lastEvaluatedAt: new Date().toISOString(),
          label: getCoachingTopicVocabulary('evaluationCoverage').label,
          description: getCoachingTopicVocabulary('evaluationCoverage').description,
        },
        cores: [],
        totalCoresAvailable: this.computeTotalCoresAvailable(),
        totalCoresRequired: this.computeTotalCoresRequired(),
        circuits: [],
        momentum: generateEmptyMomentumData('7d'),
      },
      nextBestUpgrade: null,
      flightReadiness: {
        totalProtocols: 0,
        metCount: 0,
        belowCount: 0,
        isFlightReady: false,
      },
      protocols: [],
      hasTelemetryMissing: true,
      telemetrySignals: [],
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Service-scoped upgrade brief
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get an upgrade brief scoped to a single service.
   * Returns brief data showing recommendation details for this specific service.
   */
  getUpgradeBrief(
    snapshot: EvaluationSnapshot,
    service: { id: string; displayName: string; ownerTeamId: string; ownerTeamDisplayName?: string },
    recommendationKey: string,
    type?: UpgradeType,
  ): ServiceUpgradeBriefResult | null {
    const parsed = this.parseServiceRecommendationKey(recommendationKey, type);
    if (!parsed) return null;

    const rulepackResults = snapshot.rulepackResults ?? [];

    if (parsed.type === 'UNBLOCK_TELEMETRY') {
      // Find a blocked check matching the missingContextKey
      for (const pack of rulepackResults) {
        for (const truthCheck of pack.checks ?? []) {
          if (truthCheck.blockingStatus === 'BLOCKED' && truthCheck.missingContextKey === parsed.missingContextKey) {
            const check = this.configResolver.hydrateCheck(truthCheck);
            const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);

            // Collect all rulepacks blocked by this missing key
            const blockedRulepacks: Array<{ id: string; name?: string; pillarId: string }> = [];
            for (const rp of rulepackResults) {
              for (const c of rp.checks ?? []) {
                if (c.blockingStatus === 'BLOCKED' && c.missingContextKey === parsed.missingContextKey) {
                  const rpConfig = this.rulepacks.find(r => r.id === rp.rulepackId);
                  if (!blockedRulepacks.some(br => br.id === rp.rulepackId)) {
                    blockedRulepacks.push({ id: rp.rulepackId, name: rpConfig?.name, pillarId: rp.pillarId });
                  }
                }
              }
            }

            const briefVocab = getUpgradeTypeVocabulary(parsed.type);
            return {
              recommendationKey,
              type: parsed.type,
              typeLabel: briefVocab.label,
              typeDescription: briefVocab.description,
              title: rulepackConfig?.name ?? pack.rulepackId,
              whyItMatters: check.missingSignalText ?? `Missing telemetry blocks evaluation`,
              nextStep: check.remediation ?? `Resolve missing context: ${parsed.missingContextKey}`,
              impact: RECOMMENDATION_TYPE_DEFAULTS.UNBLOCK_TELEMETRY.impact,
              effort: RECOMMENDATION_TYPE_DEFAULTS.UNBLOCK_TELEMETRY.effort,
              scope: { servicesCount: 1, teamsCount: 1 },
              coverage: { evaluatedPct: 100, lastEvalTs: new Date().toISOString() },
              statusSummary: { blocked: 1, failing: 0, oneStepAway: 0 },
              topTeams: [{
                teamId: service.ownerTeamId,
                teamName: service.ownerTeamDisplayName ?? service.ownerTeamId,
                servicesCount: 1,
              }],
            };
          }
        }
      }
      return null;
    }

    // For REACH_BASELINE, PROTECT_VITALITY, REDUCE_FRICTION, OPTIMIZE
    const pack = rulepackResults.find(p => p.rulepackId === parsed.rulepackId);
    if (!pack) return null;

    const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);

    if (parsed.type === 'REACH_BASELINE' || parsed.type === 'PROTECT_VITALITY') {
      // Check that this service actually has a failing check in the rulepack
      const isFailing = parsed.type === 'PROTECT_VITALITY'
        ? (pack.badge?.achievementType === 'CIRCUIT' && !pack.badge.baselineMet)
        : (pack.badge?.baselineRequired !== undefined && !pack.badge.baselineMet);

      if (!isFailing) return null;

      const failingTruthCheck = pack.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
      const blockedTruthCheck = pack.checks?.find(c => c.blockingStatus === 'BLOCKED');
      const relevantTruthCheck = failingTruthCheck ?? blockedTruthCheck;
      const relevantCheck = relevantTruthCheck
        ? this.configResolver.hydrateCheck(relevantTruthCheck)
        : undefined;

      const briefVocab = getUpgradeTypeVocabulary(parsed.type);
      const ruleConfig = rulepackConfig?.rules?.find(r => r.ruleId === relevantCheck?.ruleId);
      return {
        recommendationKey,
        type: parsed.type,
        typeLabel: briefVocab.label,
        typeDescription: briefVocab.description,
        title: rulepackConfig?.name ?? pack.rulepackId,
        upgradeTitle: relevantCheck?.name,
        whyItMatters: relevantCheck?.implication ?? rulepackConfig?.rationale,
        nextStep: relevantCheck?.remediation ?? briefVocab.defaultAction,
        impact: relevantCheck?.impact as ImpactLevel | undefined,
        effort: relevantCheck?.effort as EffortLevel | undefined,
        scope: { servicesCount: 1, teamsCount: 1 },
        coverage: { evaluatedPct: 100, lastEvalTs: new Date().toISOString() },
        statusSummary: {
          blocked: blockedTruthCheck ? 1 : 0,
          failing: failingTruthCheck ? 1 : 0,
          oneStepAway: 0,
        },
        topTeams: [{
          teamId: service.ownerTeamId,
          teamName: service.ownerTeamDisplayName ?? service.ownerTeamId,
          servicesCount: 1,
        }],
        links: mergeLinks(ruleConfig?.links, rulepackConfig?.links),
      };
    }

    if (parsed.type === 'REDUCE_FRICTION' || parsed.type === 'OPTIMIZE') {
      const truthCheck = pack.checks?.find(c => c.ruleId === parsed.ruleId);
      if (!truthCheck || (truthCheck.status !== CHECK_STATUS.NOT_MET && truthCheck.status !== 'WARN')) {
        return null;
      }

      const check = this.configResolver.hydrateCheck(truthCheck);
      const briefVocab = getUpgradeTypeVocabulary(parsed.type);
      const ruleConfig = rulepackConfig?.rules?.find(r => r.ruleId === parsed.ruleId);
      return {
        recommendationKey,
        type: parsed.type,
        typeLabel: briefVocab.label,
        typeDescription: briefVocab.description,
        title: rulepackConfig?.name ?? pack.rulepackId,
        upgradeTitle: check.name,
        whyItMatters: check.implication ?? rulepackConfig?.rationale,
        nextStep: check.remediation ?? briefVocab.defaultAction,
        impact: check.impact as ImpactLevel | undefined,
        effort: check.effort as EffortLevel | undefined,
        scope: { servicesCount: 1, teamsCount: 1 },
        coverage: { evaluatedPct: 100, lastEvalTs: new Date().toISOString() },
        statusSummary: { blocked: 0, failing: 1, oneStepAway: 0 },
        topTeams: [{
          teamId: service.ownerTeamId,
          teamName: service.ownerTeamDisplayName ?? service.ownerTeamId,
          servicesCount: 1,
        }],
        links: mergeLinks(ruleConfig?.links, rulepackConfig?.links),
      };
    }

    return null;
  }

  /**
   * Parse recommendation key for service-scoped brief
   * Same logic as ReadinessAggregator but scoped to FlightDeckAggregator
   */
  private parseServiceRecommendationKey(
    key: string,
    type?: UpgradeType,
  ): ParsedServiceRecommendationKey | null {
    const parts = key.split(':');

    if (parts[0] === 'telemetry' && parts.length >= 2) {
      return { type: 'UNBLOCK_TELEMETRY', missingContextKey: parts.slice(1).join(':') };
    }
    if (parts[0] === 'reach_baseline' && parts.length >= 2) {
      return { type: 'REACH_BASELINE', rulepackId: parts[1] };
    }
    if (parts[0] === 'protect_vitality' && parts.length >= 2) {
      return { type: 'PROTECT_VITALITY', rulepackId: parts[1] };
    }
    if (parts[0] === 'reduce_friction' && parts.length >= 3) {
      return { type: 'REDUCE_FRICTION', rulepackId: parts[1], ruleId: parts[2] };
    }
    if (parts[0] === 'optimize' && parts.length >= 3) {
      return { type: 'OPTIMIZE', rulepackId: parts[1], ruleId: parts[2] };
    }
    // New format: pillarId:rulepackId:ruleId (type required)
    if (parts.length === 3 && type) {
      const [_pillarId, rulepackId, ruleId] = parts;
      return { type, rulepackId, ruleId: ruleId === '_none' ? undefined : ruleId };
    }
    return null;
  }

  // ─────────────────────────────────────────────────────────────────
  // Private: URL Construction
  // ─────────────────────────────────────────────────────────────────

  /**
   * Construct GitLab repository URL from serviceMetadata.projectPath
   */
  private constructRepoUrl(service: ServiceInfo): string | undefined {
    const projectPath = service.serviceMetadata?.projectPath;
    if (!projectPath) return undefined;

    const gitlabUrl = process.env.GITLAB_URL?.replace(/\/$/, '');
    if (!gitlabUrl) return undefined;

    return `${gitlabUrl}/${projectPath}`;
  }

  /**
   * Construct Backstage catalog URL from service ID
   * Format: https://platform.appsflyer.engineering/catalog/default/component/{service-id}/
   */
  private constructBackstageUrl(service: ServiceInfo): string | undefined {
    const backstageUrl = process.env.BACKSTAGE_URL?.replace(/\/$/, '');
    if (!backstageUrl) return undefined;

    return `${backstageUrl}/catalog/default/component/${service.id}/`;
  }
}
