// apps/api/src/view-layer/readiness-aggregator.ts
// Produces organization-level views: team readiness, summaries, recommendations

import type { PrismaClient } from '../db/prisma.js';
import type { ScanQueryService } from '../db/queries/scan-query-service.js';
import type { MomentumQueryService } from '../db/queries/momentum-query-service.js';
import type { LatestScanRow, LatestScanWithData, LatestScanForClosestWin } from '../db/queries/types.js';
import type { ReadinessStatus, TruthCheckResult } from '../domain/interfaces/snapshot.js';
import type { RiskLevel, RulepackConfig, ImpactLevel, EffortLevel } from '../domain/interfaces/rulepack.js';
import type { PillarConfig } from '../domain/interfaces/pillar.js';
import type { SpotlightConfig } from '../config/spotlight-schemas.js';
import type { ConfigResolver } from '../config/config-resolver.js';
import type { RuleLink } from '../config/schemas.js';
import { decorateListWithSpotlight } from './spotlight-decorator.js';
import { buildRecommendationKey, buildTelemetryTitle } from './recommendation-dedup.js';
import { RECOMMENDATION_TYPE_DEFAULTS } from './recommendation-constants.js';
import { CANONICAL_PRIORITY, classifyRulepack, isHighImpactLowEffort, applyFocusModeBoost, applyTypeDiversityCap } from './recommendation-kernel.js';
import { createLogger } from '../lib/logger.js';
import { deriveCircuitState, type CircuitState } from '../enrichment/vitality-evaluator.js';
import { getVitalityThresholdsForRulepack } from '../config/loader.js';
import { getUpgradeTypeVocabulary, getOrgCoachingLabels, buildClosestWinsCoaching } from './vocabulary-provider.js';
import { CHECK_STATUS } from '../domain/schemas/enums.js';
import { resolveCelebrationTier } from '../domain/celebration.js';
import { computeFleetCoveragePct } from '../domain/readiness.js';
import { buildCelebrationText } from './celebration-vocabulary.js';
import type {
  MomentumData,
  MomentumTimeframe,
  Celebration,
  UpgradeRecommendation,
  UpgradeType,
  ClosestWinsResponse,
  ClosestWinService,
  ClosestWinBlockingItem,
  ClosestWinsCommonBlocker,
  ClosestWinsReadinessImpact,
} from '@ground-control/shared';
import { 
  buildTeamMomentumData,
  buildOrgMomentumData,
  generateEmptyMomentumData,
} from '../domain/momentum/index.js';

const logger = createLogger('readiness-aggregator');

/**
 * Volume threshold for UNBLOCK_TELEMETRY recommendations at org/team level.
 * A telemetry recommendation is only surfaced when ≥ this fraction of the
 * evaluated fleet is affected. Prevents cluttering views with isolated noise.
 *
 * NBU (per-service Flight Deck) is exempt — it always shows the honest truth.
 */
const TELEMETRY_VOLUME_THRESHOLD = 0.30;

/**
 * Merge links from rule and rulepack levels
 * Rule-level links come first (more specific), then rulepack-level
 * Deduplicates by URL (keeps first occurrence)
 * 
 * @returns Merged array, or undefined if no links
 */
function mergeLinks(
  ruleLinks?: RuleLink[],
  rulepackLinks?: RuleLink[],
): RuleLink[] | undefined {
  const merged = [...(ruleLinks ?? []), ...(rulepackLinks ?? [])];
  if (merged.length === 0) return undefined;

  // Dedupe by URL (keep first occurrence)
  const seen = new Set<string>();
  return merged.filter(link => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  });
}

/**
 * V2: Risk level distribution for a team
 */
export interface RiskDistribution {
  nominal: number;
  watchlist: number;
  hold: number;
}

/**
 * V2: Readiness distribution across services
 */
export interface ReadinessDistribution {
  flightReady: number;
  preFlight: number;
  telemetryMissing: number;
}

/**
 * V3: Organization vitality metrics with time-based state derivation
 * 
 * Vitality represents current operational health (NOW), not trajectory.
 * For trajectory over time, see Momentum.
 */
export interface OrgVitality {
  /** Total circuits in NOMINAL state across org */
  nominalCircuitsCount: number;
  /** Total circuits in DEGRADING state across org */
  degradingCircuitsCount: number;
  /** Total circuits in DOWN state across org */
  downCircuitsCount: number;
  /** Total circuit count across org */
  totalCircuitsCount: number;
  /** Percentage of services with all circuits NOMINAL (0-100) */
  nominalPct: number;
  /** True when 100% services have all circuits nominal */
  allNominal: boolean;
  /** Celebration data — tier-aware (crew_encouragement or earned_celebration) */
  celebration?: Celebration;
}

/**
 * Team readiness entry
 * Ground Control does not support ranking; teams are sorted alphabetically by default.
 */
export interface TeamReadinessEntry {
  teamId: string;
  teamName: string;
  pillarScores: Record<string, number>;
  pillarReadiness: Record<string, ReadinessStatus>;
  serviceCount: number;
  masteryCount: number;
  
  /** Total nominal Circuits for team */
  circuitCount: number;
  
  // V11: Curated coaching action per team (cross-service rulepack aggregation)
  /** Top upgrade recommendation for this team, or null if all passing */
  topUpgrade: import('@ground-control/shared').UpgradeRecommendation | null;
  
  // V2: Risk distribution
  riskDistribution: RiskDistribution;
  
  // V2: Per-team readiness distribution (real counts)
  readinessDistribution: ReadinessDistribution;
  
  // V2: Coaching metrics per team
  closestWinsCount: number;
  coveragePct: number;
  
  // V3: Vitality detail (time-based state derivation)
  circuitsDegradingCount: number;
  circuitsDownCount: number;
  
  // V2: Momentum trajectory data
  momentum: MomentumData;
}

/**
 * Mission Map summary (org-wide aggregation)
 */
export interface MissionMapSummary {
  masteryPct: number;
  totalServices: number;
  /** Number of services evaluated within the freshness window */
  totalEvaluated: number;
  totalTeams: number;
  
  // V2: Organization-wide achievement metrics
  totalCores: number;
  totalCircuits: number;
  
  // V2: Organization-wide risk distribution
  riskDistribution: RiskDistribution;
  
  // V2: Real readiness distribution
  readinessDistribution: ReadinessDistribution;
  
  // V2: Coaching metrics
  closestWinsCount: number;
  coveragePct: number;
  lastEvalTs: string;
  
  // V2: Momentum trajectory data
  momentum: MomentumData;
  
  // V2: Vitality aggregation
  vitality: OrgVitality;
  
  // V10: Backend-owned coaching topic labels for stat cards
  coachingLabels: import('./vocabulary-provider.js').OrgCoachingLabels;
}

/**
 * Options for team readiness query
 */
export interface TeamReadinessOptions {
  sortBy: 'name' | 'closestWins';
  timeWindow: '7d' | '30d' | '90d';
  limit: number;
  pillar?: string;
  /** Honest per-team service counts from service directory (not scan-based) */
  serviceCountByTeam: Map<string, number>;
  /** Active service IDs from ServiceDirectory — scans for inactive services are excluded */
  activeServiceIds: ReadonlySet<string>;
}

/**
 * Options for org-level upgrade recommendations
 */
export interface OrgUpgradesOptions {
  max?: number;
  pillar?: string;
  focusMode?: 'BASELINE_READY' | 'BREAK_LESS' | 'SHIP_FASTER' | 'REDUCE_FRICTION';
  /** Active service IDs from ServiceDirectory — scans for inactive services are excluded */
  activeServiceIds?: ReadonlySet<string>;
}

/**
 * ReadinessAggregator - Produces organization-level views
 *
 * Responsibilities:
 * - Aggregate snapshots by team/group
 * - Compute real readiness distributions
 * - Provide coaching metrics (closestWins, coverage)
 * - Generate sparkline data
 * - Ensure fairness: reflect telemetry coverage
 * - V3: Org-level upgrade recommendations
 */
export class ReadinessAggregator {
  constructor(
    private readonly db: PrismaClient,
    private readonly pillars: PillarConfig[],
    private readonly rulepacks: RulepackConfig[] = [],
    private readonly configResolver: ConfigResolver,
    private readonly activeSpotlight: SpotlightConfig | null = null,
    private readonly scanQueryService: ScanQueryService,
    private readonly momentumQueryService?: MomentumQueryService,
  ) {}


  /**
   * Get team readiness entries
   * Default sort: name A-Z
   */
  async getTeamReadiness(options: TeamReadinessOptions): Promise<TeamReadinessEntry[]> {
    const { sortBy, timeWindow, limit, pillar: pillarFilter, serviceCountByTeam, activeServiceIds } = options;

    // Get latest scans per service, filtered to active services only
    const allScans = await this.getLatestScansPerService();
    const latestScans = allScans.filter(s => activeServiceIds.has(s.serviceId));

    if (latestScans.length === 0) {
      return [];
    }

    // Aggregate by team
    const teamAggregates = this.aggregateByTeam(latestScans);

    // Get team names
    const teamIds = Object.keys(teamAggregates);
    const teams = await this.db.group.findMany({
      where: { id: { in: teamIds }, kindType: 'TEAM', isActive: true },
      select: { id: true, displayName: true },
    });
    const teamMap = new Map(teams.map(t => [t.id, t]));

    // Get sparkline data for all teams using the specified trajectory window
    // Fleet scope: momentum history scoped to active services only
    const momentumHistoryByTeam = await this.getMomentumHistoryByTeam(teamIds, timeWindow, activeServiceIds);
    
    // V3: Get full scan data for vitality calculation per team (active services only)
    const allScansWithData = await this.getLatestScansWithData();
    const scansWithData = allScansWithData.filter(s => activeServiceIds.has(s.serviceId));
    const vitalityByTeam = this.aggregateVitalityByTeam(scansWithData);
    
    // V11: Compute top upgrade per team (cross-service rulepack aggregation)
    const topUpgradeByTeam = this.computeTopUpgradesByTeam(scansWithData);

    // Build entries
    const entries: TeamReadinessEntry[] = [];
    for (const [teamId, agg] of Object.entries(teamAggregates)) {
      const team = teamMap.get(teamId);
      if (!team) continue; // Skip if team not found or inactive

      // Compute average pillar scores
      const pillarScores: Record<string, number> = {};
      const pillarReadiness: Record<string, ReadinessStatus> = {};

      // Filter pillars when pillarFilter is specified
      const pillarsToProcess = pillarFilter
        ? this.pillars.filter(p => p.id === pillarFilter)
        : this.pillars;

      for (const pillar of pillarsToProcess) {
        const scores = agg.pillarScoresByPillar[pillar.id] || [];
        pillarScores[pillar.id] = scores.length > 0
          ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
          : 0;

        // Get per-pillar mastery states for THIS pillar
        const pillarStates = agg.pillarReadinessByPillar[pillar.id] || [];

        // Determine mastery state for this pillar based on pillar-specific data
        // Telemetry Gap Neutrality: TELEMETRY_MISSING services are excluded (neutral)
        const evaluableStates = pillarStates.filter(s => s !== 'TELEMETRY_MISSING');
        
        if (scores.length === 0 || evaluableStates.length === 0) {
          pillarReadiness[pillar.id] = 'TELEMETRY_MISSING';
        } else if (evaluableStates.every(s => s === 'FLIGHT_READY')) {
          pillarReadiness[pillar.id] = 'FLIGHT_READY';
        } else {
          pillarReadiness[pillar.id] = 'PRE_FLIGHT';
        }
      }

      // Coverage via domain function (single source of truth)
      const totalTeamServices = serviceCountByTeam.get(teamId) ?? agg.serviceCount;
      const withTelemetry = agg.readinessDistribution.flightReady + agg.readinessDistribution.preFlight;
      const coveragePct = computeFleetCoveragePct(withTelemetry, totalTeamServices);

      const teamMomentumSeries = momentumHistoryByTeam[teamId] || [];
      const teamVitality = vitalityByTeam.get(teamId) ?? { degradingCount: 0, downCount: 0 };

      entries.push({
        teamId,
        teamName: team.displayName,
        pillarScores,
        pillarReadiness,
        serviceCount: totalTeamServices,
        masteryCount: agg.masteryCount,
        // Achievement metrics
        circuitCount: agg.circuitCount,
        // V11: Curated coaching action
        topUpgrade: topUpgradeByTeam.get(teamId) ?? null,
        riskDistribution: agg.riskDistribution,
        // Real readiness distribution
        readinessDistribution: agg.readinessDistribution,
        // Coaching metrics
        closestWinsCount: agg.closestWinsCount,
        coveragePct,
        // V3: Vitality (time-based state derivation)
        circuitsDegradingCount: teamVitality.degradingCount,
        circuitsDownCount: teamVitality.downCount,
        // Momentum trajectory data (team altitude — honest service count)
        momentum: teamMomentumSeries.length > 0 
          ? buildTeamMomentumData(teamMomentumSeries, totalTeamServices, timeWindow)
          : generateEmptyMomentumData(timeWindow),
      });
    }

    // Sort based on option (default: name A-Z, NOT score)
    if (sortBy === 'closestWins') {
      entries.sort((a, b) => b.closestWinsCount - a.closestWinsCount);
    } else {
      // sortBy === 'name' (default)
      entries.sort((a, b) => a.teamName.localeCompare(b.teamName));
    }

    // Limit results (no ranking - see Product Definition v2)
    const limited = entries.slice(0, limit);

    logger.debug({ teamCount: limited.length }, 'Team readiness computed');
    return limited;
  }

  /**
   * V2: Get Mission Map summary (organization-wide stats)
   */
  async getSummary(
    totalServices: number,
    totalTeams: number,
    timeframe: MomentumTimeframe = '7d',
    pillar?: string,
    activeServiceIds: ReadonlySet<string> = new Set(),
  ): Promise<MissionMapSummary> {
    const allScans = await this.getLatestScansPerService();
    const latestScans = allScans.filter(s => activeServiceIds.has(s.serviceId));
    const now = new Date();
    const totalEvaluated = latestScans.length;

    if (latestScans.length === 0) {
      return {
        masteryPct: 0,
        totalServices,
        totalEvaluated: 0,
        totalTeams,
        totalCores: 0,
        totalCircuits: 0,
        riskDistribution: { nominal: 0, watchlist: 0, hold: 0 },
        readinessDistribution: { flightReady: 0, preFlight: 0, telemetryMissing: 0 },
        closestWinsCount: 0,
        coveragePct: 0,
        lastEvalTs: now.toISOString(),
        momentum: generateEmptyMomentumData(timeframe),
        vitality: {
          nominalCircuitsCount: 0,
          degradingCircuitsCount: 0,
          downCircuitsCount: 0,
          totalCircuitsCount: 0,
          nominalPct: 100,
          allNominal: true,
        },
        coachingLabels: getOrgCoachingLabels(),
      };
    }

    // V2: Compute real readiness distribution
    const readinessDistribution: ReadinessDistribution = {
      flightReady: latestScans.filter(s => s.readinessStatus === 'FLIGHT_READY').length,
      preFlight: latestScans.filter(s => s.readinessStatus === 'PRE_FLIGHT').length,
      telemetryMissing: latestScans.filter(s => s.readinessStatus === 'TELEMETRY_MISSING').length,
    };

    // Compute mastery percentage
    const masteryPct = Math.round((readinessDistribution.flightReady / latestScans.length) * 100);

    // Coverage via domain function (single source of truth)
    const withTelemetry = readinessDistribution.flightReady + readinessDistribution.preFlight;
    const coveragePct = computeFleetCoveragePct(withTelemetry, totalServices);

    // V2: Aggregate achievement metrics across all services
    let totalCores = 0;
    let totalCircuits = 0;
    const riskDistribution: RiskDistribution = { nominal: 0, watchlist: 0, hold: 0 };
    let closestWinsCount = 0;
    let lastEvalTs = new Date(0);

    for (const scan of latestScans) {
      totalCores += scan.coreCount ?? 0;
      totalCircuits += scan.circuitCount ?? 0;

      // Track latest evaluation timestamp
      if (scan.createdAt > lastEvalTs) {
        lastEvalTs = scan.createdAt;
      }

      const riskLevel = (scan.riskLevel ?? 'NOMINAL') as RiskLevel;
      if (riskLevel === 'NOMINAL') {
        riskDistribution.nominal += 1;
      } else if (riskLevel === 'WATCHLIST') {
        riskDistribution.watchlist += 1;
      } else if (riskLevel === 'HOLD') {
        riskDistribution.hold += 1;
      }

      // V2: Count closest wins (pre-computed in ScoringPolicyV1)
      if (scan.isClosestWin) {
        closestWinsCount += 1;
      }
    }

    // V2: Get sparkline data (raw values, based on timeframe) and per-service deltas for active fleet %
    // Fleet scope: all momentum queries receive activeServiceIds — ServiceDirectory is sole fleet authority
    const momentumSeries = await this.getOrgMomentumHistory(timeframe, activeServiceIds);
    const serviceDeltas = await this.getServiceDeltas(timeframe, activeServiceIds);
    
    // V3: Aggregate vitality using time-based state derivation (current state, not trajectory)
    const allScansWithData = await this.getLatestScansWithData();
    const scansWithData = allScansWithData.filter(s => activeServiceIds.has(s.serviceId));
    const vitality = this.aggregateOrgVitality(scansWithData, readinessDistribution);

    return {
      masteryPct,
      totalServices,
      totalEvaluated,
      totalTeams,
      totalCores,
      totalCircuits,
      riskDistribution,
      readinessDistribution,
      closestWinsCount,
      coveragePct,
      lastEvalTs: lastEvalTs.toISOString(),
      momentum: buildOrgMomentumData(momentumSeries, { deltas: serviceDeltas, fleetSize: totalServices }, timeframe),
      vitality,
      coachingLabels: getOrgCoachingLabels(),
    };
  }

  /**
   * V3: Aggregate organization-wide vitality using time-based state derivation
   * 
   * For each CIRCUIT rulepack in each service, derives CircuitState using
   * deriveCircuitState(lastPassedAt, thresholds) at view-time.
   * 
   * Vitality is current operational health (NOW), not trajectory over time.
   * For trajectory, see Momentum.
   * 
   * @param scans - Latest scans with full data
   * @returns OrgVitality with current state counts
   */
  private aggregateOrgVitality(scans: LatestScanWithData[], readinessDistribution: ReadinessDistribution): OrgVitality {
    let nominalCircuitsCount = 0;
    let degradingCircuitsCount = 0;
    let downCircuitsCount = 0;
    let totalCircuitsCount = 0;
    
    // Track services with all circuits nominal for nominalPct calculation
    let servicesFullyNominal = 0;
    let servicesWithCircuits = 0;
    
    for (const scan of scans) {
      const rulepackResults = scan.data?.rulepackResults ?? [];
      let serviceHasCircuits = false;
      let serviceAllNominal = true;
      
      for (const pack of rulepackResults) {
        if (pack.badge?.achievementType === 'CIRCUIT') {
          serviceHasCircuits = true;
          totalCircuitsCount += 1;
          
          const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
          const thresholds = getVitalityThresholdsForRulepack(rulepackConfig);
          
          // V3: Time-based state derivation with baselineMet parameter
          // deriveCircuitState handles all cases: currently passing, never passed, and time-based degradation
          const circuitState = deriveCircuitState(pack.badge.lastPassedAt, thresholds, new Date(), pack.badge.baselineMet);
          
          if (circuitState === 'NOMINAL') {
            nominalCircuitsCount += 1;
          } else if (circuitState === 'DEGRADING') {
            degradingCircuitsCount += 1;
            serviceAllNominal = false;
          } else {
            downCircuitsCount += 1;
            serviceAllNominal = false;
          }
        }
      }
      
      if (serviceHasCircuits) {
        servicesWithCircuits += 1;
        if (serviceAllNominal) {
          servicesFullyNominal += 1;
        }
      }
    }
    
    // Calculate nominalPct as percentage of services with all circuits nominal
    const nominalPct = servicesWithCircuits > 0
      ? Math.round((servicesFullyNominal / servicesWithCircuits) * 100)
      : 100;
    
    // allNominal is true when 100% services have all circuits nominal
    const allNominal = nominalPct === 100 && servicesWithCircuits > 0;

    // Org-level all cores earned: every service has all evaluable cores earned
    const allCoresEarned = scans.length > 0 && scans.every(scan => {
      const results = scan.data?.rulepackResults ?? [];
      const coreResults = results.filter(
        r => r.badge?.achievementType === 'CORE' && r.badge?.badgeLevel !== 'NOT_EVALUATED',
      );
      return coreResults.length > 0 && coreResults.every(r => r.badge?.baselineMet);
    });

    // Four-state celebration model
    const totalServices = readinessDistribution.flightReady + readinessDistribution.preFlight + readinessDistribution.telemetryMissing;
    const isFlightReady = allNominal && totalServices > 0 && readinessDistribution.flightReady === totalServices;
    const tier = resolveCelebrationTier({ allCircuitsNominal: allNominal, isFlightReady, allCoresEarned });
    const flightReadyPct = totalServices > 0
      ? Math.round((readinessDistribution.flightReady / totalServices) * 100)
      : 0;
    const celebration = tier
      ? { tier, ...buildCelebrationText({ altitude: 'org', tier, servicesCount: servicesWithCircuits, flightReadyPct }) }
      : undefined;
    
    return {
      nominalCircuitsCount,
      degradingCircuitsCount,
      downCircuitsCount,
      totalCircuitsCount,
      nominalPct,
      allNominal,
      celebration,
    };
  }

  /**
   * V3: Aggregate vitality counts by team using time-based state derivation
   * 
   * @param scans - Latest scans with full data
   * @returns Map of teamId -> { degradingCount, downCount }
   */
  private aggregateVitalityByTeam(
    scans: LatestScanWithData[],
  ): Map<string, { degradingCount: number; downCount: number }> {
    const vitalityByTeam = new Map<string, { degradingCount: number; downCount: number }>();
    
    for (const scan of scans) {
      const teamId = scan.teamIdAtScan ?? 'unknown';
      
      if (!vitalityByTeam.has(teamId)) {
        vitalityByTeam.set(teamId, { degradingCount: 0, downCount: 0 });
      }
      
      const teamVitality = vitalityByTeam.get(teamId)!;
      const rulepackResults = scan.data?.rulepackResults ?? [];
      
      for (const pack of rulepackResults) {
        if (pack.badge?.achievementType === 'CIRCUIT') {
          const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
          const thresholds = getVitalityThresholdsForRulepack(rulepackConfig);
          
          // V3: Time-based state derivation with baselineMet parameter
          // deriveCircuitState handles all cases: currently passing, never passed, and time-based degradation
          const circuitState = deriveCircuitState(pack.badge.lastPassedAt, thresholds, new Date(), pack.badge.baselineMet);
          
          if (circuitState === 'DEGRADING') {
            teamVitality.degradingCount += 1;
          } else if (circuitState === 'DOWN') {
            teamVitality.downCount += 1;
          }
        }
      }
    }
    
    return vitalityByTeam;
  }

  /**
   * V11: Compute top upgrade for each team by cross-service rulepack aggregation.
   * 
   * For each team, counts how many services fail each rulepack check,
   * picks the highest-leverage one (impactWeight * affectedServicesCount),
   * and hydrates via configResolver (View-Layer Hydration Contract).
   * 
   * Follows the same priority calculation as team-console-aggregator's getTopUpgradeForService().
   */
  private computeTopUpgradesByTeam(
    scans: LatestScanWithData[],
  ): Map<string, UpgradeRecommendation> {
    // Group scans by team
    const scansByTeam = new Map<string, LatestScanWithData[]>();
    for (const scan of scans) {
      const teamId = scan.teamIdAtScan ?? 'unknown';
      if (!scansByTeam.has(teamId)) {
        scansByTeam.set(teamId, []);
      }
      scansByTeam.get(teamId)!.push(scan);
    }

    const result = new Map<string, UpgradeRecommendation>();

    for (const [teamId, teamScans] of scansByTeam) {
      const upgrade = this.computeTeamTopUpgrade(teamScans);
      if (upgrade) {
        result.set(teamId, upgrade);
      }
    }

    return result;
  }

  /**
   * Compute top upgrade for a single team by aggregating failing checks across all services.
   * Counts services failing each check (rulepackId:ruleId), picks the highest leverage.
   */
  private computeTeamTopUpgrade(
    teamScans: LatestScanWithData[],
  ): UpgradeRecommendation | null {
    // Track failing checks across services: key = rulepackId:ruleId -> count + metadata
    const failingChecks = new Map<string, {
      count: number;
      rulepackId: string;
      pillarId: string;
      ruleId: string;
      blockingStatus?: string;
      missingContextKey?: string;
    }>();

    for (const scan of teamScans) {
      const rulepackResults = scan.data?.rulepackResults ?? [];
      for (const pack of rulepackResults) {
        for (const check of pack.checks ?? []) {
          if (check.status === CHECK_STATUS.NOT_MET || check.status === 'WARN') {
            const key = `${pack.rulepackId}:${check.ruleId}`;
            const existing = failingChecks.get(key);
            if (existing) {
              existing.count += 1;
            } else {
              failingChecks.set(key, {
                count: 1,
                rulepackId: pack.rulepackId,
                pillarId: pack.pillarId,
                ruleId: check.ruleId,
                blockingStatus: check.blockingStatus,
                missingContextKey: check.missingContextKey,
              });
            }
          }
        }
      }
    }

    if (failingChecks.size === 0) return null;

    // Pick highest leverage: priority * affected services count
    let topUpgrade: UpgradeRecommendation | null = null;
    let topScore = -1;

    for (const [, entry] of failingChecks) {
      // Hydrate to get config fields (View-Layer Hydration Contract)
      const hydrated = this.configResolver.hydrateCheck({
        rulepackId: entry.rulepackId,
        ruleId: entry.ruleId,
        status: CHECK_STATUS.NOT_MET,
        blockingStatus: entry.blockingStatus,
        missingContextKey: entry.missingContextKey,
      } as TruthCheckResult);

      const impactScore = { HIGH: 30, MEDIUM: 20, LOW: 10 }[hydrated.impact ?? 'MEDIUM'];
      const effortPenalty = { SIGNIFICANT: 15, MODERATE: 10, SMALL: 5 }[hydrated.effort ?? 'MODERATE'];
      const priority = impactScore - effortPenalty;
      // Leverage = priority * scope (how many services affected)
      const score = priority * entry.count;

      if (score > topScore) {
        topScore = score;

        const type: UpgradeType = entry.blockingStatus === 'BLOCKED'
          ? 'UNBLOCK_TELEMETRY'
          : 'REACH_BASELINE';

        const rulepackConfig = this.rulepacks.find(r => r.id === entry.rulepackId);
        const title = type === 'UNBLOCK_TELEMETRY'
          ? buildTelemetryTitle(entry.missingContextKey)
          : (rulepackConfig?.name ?? entry.rulepackId);

        const vocab = getUpgradeTypeVocabulary(type);
        topUpgrade = {
          type,
          typeLabel: vocab.label,
          typeDescription: vocab.description,
          recommendationKey: buildRecommendationKey(type, {
            rulepackId: entry.rulepackId,
            ruleId: entry.ruleId,
            missingContextKey: entry.missingContextKey,
          }),
          title,
          upgradeTitle: hydrated.name,
          impact: hydrated.impact,
          effort: hydrated.effort,
          pillarId: entry.pillarId,
          rulepackId: entry.rulepackId,
          ruleId: entry.ruleId,
          implication: hydrated.implication,
          remediation: hydrated.remediation,
          affectedServicesCount: entry.count,
        };
      }
    }

    return topUpgrade;
  }

  // ─────────────────────────────────────────────────────────────────
  // Closest Wins Brief (org altitude)
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get org-scoped closest wins brief.
   * Returns enriched services with progress context, coaching text, readiness impact, and common blockers.
   * 
   * @param options - Pagination and search options
   * @param context - Active service IDs and team name lookup (from controller, not ServiceDirectory — clean boundary)
   */
  async getClosestWinsBrief(
    options: { limit: number; offset: number; q?: string },
    context: {
      activeServiceIds: ReadonlySet<string>;
      teamLookup: ReadonlyMap<string, string>;
      totalOrgServices: number;
      currentFlightReadyCount: number;
    },
  ): Promise<ClosestWinsResponse> {
    const { limit, offset, q } = options;
    const { activeServiceIds, teamLookup, totalOrgServices, currentFlightReadyCount } = context;

    const allClosestWinScans = await this.scanQueryService.getLatestScansForClosestWins();
    const closestWinScans = allClosestWinScans.filter(s => activeServiceIds.has(s.serviceId));

    // Apply search filter if provided
    let filteredScans = closestWinScans;
    if (q) {
      const query = q.toLowerCase();
      filteredScans = closestWinScans.filter(s =>
        s.serviceName.toLowerCase().includes(query) ||
        (teamLookup.get(s.teamIdAtScan ?? '') ?? '').toLowerCase().includes(query)
      );
    }

    const total = filteredScans.length;
    const paginatedScans = filteredScans.slice(offset, offset + limit);

    // Build enriched service items
    const services: ClosestWinService[] = [];
    for (const scan of paginatedScans) {
      const teamId = scan.teamIdAtScan ?? 'unknown';
      const teamName = teamLookup.get(teamId) ?? teamId;
      const enriched = this.buildClosestWinServiceFromScan(scan, teamId, teamName);
      if (enriched) {
        services.push(enriched);
      }
    }

    // Readiness impact uses controller-provided counts (no re-fetching org scans)
    const closestWinsCount = closestWinScans.length;
    const projectedFlightReadyCount = currentFlightReadyCount + closestWinsCount;
    const readinessImpact: ClosestWinsReadinessImpact = {
      currentFlightReadyCount,
      currentFlightReadyPct: totalOrgServices > 0 ? Math.round((currentFlightReadyCount / totalOrgServices) * 100) : 0,
      projectedFlightReadyCount,
      projectedFlightReadyPct: totalOrgServices > 0 ? Math.round((projectedFlightReadyCount / totalOrgServices) * 100) : 0,
      totalServices: totalOrgServices,
    };

    // Common blockers across ALL closest-win scans (pre-filter, pre-pagination)
    const commonBlockers = this.computeOrgCommonBlockers(closestWinScans);

    const coaching = buildClosestWinsCoaching({
      closestWinsCount,
      totalServices: totalOrgServices,
      currentFlightReadyPct: readinessImpact.currentFlightReadyPct,
      projectedFlightReadyPct: readinessImpact.projectedFlightReadyPct,
      scope: 'org',
    });

    // Freshness: most recent scan timestamp
    const lastEvaluatedAt = closestWinScans.length > 0
      ? closestWinScans.reduce((latest, s) => s.createdAt > latest ? s.createdAt : latest, closestWinScans[0].createdAt).toISOString()
      : new Date().toISOString();

    return {
      count: total,
      services,
      pagination: { total, offset, limit },
      coaching,
      readinessImpact,
      commonBlockers,
      lastEvaluatedAt,
    };
  }

  /**
   * Build an enriched ClosestWinService from an org-level closest-win scan
   */
  private buildClosestWinServiceFromScan(
    scan: LatestScanForClosestWin,
    teamId: string,
    teamName: string,
  ): ClosestWinService | null {
    const rulepackResults = (scan.data as ClosestWinScanData | null)?.rulepackResults ?? [];

    let baselinesMetCount = 0;
    let baselinesRequiredCount = 0;
    let blockingItem: ClosestWinBlockingItem | null = null;

    for (const pack of rulepackResults) {
      if (pack.badge?.baselineRequired === undefined) continue;
      if (pack.badge.badgeLevel === 'NOT_EVALUATED') continue;

      baselinesRequiredCount++;

      if (pack.badge.baselineMet) {
        baselinesMetCount++;
      } else if (!blockingItem) {
        blockingItem = this.extractClosestWinBlockingItem(pack);
      }
    }

    if (!blockingItem) return null;

    return {
      serviceId: scan.serviceId,
      serviceName: scan.serviceName,
      teamId,
      teamName,
      blockingItem,
      progress: {
        baselinesMetCount,
        baselinesRequiredCount,
      },
    };
  }

  /**
   * Extract and hydrate the blocking item from a failing rulepack
   */
  private extractClosestWinBlockingItem(pack: ClosestWinRulepackResult): ClosestWinBlockingItem {
    const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
    const pillarConfig = this.pillars.find(p => p.id === pack.pillarId);

    const failingCheck = pack.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
    const blockedCheck = pack.checks?.find(c => c.blockingStatus === 'BLOCKED');
    const relevantTruthCheck = failingCheck ?? blockedCheck;

    const hydratedCheck = relevantTruthCheck
      ? this.configResolver.hydrateCheck(relevantTruthCheck)
      : undefined;

    const ruleConfig = hydratedCheck?.ruleId
      ? rulepackConfig?.rules?.find(r => r.ruleId === hydratedCheck.ruleId)
      : undefined;

    return {
      rulepackId: pack.rulepackId,
      rulepackName: rulepackConfig?.name ?? pack.rulepackId,
      ruleId: hydratedCheck?.ruleId,
      ruleName: ruleConfig?.name,
      pillarId: pack.pillarId,
      pillarName: pillarConfig?.name ?? pack.pillarId,
      impact: hydratedCheck?.impact,
      effort: hydratedCheck?.effort,
      implication: hydratedCheck?.implication,
    };
  }

  /**
   * Detect common blocking patterns across org-level closest-win scans
   */
  private computeOrgCommonBlockers(closestWinScans: LatestScanForClosestWin[]): ClosestWinsCommonBlocker[] {
    const blockerCounts = new Map<string, { rulepackName: string; count: number }>();

    for (const scan of closestWinScans) {
      const rulepackResults = (scan.data as ClosestWinScanData | null)?.rulepackResults ?? [];

      for (const pack of rulepackResults) {
        if (pack.badge?.baselineRequired !== undefined && !pack.badge.baselineMet && pack.badge.badgeLevel !== 'NOT_EVALUATED') {
          const existing = blockerCounts.get(pack.rulepackId);
          if (existing) {
            existing.count++;
          } else {
            const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
            blockerCounts.set(pack.rulepackId, {
              rulepackName: rulepackConfig?.name ?? pack.rulepackId,
              count: 1,
            });
          }
          break; // Only count the first failing rulepack per service (closest win = exactly 1)
        }
      }
    }

    return [...blockerCounts.entries()]
      .map(([rulepackId, data]) => ({
        rulepackId,
        rulepackName: data.rulepackName,
        servicesCount: data.count,
      }))
      .sort((a, b) => b.servicesCount - a.servicesCount)
      .slice(0, 5);
  }

  // ─────────────────────────────────────────────────────────────────
  // Vitality Brief
  // ─────────────────────────────────────────────────────────────────

  /**
   * V3: Get vitality brief for a specific state (degrading or down)
   * Used by the VitalityBriefDrawer to show affected services
   * 
   * @param state - Circuit state to query ('degrading' | 'down')
   * @param options - Optional teamId filter
   * @returns VitalityBrief with affected services, or celebration for all-nominal
   */
  async getVitalityBrief(
    state: 'degrading' | 'down',
    options: { teamId?: string; activeServiceIds?: ReadonlySet<string> } = {},
  ): Promise<VitalityBrief> {
    const { teamId, activeServiceIds } = options;
    let scans = await this.getLatestScansWithData();
    
    // Filter to active services only
    if (activeServiceIds) {
      scans = scans.filter(s => activeServiceIds.has(s.serviceId));
    }

    // Filter by team if specified
    if (teamId) {
      scans = scans.filter(s => s.teamIdAtScan === teamId);
    }
    
    // Get team names for lookup
    const teamNames = await this.getTeamNamesLookup();
    
    // Collect services with circuits in the requested state
    const serviceResults: VitalityServiceItem[] = [];
    let totalCircuitsInState = 0;
    let allServicesNominal = true;
    
    for (const scan of scans) {
      const serviceId = scan.serviceId;
      const teamId = scan.teamIdAtScan ?? 'unknown';
      const teamName = teamNames.get(teamId) ?? teamId;
      const serviceName = serviceId.split('/').pop() ?? serviceId;
      
      const rulepackResults = scan.data?.rulepackResults ?? [];
      const matchingCircuits: VitalityCircuitInfo[] = [];
      
      for (const pack of rulepackResults) {
        if (pack.badge?.achievementType === 'CIRCUIT') {
          const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
          const thresholds = getVitalityThresholdsForRulepack(rulepackConfig);
          
          // V3: Time-based state derivation with baselineMet parameter
          // deriveCircuitState handles all cases: currently passing, never passed, and time-based degradation
          const circuitState = deriveCircuitState(pack.badge.lastPassedAt, thresholds, new Date(), pack.badge.baselineMet);
          
          // Calculate hours since nominal for display (only relevant when failing with history)
          let hoursSinceNominal: number | undefined;
          if (circuitState !== 'NOMINAL' && pack.badge.lastPassedAt) {
            hoursSinceNominal = (Date.now() - new Date(pack.badge.lastPassedAt).getTime()) / (1000 * 60 * 60);
          }
          
          // Track if any service has non-nominal circuits
          if (circuitState !== 'NOMINAL') {
            allServicesNominal = false;
          }
          
          // Collect if matches requested state
          const stateUpper = state.toUpperCase() as CircuitState;
          if (circuitState === stateUpper) {
            totalCircuitsInState += 1;
            matchingCircuits.push({
              rulepackId: pack.rulepackId,
              title: rulepackConfig?.name ?? pack.rulepackId,
              state: circuitState.toLowerCase() as 'nominal' | 'degrading' | 'down',
              hoursSinceNominal: hoursSinceNominal ? Math.round(hoursSinceNominal) : undefined,
            });
          }
        }
      }
      
      if (matchingCircuits.length > 0) {
        serviceResults.push({
          serviceId,
          serviceName,
          teamId,
          teamName,
          circuits: matchingCircuits,
        });
      }
    }
    
    // Sort by number of circuits (most affected first) and limit to top 10
    serviceResults.sort((a, b) => b.circuits.length - a.circuits.length);
    const topServices = serviceResults.slice(0, 10);
    
    // Org-level all cores earned: every service has all evaluable cores earned
    const allCoresEarnedBrief = scans.length > 0 && scans.every(scan => {
      const results = scan.data?.rulepackResults ?? [];
      const coreResults = results.filter(
        r => r.badge?.achievementType === 'CORE' && r.badge?.badgeLevel !== 'NOT_EVALUATED',
      );
      return coreResults.length > 0 && coreResults.every(r => r.badge?.baselineMet);
    });

    // Four-state celebration model
    const isFlightReady = allServicesNominal
      && scans.length > 0
      && scans.every(s => s.readinessStatus === 'FLIGHT_READY');
    const tier = resolveCelebrationTier({ allCircuitsNominal: allServicesNominal, isFlightReady, allCoresEarned: allCoresEarnedBrief });
    const flightReadyPct = scans.length > 0
      ? Math.round((scans.filter(s => s.readinessStatus === 'FLIGHT_READY').length / scans.length) * 100)
      : 0;
    const celebration = tier
      ? { tier, ...buildCelebrationText({ altitude: 'org', tier, servicesCount: scans.length, flightReadyPct }) }
      : undefined;
    
    return {
      state: allServicesNominal ? 'nominal' : state,
      circuitsCount: totalCircuitsInState,
      servicesAffectedCount: serviceResults.length,
      topServices,
      celebration,
    };
  }

  /**
   * V4: Get organization-wide upgrade recommendations
   * Aggregates failing checks across ALL services and returns top recommendations
   * Telemetry recommendations are now deduplicated by signal (not by rulepack)
   */
  async getOrgUpgrades(options?: OrgUpgradesOptions): Promise<OrgUpgradeRecommendation[]> {
    const { max = 3, pillar, focusMode, activeServiceIds } = options ?? {};
    const allScans = await this.getLatestScansWithData();
    const latestScans = activeServiceIds
      ? allScans.filter(s => activeServiceIds.has(s.serviceId))
      : allScans;

    if (latestScans.length === 0) {
      return [];
    }

    // Aggregate issues across all services
    const aggregatedIssues = this.aggregateOrgIssues(latestScans);

    // Generate recommendations
    const recommendations: OrgUpgradeRecommendation[] = [];

    // 1. Unblock Telemetry (highest priority)
    // V4: Build from TelemetryBucket - ONE recommendation per missing signal
    // Phase 5: Filter by volume threshold — only surface when ≥30% of evaluated fleet affected
    const totalEvaluatedForThreshold = latestScans.length;

    for (const bucket of aggregatedIssues.telemetryBuckets) {
      // Skip if below volume threshold (prevents noise at org level)
      if (totalEvaluatedForThreshold > 0 &&
          bucket.affectedServiceIds.size / totalEvaluatedForThreshold < TELEMETRY_VOLUME_THRESHOLD) {
        continue;
      }
      // Convert Maps to arrays for the unblocks field
      const rulepacksArray = [...bucket.unblocks.rulepacks.values()];
      const topRulesArray = [...bucket.unblocks.topRules.values()].slice(0, 5);

      // V5: Build implication text naming the protocols (not just counting them)
      const protocolNames = rulepacksArray
        .map(r => r.name ?? r.id)
        .slice(0, 3)
        .join(', ');
      const protocolSuffix = rulepacksArray.length > 3 ? ` +${rulepacksArray.length - 3} more` : '';
      const implicationText = `Missing telemetry blocks ${protocolNames}${protocolSuffix}`;

      const telemetryVocab = getUpgradeTypeVocabulary('UNBLOCK_TELEMETRY');
      recommendations.push({
        type: 'UNBLOCK_TELEMETRY',
        typeLabel: telemetryVocab.label,
        typeDescription: telemetryVocab.description,
        // V5: recommendationKey uses the telemetryKey (e.g., "telemetry:ci:gitlab")
        recommendationKey: bucket.telemetryKey,
        title: buildTelemetryTitle(bucket.missingContextKey),
        action: bucket.missingSignalText ?? telemetryVocab.defaultAction,
        implication: implicationText,
        priority: CANONICAL_PRIORITY.UNBLOCK_TELEMETRY,
        // Use first rulepack for backward compatibility (pillarId/rulepackId required fields)
        pillarId: rulepacksArray[0]?.pillarId ?? '',
        rulepackId: rulepacksArray[0]?.id ?? '',
        impact: RECOMMENDATION_TYPE_DEFAULTS.UNBLOCK_TELEMETRY.impact,
        effort: RECOMMENDATION_TYPE_DEFAULTS.UNBLOCK_TELEMETRY.effort,
        tags: [...bucket.tags],
        // V4: affectedServicesCount is now the union size across all rulepacks
        affectedServicesCount: bucket.affectedServiceIds.size,
        // V4: Include unblocks evidence for explainability
        unblocks: {
          rulepacks: rulepacksArray,
          topRules: topRulesArray.length > 0 ? topRulesArray : undefined,
        },
      });
    }

    // 2. Reach Baseline
    for (const issue of aggregatedIssues.baselineGaps) {
      const baselineVocab = getUpgradeTypeVocabulary('REACH_BASELINE');
      recommendations.push({
        type: 'REACH_BASELINE',
        typeLabel: baselineVocab.label,
        typeDescription: baselineVocab.description,
        recommendationKey: buildRecommendationKey('REACH_BASELINE', { rulepackId: issue.rulepackId }),
        title: issue.title,
        upgradeTitle: issue.upgradeTitle,
        action: issue.remediation ?? baselineVocab.defaultAction,
        implication: issue.implication,
        priority: CANONICAL_PRIORITY.REACH_BASELINE,
        pillarId: issue.pillarId,
        rulepackId: issue.rulepackId,
        ruleId: issue.ruleId,
        impact: issue.impact,
        effort: issue.effort,
        tags: issue.tags,
        affectedServicesCount: issue.affectedServices.size,
      });
    }

    // 3. Protect Vitality (down Circuits)
    for (const issue of aggregatedIssues.downCircuits) {
      const vitalityVocab = getUpgradeTypeVocabulary('PROTECT_VITALITY');
      recommendations.push({
        type: 'PROTECT_VITALITY',
        typeLabel: vitalityVocab.label,
        typeDescription: vitalityVocab.description,
        recommendationKey: buildRecommendationKey('PROTECT_VITALITY', { rulepackId: issue.rulepackId }),
        title: `Protect Circuit: ${issue.title}`,
        upgradeTitle: issue.upgradeTitle,
        action: issue.remediation ?? vitalityVocab.defaultAction,
        implication: issue.implication,
        priority: CANONICAL_PRIORITY.PROTECT_VITALITY,
        pillarId: issue.pillarId,
        rulepackId: issue.rulepackId,
        ruleId: issue.ruleId,
        impact: issue.impact ?? RECOMMENDATION_TYPE_DEFAULTS.PROTECT_VITALITY.impact,
        effort: issue.effort ?? RECOMMENDATION_TYPE_DEFAULTS.PROTECT_VITALITY.effort,
        tags: issue.tags,
        affectedServicesCount: issue.affectedServices.size,
      });
    }

    // 4. Reduce Friction (high impact, low effort)
    for (const issue of aggregatedIssues.quickWins) {
      const frictionVocab = getUpgradeTypeVocabulary('REDUCE_FRICTION');
      recommendations.push({
        type: 'REDUCE_FRICTION',
        typeLabel: frictionVocab.label,
        typeDescription: frictionVocab.description,
        recommendationKey: buildRecommendationKey('REDUCE_FRICTION', { rulepackId: issue.rulepackId, ruleId: issue.ruleId }),
        title: issue.title,
        upgradeTitle: issue.upgradeTitle,
        action: issue.remediation ?? frictionVocab.defaultAction,
        implication: issue.implication,
        priority: CANONICAL_PRIORITY.REDUCE_FRICTION,
        pillarId: issue.pillarId,
        rulepackId: issue.rulepackId,
        ruleId: issue.ruleId,
        impact: issue.impact,
        effort: issue.effort,
        tags: issue.tags,
        affectedServicesCount: issue.affectedServices.size,
      });
    }

    // Filter by pillar if specified
    let filtered = pillar
      ? recommendations.filter(r => r.pillarId === pillar)
      : recommendations;

    // Apply focus mode boost (from kernel)
    if (focusMode) {
      filtered = applyFocusModeBoost(filtered, focusMode);
    }

    // Sort by priority and affected services count, then apply type diversity cap
    const sorted = filtered
      .sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        return b.affectedServicesCount - a.affectedServicesCount;
      });
    const diverse = applyTypeDiversityCap(sorted, max);

    // V4: Decorate with spotlight info if active (spotlight decorator handles aggregated items)
    return decorateListWithSpotlight(diverse, this.activeSpotlight) as OrgUpgradeRecommendation[];
  }

  // ─────────────────────────────────────────────────────────────────
  // V5: Upgrade Brief and Services endpoints
  // ─────────────────────────────────────────────────────────────────

  /**
   * V5: Get upgrade brief for a recommendation
   * Used by the Upgrade Brief Drawer to show scope, coverage, and top teams
   * V6: Added optional teamId filter for Squad Console context
   * V8: Added type param - required for new key format (pillarId:rulepackId:ruleId)
   */
  async getUpgradeBrief(
    recommendationKey: string,
    options: { teamId?: string; type?: ParsedRecommendationKey['type']; activeServiceIds?: ReadonlySet<string> } = {},
  ): Promise<UpgradeBriefResponse | null> {
    const { teamId, type, activeServiceIds } = options;
    
    let latestScans = await this.getLatestScansWithData();
    if (activeServiceIds) {
      latestScans = latestScans.filter(s => activeServiceIds.has(s.serviceId));
    }
    if (latestScans.length === 0) {
      return null;
    }

    // Filter by team if specified (Squad Console context)
    if (teamId) {
      latestScans = latestScans.filter(s => s.teamIdAtScan === teamId);
      if (latestScans.length === 0) {
        return null;
      }
    }

    // Parse recommendation key
    const parsed = this.parseRecommendationKey(recommendationKey, type);
    if (!parsed) {
      return null;
    }

    // Get team names lookup
    const teamNames = await this.getTeamNamesLookup();

    // Collect affected services based on recommendation type
    const affectedServices = this.collectAffectedServices(latestScans, parsed, teamNames);
    if (affectedServices.length === 0) {
      return null;
    }

    // Compute scope
    const uniqueTeams = new Set(affectedServices.map(s => s.teamId));
    
    // Compute status summary
    const statusSummary = {
      blocked: affectedServices.filter(s => s.status === 'blocked').length,
      failing: affectedServices.filter(s => s.status === 'failing').length,
      oneStepAway: affectedServices.filter(s => s.status === 'one_step_away').length,
    };

    // Get top teams (by service count)
    const teamCounts = new Map<string, { teamId: string; teamName: string; count: number }>();
    for (const service of affectedServices) {
      const existing = teamCounts.get(service.teamId);
      if (existing) {
        existing.count += 1;
      } else {
        teamCounts.set(service.teamId, {
          teamId: service.teamId,
          teamName: service.teamName,
          count: 1,
        });
      }
    }
    const topTeams = [...teamCounts.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map(t => ({ teamId: t.teamId, teamName: t.teamName, servicesCount: t.count }));

    // Get recommendation details
    const recDetails = this.getRecommendationDetails(parsed, latestScans);

    // Compute coverage (approximation: services with scans / total unique services)
    const latestEvalTs = await this.getLatestEvalTimestamp();

    const briefVocab = getUpgradeTypeVocabulary(parsed.type);
    return {
      recommendationKey,
      type: parsed.type,
      typeLabel: briefVocab.label,
      typeDescription: briefVocab.description,
      title: recDetails.title,
      upgradeTitle: recDetails.upgradeTitle,
      whyItMatters: recDetails.implication,
      nextStep: recDetails.action,
      impact: recDetails.impact,
      effort: recDetails.effort,
      scope: {
        servicesCount: affectedServices.length,
        teamsCount: uniqueTeams.size,
      },
      coverage: {
        evaluatedPct: 100, // All services have scans
        lastEvalTs: latestEvalTs,
      },
      statusSummary,
      unblocks: recDetails.unblocks,
      topTeams,
      links: recDetails.links,
    };
  }

  /**
   * V5: Get affected services for a recommendation (paginated)
   * V6: Added optional teamId filter for Squad Console context
   * V8: Added type param for new key format (pillarId:rulepackId:ruleId)
   */
  async getUpgradeServices(
    recommendationKey: string,
    options: { limit?: number; offset?: number; q?: string; teamId?: string; type?: ParsedRecommendationKey['type']; activeServiceIds?: ReadonlySet<string> },
  ): Promise<UpgradeServicesResponse | null> {
    const { limit = 50, offset = 0, q, teamId, type, activeServiceIds } = options;
    let latestScans = await this.getLatestScansWithData();
    if (activeServiceIds) {
      latestScans = latestScans.filter(s => activeServiceIds.has(s.serviceId));
    }
    if (latestScans.length === 0) {
      return null;
    }

    // Filter by team if specified (Squad Console context)
    if (teamId) {
      latestScans = latestScans.filter(s => s.teamIdAtScan === teamId);
      if (latestScans.length === 0) {
        return null;
      }
    }

    // Parse recommendation key
    const parsed = this.parseRecommendationKey(recommendationKey, type);
    if (!parsed) {
      return null;
    }

    // Get team names lookup
    const teamNames = await this.getTeamNamesLookup();

    // Collect all affected services
    let affectedServices = this.collectAffectedServices(latestScans, parsed, teamNames);

    // Apply search filter
    if (q && q.trim()) {
      const query = q.toLowerCase().trim();
      affectedServices = affectedServices.filter(
        s => s.serviceName.toLowerCase().includes(query) ||
             s.teamName.toLowerCase().includes(query)
      );
    }

    // Paginate
    const total = affectedServices.length;
    const items = affectedServices.slice(offset, offset + limit);

    return {
      items,
      pagination: { total, limit, offset },
    };
  }

  /**
   * Parse recommendation key into type and identifiers
   * V8: Accepts optional type param for new key format (pillarId:rulepackId:ruleId)
   */
  private parseRecommendationKey(
    key: string,
    type?: ParsedRecommendationKey['type'],
  ): ParsedRecommendationKey | null {
    const parts = key.split(':');
    
    // Legacy format: type prefix (telemetry:, reach_baseline:, etc.)
    if (parts[0] === 'telemetry' && parts.length >= 2) {
      return {
        type: 'UNBLOCK_TELEMETRY',
        missingContextKey: parts.slice(1).join(':'),
      };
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
    
    // New format: pillarId:rulepackId:ruleId (type-agnostic)
    // Requires type to be passed explicitly
    if (parts.length === 3 && type) {
      const [pillarId, rulepackId, ruleId] = parts;
      return {
        type,
        pillarId,
        rulepackId,
        ruleId: ruleId === '_none' ? undefined : ruleId,
      };
    }
    
    return null;
  }

  /**
   * Collect affected services for a recommendation
   */
  private collectAffectedServices(
    scans: LatestScanWithData[],
    parsed: ParsedRecommendationKey,
    teamNames: Map<string, string>,
  ): UpgradeServiceItem[] {
    const services: UpgradeServiceItem[] = [];

    for (const scan of scans) {
      const teamId = scan.teamIdAtScan ?? 'unknown';
      const teamName = teamNames.get(teamId) ?? teamId;
      const serviceName = scan.serviceId.split('/').pop() ?? scan.serviceId;

      const rulepackResults = scan.data?.rulepackResults ?? [];

      if (parsed.type === 'UNBLOCK_TELEMETRY') {
        // Find services with blocked checks matching the missingContextKey
        for (const pack of rulepackResults) {
          for (const check of pack.checks ?? []) {
            if (check.blockingStatus === 'BLOCKED' && check.missingContextKey === parsed.missingContextKey) {
              services.push({
                serviceId: scan.serviceId,
                serviceName,
                teamId,
                teamName,
                status: 'blocked',
              });
              break; // Only add once per service
            }
          }
          // If already added, break outer loop too
          if (services.some(s => s.serviceId === scan.serviceId)) break;
        }
      } else if (parsed.type === 'REACH_BASELINE') {
        // Uses classifyRulepack — same kernel predicate as the aggregation loop
        const pack = rulepackResults.find(p => p.rulepackId === parsed.rulepackId);
        if (pack) {
          const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
          if (classifyRulepack(pack, rulepackConfig) === 'BASELINE') {
            const status = this.determineServiceStatus(pack);
            services.push({ serviceId: scan.serviceId, serviceName, teamId, teamName, status });
          }
        }
      } else if (parsed.type === 'PROTECT_VITALITY') {
        // Uses classifyRulepack — same kernel predicate as the aggregation loop.
        // Only includes DEGRADING/DOWN circuits, not NOMINAL (within grace period).
        const pack = rulepackResults.find(p => p.rulepackId === parsed.rulepackId);
        if (pack) {
          const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
          if (classifyRulepack(pack, rulepackConfig) === 'VITALITY') {
            services.push({ serviceId: scan.serviceId, serviceName, teamId, teamName, status: 'failing' });
          }
        }
      } else if (parsed.type === 'REDUCE_FRICTION' || parsed.type === 'OPTIMIZE') {
        // Find services with failing check for this rulepack/rule combo
        const pack = rulepackResults.find(p => p.rulepackId === parsed.rulepackId);
        const check = pack?.checks?.find(c => c.ruleId === parsed.ruleId);
        if (check && (check.status === CHECK_STATUS.NOT_MET || check.status === 'WARN')) {
          services.push({ serviceId: scan.serviceId, serviceName, teamId, teamName, status: 'failing' });
        }
      }
    }

    return services;
  }

  /**
   * Determine service status for readiness-based recommendations
   */
  private determineServiceStatus(
    pack: { checks?: Array<{ blockingStatus: string; status: string }> },
  ): UpgradeServiceItem['status'] {
    // Check if blocked by telemetry
    const hasBlocked = pack.checks?.some(c => c.blockingStatus === 'BLOCKED');
    if (hasBlocked) return 'blocked';

    // Check if exactly 1 step away (closest win)
    const failingChecks = pack.checks?.filter(c => c.status === CHECK_STATUS.NOT_MET) ?? [];
    if (failingChecks.length === 1) return 'one_step_away';

    return 'failing';
  }

  /**
   * Get recommendation details (title, action, implication) from scan data
   * V7: Added upgradeTitle for single-rule recommendations
   * V9: Added links for external documentation/resources
   */
  private getRecommendationDetails(
    parsed: ParsedRecommendationKey,
    scans: LatestScanWithData[],
  ): {
    title: string;
    upgradeTitle?: string;
    action: string;
    implication?: string;
    impact?: ImpactLevel;
    effort?: EffortLevel;
    unblocks?: TelemetryUnblocks;
    links?: RuleLink[];
  } {
    if (parsed.type === 'UNBLOCK_TELEMETRY') {
      // Aggregate unblocks info
      const rulepacksMap = new Map<string, UnblocksRulepackInfo>();
      const rulesMap = new Map<string, UnblocksRuleInfo>();
      let missingSignalText: string | undefined;

      for (const scan of scans) {
        for (const pack of scan.data?.rulepackResults ?? []) {
          for (const truthCheck of pack.checks ?? []) {
            if (truthCheck.blockingStatus === 'BLOCKED' && truthCheck.missingContextKey === parsed.missingContextKey) {
              // Hydrate to get config fields (View-Layer Hydration Contract)
              const check = this.configResolver.hydrateCheck(truthCheck);
              // Add rulepack
              if (!rulepacksMap.has(pack.rulepackId)) {
                const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
                rulepacksMap.set(pack.rulepackId, {
                  id: pack.rulepackId,
                  name: rulepackConfig?.name,
                  pillarId: pack.pillarId,
                  description: rulepackConfig?.description,
                });
              }
              // Add rule
              if (!rulesMap.has(check.ruleId)) {
                rulesMap.set(check.ruleId, {
                  ruleId: check.ruleId,
                  title: check.displayValue,
                });
              }
              // Get signal text
              if (!missingSignalText && check.missingSignalText) {
                missingSignalText = check.missingSignalText;
              }
            }
          }
        }
      }

      // V5: Build implication text naming the protocols
      const rulepacksArray = [...rulepacksMap.values()];
      const protocolNames = rulepacksArray
        .map(r => r.name ?? r.id)
        .slice(0, 3)
        .join(', ');
      const protocolSuffix = rulepacksArray.length > 3 ? ` +${rulepacksArray.length - 3} more` : '';

      // V9: Collect links from affected rulepacks (no rule-level links for telemetry recs)
      const rulepackLinks: RuleLink[] = [];
      for (const rp of rulepacksArray) {
        const rpConfig = this.rulepacks.find(r => r.id === rp.id);
        if (rpConfig?.links) {
          rulepackLinks.push(...rpConfig.links);
        }
      }

      return {
        title: buildTelemetryTitle(parsed.missingContextKey),
        action: missingSignalText ?? getUpgradeTypeVocabulary('UNBLOCK_TELEMETRY').defaultAction,
        implication: `Missing telemetry blocks ${protocolNames}${protocolSuffix}`,
        impact: RECOMMENDATION_TYPE_DEFAULTS.UNBLOCK_TELEMETRY.impact,
        effort: RECOMMENDATION_TYPE_DEFAULTS.UNBLOCK_TELEMETRY.effort,
        unblocks: {
          rulepacks: rulepacksArray,
          topRules: [...rulesMap.values()].slice(0, 5),
        },
        links: mergeLinks(undefined, rulepackLinks),
      };
    }

    // For other types, find the first matching rulepack/rule
    for (const scan of scans) {
      for (const pack of scan.data?.rulepackResults ?? []) {
        if (pack.rulepackId === parsed.rulepackId) {
          const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);

          if (parsed.type === 'REACH_BASELINE' || parsed.type === 'PROTECT_VITALITY') {
            // Look for FAIL check first, fall back to BLOCKED check for metadata
            const failingTruthCheck = pack.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
            const blockedTruthCheck = pack.checks?.find(c => c.blockingStatus === 'BLOCKED');
            const relevantTruthCheck = failingTruthCheck ?? blockedTruthCheck;
            // Hydrate to get config fields (View-Layer Hydration Contract)
            const relevantCheck = relevantTruthCheck 
              ? this.configResolver.hydrateCheck(relevantTruthCheck)
              : undefined;
            // V9: Get links from rule config and rulepack config
            const ruleConfig = rulepackConfig?.rules?.find(r => r.ruleId === relevantCheck?.ruleId);
            return {
              title: rulepackConfig?.name ?? pack.rulepackId,
              upgradeTitle: relevantCheck?.name,
              action: relevantCheck?.remediation ?? getUpgradeTypeVocabulary(parsed.type).defaultAction,
              implication: relevantCheck?.implication ?? rulepackConfig?.rationale,
              impact: relevantCheck?.impact,
              effort: relevantCheck?.effort,
              links: mergeLinks(ruleConfig?.links, rulepackConfig?.links),
            };
          }

          if (parsed.type === 'REDUCE_FRICTION' || parsed.type === 'OPTIMIZE') {
            const truthCheck = pack.checks?.find(c => c.ruleId === parsed.ruleId);
            if (truthCheck) {
              // Hydrate to get config fields (View-Layer Hydration Contract)
              const check = this.configResolver.hydrateCheck(truthCheck);
              // V9: Get links from rule config and rulepack config
              const ruleConfig = rulepackConfig?.rules?.find(r => r.ruleId === parsed.ruleId);
              return {
                title: rulepackConfig?.name ?? pack.rulepackId,
                upgradeTitle: check.name,
                action: check.remediation ?? getUpgradeTypeVocabulary(parsed.type).defaultAction,
                implication: check.implication,
                impact: check.impact,
                effort: check.effort,
                links: mergeLinks(ruleConfig?.links, rulepackConfig?.links),
              };
            }
          }
        }
      }
    }

    return {
      title: 'Unknown upgrade',
      action: getUpgradeTypeVocabulary(parsed.type).defaultAction,
    };
  }

  /**
   * Get team names lookup from Group table (teams have kindType='TEAM')
   * Returns displayName (human-readable name), not id (identifier)
   */
  private async getTeamNamesLookup(): Promise<Map<string, string>> {
    const teams = await this.db.group.findMany({
      where: { kindType: 'TEAM', isActive: true },
      select: { id: true, displayName: true },
    });
    return new Map(teams.map(t => [t.id, t.displayName]));
  }

  /**
   * Get latest evaluation timestamp (delegates to ScanQueryService)
   */
  private async getLatestEvalTimestamp(): Promise<string> {
    return this.scanQueryService.getLatestEvalTimestamp();
  }

  /**
   * Get latest scans with full data for org-level aggregation (delegates to ScanQueryService)
   */
  private async getLatestScansWithData(): Promise<LatestScanWithData[]> {
    return this.scanQueryService.getLatestScansWithData();
  }

  /**
   * Aggregate issues across all org services for recommendations
   * V4: Telemetry recommendations are now aggregated by telemetryKey (signal)
   * instead of by rulepack, producing ONE recommendation per missing signal
   */
  private aggregateOrgIssues(scans: LatestScanWithData[]) {
    // V4: Use TelemetryBucket for telemetry aggregation (by signal, not rulepack)
    const telemetryBuckets: Map<string, TelemetryBucket> = new Map();
    const baselineGaps: Map<string, OrgAggregatedIssue> = new Map();
    const downCircuits: Map<string, OrgAggregatedIssue> = new Map();
    const quickWins: Map<string, OrgAggregatedIssue> = new Map();

    for (const scan of scans) {
      const rulepackResults = scan.data?.rulepackResults ?? [];

      for (const pack of rulepackResults) {
        const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);

        // V4: Telemetry missing - aggregate by telemetryKey (signal)
        for (const truthCheck of pack.checks ?? []) {
          if (truthCheck.blockingStatus === 'BLOCKED') {
            // Hydrate to get config fields (View-Layer Hydration Contract)
            const check = this.configResolver.hydrateCheck(truthCheck);
            // V4: Key by telemetryKey, not by rulepack
            const key = buildRecommendationKey('UNBLOCK_TELEMETRY', { rulepackId: pack.rulepackId, missingContextKey: check.missingContextKey });
            let bucket = telemetryBuckets.get(key);

            if (!bucket) {
              bucket = {
                telemetryKey: key,
                missingContextKey: check.missingContextKey ?? 'unknown',
                affectedServiceIds: new Set(),
                unblocks: {
                  rulepacks: new Map(),
                  topRules: new Map(),
                },
                pillarIds: new Set(),
                rulepackIds: new Set(),
                ruleIds: new Set(),
                tags: new Set(),
                missingSignalText: check.missingSignalText,
              };
              telemetryBuckets.set(key, bucket);
            }

            // Add service to the union
            bucket.affectedServiceIds.add(scan.serviceId);

            // Add rulepack to unblocks (if not already there)
            if (!bucket.unblocks.rulepacks.has(pack.rulepackId)) {
              bucket.unblocks.rulepacks.set(pack.rulepackId, {
                id: pack.rulepackId,
                name: rulepackConfig?.name,
                pillarId: pack.pillarId,
              });
            }

            // Add rule to unblocks (if not already there)
            if (!bucket.unblocks.topRules.has(check.ruleId)) {
              bucket.unblocks.topRules.set(check.ruleId, {
                ruleId: check.ruleId,
                title: check.displayValue,
              });
            }

            // Collect metadata for spotlight matching
            bucket.pillarIds.add(pack.pillarId);
            bucket.rulepackIds.add(pack.rulepackId);
            bucket.ruleIds.add(check.ruleId);
            if (check.tags) {
              for (const tag of check.tags) {
                bucket.tags.add(tag);
              }
            }

            // Use first missingSignalText encountered if not set
            if (!bucket.missingSignalText && check.missingSignalText) {
              bucket.missingSignalText = check.missingSignalText;
            }
          }
        }

        // Mutually exclusive rulepack classification (kernel single source of truth).
        // Once a rulepack is classified as BASELINE or VITALITY, none of its individual
        // rules can leak into REDUCE_FRICTION — mutual exclusion by design.
        const category = classifyRulepack(pack, rulepackConfig);

        if (category === 'BASELINE') {
          // Look for FAIL check first, fall back to BLOCKED check for metadata
          const failingTruthCheck = pack.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
          const blockedTruthCheck = pack.checks?.find(c => c.blockingStatus === 'BLOCKED');
          const relevantTruthCheck = failingTruthCheck ?? blockedTruthCheck;
          // Hydrate to get config fields (View-Layer Hydration Contract)
          const relevantCheck = relevantTruthCheck
            ? this.configResolver.hydrateCheck(relevantTruthCheck)
            : undefined;
          const key = `${pack.rulepackId}:baseline`;
          const existing = baselineGaps.get(key);
          if (existing) {
            existing.affectedServices.add(scan.serviceId);
          } else {
            baselineGaps.set(key, {
              rulepackId: pack.rulepackId,
              pillarId: pack.pillarId,
              ruleId: relevantCheck?.ruleId,
              title: rulepackConfig?.name ?? pack.rulepackId,
              upgradeTitle: relevantCheck?.name,
              remediation: relevantCheck?.remediation,
              implication: relevantCheck?.implication ?? rulepackConfig?.rationale,
              impact: relevantCheck?.impact,
              effort: relevantCheck?.effort,
              affectedServices: new Set([scan.serviceId]),
              tags: relevantCheck?.tags,
            });
          }
        } else if (category === 'VITALITY') {
          const key = `${pack.rulepackId}:circuit`;
          const existing = downCircuits.get(key);
          if (existing) {
            existing.affectedServices.add(scan.serviceId);
          } else {
            // Look for FAIL check first, fall back to BLOCKED check for metadata
            const failingTruthCheck = pack.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
            const blockedTruthCheck = pack.checks?.find(c => c.blockingStatus === 'BLOCKED');
            const relevantTruthCheck = failingTruthCheck ?? blockedTruthCheck;
            // Hydrate to get config fields (View-Layer Hydration Contract)
            const relevantCheck = relevantTruthCheck
              ? this.configResolver.hydrateCheck(relevantTruthCheck)
              : undefined;
            downCircuits.set(key, {
              rulepackId: pack.rulepackId,
              pillarId: pack.pillarId,
              ruleId: relevantCheck?.ruleId,
              title: rulepackConfig?.name ?? pack.rulepackId,
              upgradeTitle: relevantCheck?.name,
              remediation: relevantCheck?.remediation,
              implication: relevantCheck?.implication ?? rulepackConfig?.rationale,
              impact: relevantCheck?.impact ?? RECOMMENDATION_TYPE_DEFAULTS.PROTECT_VITALITY.impact,
              effort: relevantCheck?.effort ?? RECOMMENDATION_TYPE_DEFAULTS.PROTECT_VITALITY.effort,
              affectedServices: new Set([scan.serviceId]),
              tags: relevantCheck?.tags,
            });
          }
        } else {
          // RULE_LEVEL: process individual checks for quickWins
          for (const truthCheck of pack.checks ?? []) {
            if (truthCheck.status === CHECK_STATUS.NOT_MET || truthCheck.status === 'WARN') {
              // Hydrate to get config fields (View-Layer Hydration Contract)
              const check = this.configResolver.hydrateCheck(truthCheck);
              if (isHighImpactLowEffort(check.impact, check.effort)) {
                const key = `${pack.rulepackId}:${check.ruleId}:qw`;
                const existing = quickWins.get(key);
                if (existing) {
                  existing.affectedServices.add(scan.serviceId);
                } else {
                  quickWins.set(key, {
                    rulepackId: pack.rulepackId,
                    pillarId: pack.pillarId,
                    ruleId: check.ruleId,
                    title: rulepackConfig?.name ?? pack.rulepackId,
                    upgradeTitle: check.name,
                    remediation: check.remediation,
                    implication: check.implication,
                    impact: check.impact,
                    effort: check.effort,
                    affectedServices: new Set([scan.serviceId]),
                    tags: check.tags,
                  });
                }
              }
            }
          }
        }
      }
    }

    // Sort each category by affected services count (most affected first)
    const sortByAffected = (a: OrgAggregatedIssue, b: OrgAggregatedIssue) =>
      b.affectedServices.size - a.affectedServices.size;

    // V4: Sort telemetry buckets by affected service count
    const sortedTelemetryBuckets = [...telemetryBuckets.values()]
      .sort((a, b) => b.affectedServiceIds.size - a.affectedServiceIds.size);

    return {
      telemetryBuckets: sortedTelemetryBuckets,
      baselineGaps: [...baselineGaps.values()].sort(sortByAffected),
      downCircuits: [...downCircuits.values()].sort(sortByAffected),
      quickWins: [...quickWins.values()].sort(sortByAffected),
    };
  }

  /**
   * Get current state for each evaluated service (delegates to ScanQueryService)
   */
  private async getLatestScansPerService(): Promise<LatestScanRow[]> {
    return this.scanQueryService.getLatestScansForOrg();
  }

  /**
   * Get org-wide momentum history for sparkline (delegates to MomentumQueryService)
   * Fleet scope: scoped to activeServiceIds — ServiceDirectory is sole fleet authority.
   */
  private async getOrgMomentumHistory(
    timeframe: MomentumTimeframe,
    activeServiceIds: ReadonlySet<string>,
  ): Promise<number[]> {
    if (this.momentumQueryService) {
      return this.momentumQueryService.getOrgHistory(timeframe, activeServiceIds);
    }
    return [];
  }

  /**
   * Get per-service momentum totals for computing active fleet percentage (delegates to MomentumQueryService)
   * Fleet scope: scoped to activeServiceIds — returns Map<serviceId, delta> with identity preserved.
   */
  private async getServiceDeltas(
    timeframe: MomentumTimeframe,
    activeServiceIds: ReadonlySet<string>,
  ): Promise<Map<string, number>> {
    if (this.momentumQueryService) {
      return this.momentumQueryService.getServiceDeltas(timeframe, activeServiceIds);
    }
    return new Map();
  }

  /**
   * Get momentum history by team for sparklines (delegates to MomentumQueryService)
   * Fleet scope: scoped to activeServiceIds — ServiceDirectory is sole fleet authority.
   */
  private async getMomentumHistoryByTeam(
    teamIds: string[],
    timeframe: MomentumTimeframe,
    activeServiceIds: ReadonlySet<string>,
  ): Promise<Record<string, number[]>> {
    if (this.momentumQueryService) {
      return this.momentumQueryService.getHistoryByTeam(teamIds, timeframe, activeServiceIds);
    }
    return {};
  }

  /**
   * Aggregate scan data by team
   */
  private aggregateByTeam(scans: LatestScanRow[]): Record<string, TeamAggregate> {
    const aggregates: Record<string, TeamAggregate> = {};

    for (const scan of scans) {
      const teamId = scan.teamIdAtScan;
      if (!teamId) continue;

      if (!aggregates[teamId]) {
        aggregates[teamId] = {
          totalScore: 0,
          serviceCount: 0,
          masteryCount: 0,
          readinessStatuses: [],
          pillarScoresByPillar: {},
          pillarReadinessByPillar: {},
          // V2: Achievement metrics
          circuitCount: 0,
          riskDistribution: { nominal: 0, watchlist: 0, hold: 0 },
          // V2: Readiness distribution
          readinessDistribution: { flightReady: 0, preFlight: 0, telemetryMissing: 0 },
          // V2: Coaching
          closestWinsCount: 0,
        };
      }

      const agg = aggregates[teamId];
      agg.totalScore += scan.globalScore;
      agg.serviceCount += 1;
      agg.readinessStatuses.push(scan.readinessStatus as ReadinessStatus);

      if (scan.readinessStatus === 'FLIGHT_READY') {
        agg.masteryCount += 1;
        agg.readinessDistribution.flightReady += 1;
      } else if (scan.readinessStatus === 'PRE_FLIGHT') {
        agg.readinessDistribution.preFlight += 1;
      } else {
        agg.readinessDistribution.telemetryMissing += 1;
      }

      // V2: Aggregate achievement metrics
      agg.circuitCount += scan.circuitCount ?? 0;

      // V2: Aggregate risk distribution
      const riskLevel = (scan.riskLevel ?? 'NOMINAL') as RiskLevel;
      if (riskLevel === 'NOMINAL') {
        agg.riskDistribution.nominal += 1;
      } else if (riskLevel === 'WATCHLIST') {
        agg.riskDistribution.watchlist += 1;
      } else if (riskLevel === 'HOLD') {
        agg.riskDistribution.hold += 1;
      }

      // V2: Count closest wins (pre-computed in ScoringPolicyV1)
      if (scan.isClosestWin) {
        agg.closestWinsCount += 1;
      }

      // Aggregate pillar scores
      const pillarScores = scan.pillarScores as Record<string, number>;
      for (const [pillarId, score] of Object.entries(pillarScores)) {
        if (!agg.pillarScoresByPillar[pillarId]) {
          agg.pillarScoresByPillar[pillarId] = [];
        }
        agg.pillarScoresByPillar[pillarId].push(score);
      }

      // Aggregate per-pillar mastery states
      const pillarReadiness = scan.pillarReadiness as Record<string, ReadinessStatus> | null;
      if (pillarReadiness) {
        for (const [pillarId, state] of Object.entries(pillarReadiness)) {
          if (!agg.pillarReadinessByPillar[pillarId]) {
            agg.pillarReadinessByPillar[pillarId] = [];
          }
          agg.pillarReadinessByPillar[pillarId].push(state);
        }
      }
    }

    return aggregates;
  }

}

/**
 * Internal aggregate structure per team
 */
interface TeamAggregate {
  totalScore: number;
  serviceCount: number;
  masteryCount: number;
  readinessStatuses: ReadinessStatus[];
  pillarScoresByPillar: Record<string, number[]>;
  pillarReadinessByPillar: Record<string, ReadinessStatus[]>;
  // V2: Achievement metrics
  circuitCount: number;
  riskDistribution: RiskDistribution;
  // V2: Readiness distribution
  readinessDistribution: ReadinessDistribution;
  // V2: Coaching
  closestWinsCount: number;
}

/**
 * V5: Org-level upgrade recommendation with affected services count
 * V5 changes: Added recommendationKey for drawer routing and implication for "why it matters"
 * Note: pillarId and rulepackId are kept for backward compat but recommendationKey is the true identity
 */
export interface OrgUpgradeRecommendation {
  type: 'UNBLOCK_TELEMETRY' | 'REACH_BASELINE' | 'PROTECT_VITALITY' | 'REDUCE_FRICTION' | 'OPTIMIZE';
  /** Backend-owned: human-readable label for the upgrade type */
  typeLabel: string;
  /** Backend-owned: tooltip explaining this upgrade type */
  typeDescription: string;
  /**
   * V5: Unique key for this recommendation - used for drawer routing and API calls
   * Format by type:
   * - UNBLOCK_TELEMETRY: "telemetry:<missingContextKey>" (e.g., "telemetry:ci:gitlab")
   * - REACH_BASELINE: "reach_baseline:<rulepackId>"
   * - PROTECT_VITALITY: "protect_vitality:<rulepackId>"
   * - REDUCE_FRICTION: "reduce_friction:<rulepackId>:<ruleId>"
   * - OPTIMIZE: "optimize:<rulepackId>:<ruleId>"
   */
  recommendationKey: string;
  title: string;
  /** V7: Specific rule name for subtitle (single-rule recommendations only) */
  upgradeTitle?: string;
  action: string;
  /** V5: Why this matters - implication text for coaching */
  implication?: string;
  priority: number;
  pillarId: string;
  rulepackId: string;
  ruleId?: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  tags?: string[];
  spotlight?: { id: string; title: string; kind?: 'org_focus' };
  /** Number of services affected by this issue */
  affectedServicesCount: number;
  /**
   * V4: For UNBLOCK_TELEMETRY - what rulepacks/rules this recommendation unlocks
   * Multiple rulepacks may depend on the same missing signal; this field
   * provides evidence/explainability without duplicating recommendation cards
   */
  unblocks?: TelemetryUnblocks;
}

/**
 * V5: Parsed recommendation key structure
 * V8: Added pillarId for new key format (pillarId:rulepackId:ruleId)
 */
interface ParsedRecommendationKey {
  type: 'UNBLOCK_TELEMETRY' | 'REACH_BASELINE' | 'PROTECT_VITALITY' | 'REDUCE_FRICTION' | 'OPTIMIZE';
  missingContextKey?: string;
  pillarId?: string;
  rulepackId?: string;
  ruleId?: string;
}

/**
 * V5: Brief response for upgrade drawer
 * V7: Added upgradeTitle for single-rule recommendations
 * V9: Added links for external documentation/resources
 */
export interface UpgradeBriefResponse {
  recommendationKey: string;
  type: 'UNBLOCK_TELEMETRY' | 'REACH_BASELINE' | 'PROTECT_VITALITY' | 'REDUCE_FRICTION' | 'OPTIMIZE';
  /** Backend-owned: human-readable label for the upgrade type */
  typeLabel: string;
  /** Backend-owned: tooltip explaining this upgrade type */
  typeDescription: string;
  title: string;
  /** V7: Specific rule name for subtitle (single-rule recommendations only) */
  upgradeTitle?: string;
  whyItMatters?: string;
  nextStep: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  scope: {
    servicesCount: number;
    teamsCount: number;
  };
  coverage: {
    evaluatedPct: number;
    lastEvalTs: string;
  };
  statusSummary: {
    blocked: number;
    failing: number;
    oneStepAway: number;
  };
  unblocks?: TelemetryUnblocks;
  topTeams: Array<{ teamId: string; teamName: string; servicesCount: number }>;
  /** V9: External links to documentation/resources (merged from rule + rulepack) */
  links?: RuleLink[];
}

/**
 * V5: Service item for upgrade services list
 */
export interface UpgradeServiceItem {
  serviceId: string;
  serviceName: string;
  teamId: string;
  teamName: string;
  status: 'blocked' | 'failing' | 'one_step_away' | 'ready';
}

/**
 * V5: Services response for upgrade drawer
 */
export interface UpgradeServicesResponse {
  items: UpgradeServiceItem[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
  };
}

/**
 * V4: Rulepack info for unblocks evidence
 */
export interface UnblocksRulepackInfo {
  id: string;
  name?: string;
  pillarId: string;
  description?: string;
}

/**
 * V4: Rule info for unblocks evidence
 */
export interface UnblocksRuleInfo {
  ruleId: string;
  title?: string;
}

/**
 * V4: What a telemetry recommendation would unblock
 */
export interface TelemetryUnblocks {
  rulepacks: UnblocksRulepackInfo[];
  topRules?: UnblocksRuleInfo[];
}

/**
 * V4: Aggregation bucket for telemetry recommendations
 * Groups blocked checks by telemetryKey (not by rulepack) so that
 * multiple rulepacks depending on the same signal produce ONE recommendation
 */
interface TelemetryBucket {
  telemetryKey: string;
  missingContextKey: string;
  affectedServiceIds: Set<string>;
  unblocks: {
    rulepacks: Map<string, UnblocksRulepackInfo>; // keyed by rulepackId for dedup
    topRules: Map<string, UnblocksRuleInfo>; // keyed by ruleId for dedup
  };
  /** For spotlight matching - any of these match = spotlight applies */
  pillarIds: Set<string>;
  rulepackIds: Set<string>;
  ruleIds: Set<string>;
  tags: Set<string>;
  /** First missingSignalText encountered (for action text) */
  missingSignalText?: string;
}

/**
 * Internal: Aggregated issue for org-level recommendations
 */
interface OrgAggregatedIssue {
  rulepackId: string;
  pillarId: string;
  ruleId?: string;
  title: string;
  /** Specific rule name for subtitle (single-rule recommendations only) */
  upgradeTitle?: string;
  missingContextKey?: string;
  missingSignalText?: string;
  remediation?: string;
  implication?: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  affectedServices: Set<string>;
  tags?: string[];
}

// ─────────────────────────────────────────────────────────────────
// Closest Wins Brief: internal scan data shapes
// ─────────────────────────────────────────────────────────────────

interface ClosestWinScanData {
  rulepackResults?: ClosestWinRulepackResult[];
}

interface ClosestWinRulepackResult {
  rulepackId: string;
  pillarId: string;
  badge?: {
    badgeLevel: string;
    baselineRequired?: string;
    baselineMet: boolean;
  };
  checks?: TruthCheckResult[];
}

// ─────────────────────────────────────────────────────────────────
// V3: Vitality Brief types
// ─────────────────────────────────────────────────────────────────

/**
 * V3: Circuit info for vitality brief
 */
export interface VitalityCircuitInfo {
  rulepackId: string;
  title: string;
  state: 'nominal' | 'degrading' | 'down';
  hoursSinceNominal?: number;
}

/**
 * V3: Service item for vitality brief
 */
export interface VitalityServiceItem {
  serviceId: string;
  serviceName: string;
  teamId: string;
  teamName: string;
  circuits: VitalityCircuitInfo[];
}

/**
 * V3: Vitality brief response
 */
export interface VitalityBrief {
  state: 'degrading' | 'down' | 'nominal';
  circuitsCount: number;
  servicesAffectedCount: number;
  topServices: VitalityServiceItem[];
  celebration?: Celebration;
}

