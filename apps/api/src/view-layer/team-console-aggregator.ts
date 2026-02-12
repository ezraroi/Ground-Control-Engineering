// apps/api/src/view-layer/team-console-aggregator.ts
// V3 Squad Console - Team-level data aggregation

import type { PrismaClient } from '../db/prisma.js';
import type { ScanQueryService } from '../db/queries/scan-query-service.js';
import type { MomentumQueryService } from '../db/queries/momentum-query-service.js';
import type { LatestScanForTeam } from '../db/queries/types.js';
import type { 
  ReadinessStatus, 
  ImpactLevel, 
  EffortLevel, 
  FocusMode,
  UpgradeType,
  UpgradeRecommendation,
  TeamHuddle,
  TeamServiceRow,
  TeamVitality,
  DegradingCircuit,
  ServiceSegment,
  ServiceSortColumn,
  SortDirection,
  ClosestWinsResponse,
  ClosestWinService,
  ClosestWinBlockingItem,
  ClosestWinsCommonBlocker,
  ClosestWinsReadinessImpact,
} from '@ground-control/shared';
import type { MomentumTimeframe } from '@ground-control/shared';
import { 
  buildMomentumData,
  buildTeamMomentumData,
  generateEmptyMomentumData,
} from '../domain/momentum/index.js';
import type { PillarConfig } from '../domain/interfaces/pillar.js';
import type { RulepackConfig } from '../domain/interfaces/rulepack.js';
import type { SpotlightConfig } from '../config/spotlight-schemas.js';
import type { ConfigResolver } from '../config/config-resolver.js';
import type { TruthCheckResult } from '../domain/interfaces/snapshot.js';
import { decorateListWithSpotlight } from './spotlight-decorator.js';
import { buildRecommendationKey, buildTelemetryKey, buildTelemetryTitle } from './recommendation-dedup.js';
import { RECOMMENDATION_TYPE_DEFAULTS } from './recommendation-constants.js';
import { CANONICAL_PRIORITY, classifyRulepack, isHighImpactLowEffort, applyFocusModeBoost, applyTypeDiversityCap } from './recommendation-kernel.js';
import { deriveCircuitState, calculateDegradingProgress } from '../enrichment/vitality-evaluator.js';
import { getVitalityThresholdsForRulepack } from '../config/loader.js';
import { getUpgradeTypeVocabulary, getOrgCoachingLabels, buildClosestWinsCoaching } from './vocabulary-provider.js';
import { CHECK_STATUS } from '../domain/schemas/enums.js';
import { resolveCelebrationTier } from '../domain/celebration.js';
import { computeFleetCoveragePct, computePillarReadinessDistributions } from '../domain/readiness.js';
import { buildCelebrationText } from './celebration-vocabulary.js';

/**
 * Volume threshold for UNBLOCK_TELEMETRY recommendations at team level.
 * A telemetry recommendation is only surfaced when ≥ this fraction of team
 * services are affected OR the minimum absolute count is reached.
 */
const TEAM_TELEMETRY_VOLUME_THRESHOLD = 0.30;
const TEAM_TELEMETRY_MIN_ABSOLUTE = 3;

// ─────────────────────────────────────────────────────────────────
// Internal types
// ─────────────────────────────────────────────────────────────────

interface ScanData {
  pillarReadiness?: Record<string, ReadinessStatus>;
  rulepackResults?: RulepackResultData[];
  telemetryCoverage?: {
    evaluatedRuleCount: number;
    totalRuleCount: number;
    blockedRuleCount: number;
  };
}

interface RulepackResultData {
  rulepackId: string;
  pillarId: string;
  badge?: {
    badgeLevel: string;
    baselineRequired?: string;
    baselineMet: boolean;
    rationale?: string;
    achievementType?: 'CORE' | 'CIRCUIT';
    lastPassedAt?: string;  // V3: ISO timestamp for vitality derivation
  };
  // Note: checks is typed as TruthCheckResult[] - config fields (implication, remediation, etc.)
  // are NOT present in DB snapshots. Use ConfigResolver.hydrateCheck() to get ViewCheckResult.
  checks?: TruthCheckResult[];
}

// ─────────────────────────────────────────────────────────────────
// Options interfaces
// ─────────────────────────────────────────────────────────────────

export interface TeamUpgradesOptions {
  pillar?: string;
  focusMode?: FocusMode;
  max?: number;
}

export interface TeamServicesTableOptions {
  segment?: ServiceSegment;
  search?: string;
  sortBy?: ServiceSortColumn;
  sortDir?: SortDirection;
}

// ─────────────────────────────────────────────────────────────────
// TeamConsoleAggregator
// ─────────────────────────────────────────────────────────────────

/**
 * TeamConsoleAggregator - Produces team-level views for Squad Console
 *
 * Responsibilities:
 * - Aggregate snapshots for a team's services
 * - Compute team huddle data (readiness spine, closest wins, top blocker)
 * - Generate team-level upgrade recommendations
 * - Produce enriched services table data
 * - Aggregate team vitality (Circuits and Flight Hours)
 */
export class TeamConsoleAggregator {
  constructor(
    private readonly db: PrismaClient,
    private readonly pillars: PillarConfig[],
    private readonly rulepacks: RulepackConfig[],
    private readonly configResolver: ConfigResolver,
    private readonly activeSpotlight: SpotlightConfig | null = null,
    private readonly scanQueryService: ScanQueryService,
    private readonly momentumQueryService?: MomentumQueryService,
  ) {}

  // ─────────────────────────────────────────────────────────────────
  // Team Huddle
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get team huddle data for the orientation panel
   *
   * @param totalServices — honest count from service directory (not scan-based)
   * @param activeServiceIds — active service IDs from ServiceDirectory; fleet scope is required
   */
  async getHuddle(
    teamId: string,
    teamName: string,
    totalServices: number,
    timeframe: MomentumTimeframe = '7d',
    activeServiceIds: ReadonlySet<string> = new Set(),
  ): Promise<TeamHuddle> {
    const allScans = await this.getLatestScansForTeam(teamId);
    const scans = allScans.filter(s => activeServiceIds.has(s.serviceId));

    if (scans.length === 0) {
      return this.emptyHuddle(teamId, teamName, totalServices, timeframe);
    }

    // Calculate readiness distribution
    const readinessDistribution = {
      flightReady: scans.filter(s => s.readinessStatus === 'FLIGHT_READY').length,
      preFlight: scans.filter(s => s.readinessStatus === 'PRE_FLIGHT').length,
      telemetryMissing: scans.filter(s => s.readinessStatus === 'TELEMETRY_MISSING').length,
    };

    // Count closest wins (pre-computed in ScoringPolicyV1)
    const closestWinsCount = scans.filter(s => s.isClosestWin).length;

    // Coverage via domain function (single source of truth)
    const withTelemetry = readinessDistribution.flightReady + readinessDistribution.preFlight;
    const coveragePct = computeFleetCoveragePct(withTelemetry, totalServices);

    // Find last evaluated timestamp
    const lastEvaluatedAt = scans.reduce((latest, s) => 
      s.createdAt > latest ? s.createdAt : latest,
      new Date(0)
    ).toISOString();

    // Find top blocker
    const topBlocker = this.findTopBlocker(scans);

    // Get momentum history based on timeframe — scoped to active fleet
    const momentumSeries = await this.getTeamMomentumHistory(teamId, timeframe, activeServiceIds);

    // Compute per-pillar readiness distributions from service-level data
    const pillarIds = this.pillars.map(p => p.id);
    const pillarDistributions = computePillarReadinessDistributions(
      scans.map(s => ({
        pillarReadiness: (s.pillarReadiness ?? {}) as Record<string, ReadinessStatus>,
      })),
      pillarIds,
    );

    return {
      teamId,
      teamName,
      readinessDistribution,
      totalServices,
      closestWinsCount,
      coveragePct,
      lastEvaluatedAt,
      topBlocker,
      momentum: buildTeamMomentumData(momentumSeries, totalServices, timeframe),
      pillarReadiness: {
        distributions: pillarDistributions,
        pillarOrder: pillarIds,
        pillarNames: Object.fromEntries(this.pillars.map(p => [p.id, p.name])),
        pillarDescriptions: Object.fromEntries(this.pillars.map(p => [p.id, p.description])),
        totalServices: scans.length,
      },
      coachingLabels: getOrgCoachingLabels(),
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Team Upgrades
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get team-level upgrade recommendations
   * Returns recommendations with recommendationKey for drawer routing
   */
  async getUpgrades(
    teamId: string,
    options: TeamUpgradesOptions = {},
    activeServiceIds?: ReadonlySet<string>,
  ): Promise<(UpgradeRecommendation & { recommendationKey: string })[]> {
    const { pillar, focusMode, max = 3 } = options;
    const allScans = await this.getLatestScansForTeam(teamId);
    const scans = activeServiceIds
      ? allScans.filter(s => activeServiceIds.has(s.serviceId))
      : allScans;

    if (scans.length === 0) {
      return [];
    }

    // Aggregate failing checks across team services
    const aggregatedIssues = this.aggregateIssuesAcrossServices(scans, pillar);

    // Generate recommendations
    const recommendations: (UpgradeRecommendation & { recommendationKey: string; affectedServicesCount?: number; affectedServiceIds?: string[] })[] = [];

    // 1. Unblock Telemetry
    // Phase 5: Filter by volume threshold — only surface when ≥30% of team or ≥3 services affected
    const teamEvaluated = scans.length;

    for (const issue of aggregatedIssues.telemetryMissing) {
      const affectedCount = issue.affectedServices.size;
      const meetsVolumeThreshold = teamEvaluated > 0 &&
        (affectedCount / teamEvaluated >= TEAM_TELEMETRY_VOLUME_THRESHOLD ||
         affectedCount >= TEAM_TELEMETRY_MIN_ABSOLUTE);
      if (!meetsVolumeThreshold) {
        continue;
      }

      const vocab1 = getUpgradeTypeVocabulary('UNBLOCK_TELEMETRY');
      recommendations.push({
        type: 'UNBLOCK_TELEMETRY',
        typeLabel: vocab1.label,
        typeDescription: vocab1.description,
        recommendationKey: buildTelemetryKey(issue.missingContextKey),
        title: buildTelemetryTitle(issue.missingContextKey),
        action: issue.missingSignalText ?? `Resolve missing context: ${issue.missingContextKey}`,
        priority: CANONICAL_PRIORITY.UNBLOCK_TELEMETRY,
        pillarId: issue.pillarId,
        rulepackId: issue.rulepackId,
        ruleId: issue.ruleId,
        evidence: `${issue.affectedServices.size} services affected`,
        affectedServicesCount: issue.affectedServices.size,
        affectedServiceIds: [...issue.affectedServices],
        tags: issue.tags,
      });
    }

    // 2. Reach Baseline
    for (const issue of aggregatedIssues.baselineGaps) {
      const vocab2 = getUpgradeTypeVocabulary('REACH_BASELINE');
      recommendations.push({
        type: 'REACH_BASELINE',
        typeLabel: vocab2.label,
        typeDescription: vocab2.description,
        recommendationKey: buildRecommendationKey('REACH_BASELINE', { rulepackId: issue.rulepackId }),
        title: issue.title,
        upgradeTitle: issue.upgradeTitle,
        action: issue.remediation ?? vocab2.defaultAction,
        priority: CANONICAL_PRIORITY.REACH_BASELINE,
        pillarId: issue.pillarId,
        rulepackId: issue.rulepackId,
        ruleId: issue.ruleId,
        implication: issue.implication,
        impact: issue.impact,
        effort: issue.effort,
        evidence: `${issue.affectedServices.size} services affected`,
        affectedServicesCount: issue.affectedServices.size,
        affectedServiceIds: [...issue.affectedServices],
        tags: issue.tags,
      });
    }

    // 3. Protect Vitality (down Circuits)
    for (const issue of aggregatedIssues.downCircuits) {
      const vocab3 = getUpgradeTypeVocabulary('PROTECT_VITALITY');
      recommendations.push({
        type: 'PROTECT_VITALITY',
        typeLabel: vocab3.label,
        typeDescription: vocab3.description,
        recommendationKey: buildRecommendationKey('PROTECT_VITALITY', { rulepackId: issue.rulepackId }),
        title: `Protect Circuit: ${issue.title}`,
        upgradeTitle: issue.upgradeTitle,
        action: issue.remediation ?? vocab3.defaultAction,
        priority: CANONICAL_PRIORITY.PROTECT_VITALITY,
        pillarId: issue.pillarId,
        rulepackId: issue.rulepackId,
        ruleId: issue.ruleId,
        implication: issue.implication,
        impact: issue.impact,
        effort: issue.effort,
        evidence: `${issue.affectedServices.size} services affected`,
        affectedServicesCount: issue.affectedServices.size,
        affectedServiceIds: [...issue.affectedServices],
        tags: issue.tags,
      });
    }

    // 4. Reduce Friction (high impact, low effort)
    for (const issue of aggregatedIssues.quickWins) {
      const vocab4 = getUpgradeTypeVocabulary('REDUCE_FRICTION');
      recommendations.push({
        type: 'REDUCE_FRICTION',
        typeLabel: vocab4.label,
        typeDescription: vocab4.description,
        recommendationKey: buildRecommendationKey('REDUCE_FRICTION', { rulepackId: issue.rulepackId, ruleId: issue.ruleId }),
        title: issue.title,
        upgradeTitle: issue.upgradeTitle,
        action: issue.remediation ?? vocab4.defaultAction,
        priority: CANONICAL_PRIORITY.REDUCE_FRICTION,
        pillarId: issue.pillarId,
        rulepackId: issue.rulepackId,
        ruleId: issue.ruleId,
        implication: issue.implication,
        impact: issue.impact,
        effort: issue.effort,
        evidence: `${issue.affectedServices.size} services affected`,
        affectedServicesCount: issue.affectedServices.size,
        affectedServiceIds: [...issue.affectedServices],
        tags: issue.tags,
      });
    }

    // 5. Optimize (remaining)
    for (const issue of aggregatedIssues.optimize) {
      const vocab5 = getUpgradeTypeVocabulary('OPTIMIZE');
      recommendations.push({
        type: 'OPTIMIZE',
        typeLabel: vocab5.label,
        typeDescription: vocab5.description,
        recommendationKey: buildRecommendationKey('OPTIMIZE', { rulepackId: issue.rulepackId, ruleId: issue.ruleId }),
        title: issue.title,
        upgradeTitle: issue.upgradeTitle,
        action: issue.remediation ?? vocab5.defaultAction,
        priority: CANONICAL_PRIORITY.OPTIMIZE,
        pillarId: issue.pillarId,
        rulepackId: issue.rulepackId,
        ruleId: issue.ruleId,
        implication: issue.implication,
        impact: issue.impact,
        effort: issue.effort,
        evidence: `${issue.affectedServices.size} services affected`,
        affectedServicesCount: issue.affectedServices.size,
        affectedServiceIds: [...issue.affectedServices],
        tags: issue.tags,
      });
    }

    // Apply focus mode boost (from kernel)
    let filtered = recommendations;
    if (focusMode) {
      filtered = applyFocusModeBoost(filtered, focusMode);
    }

    // Sort by priority, then apply type diversity cap
    const sorted = filtered
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    const diverse = applyTypeDiversityCap(sorted, max);

    // Decorate with spotlight info if active
    return decorateListWithSpotlight(diverse, this.activeSpotlight);
  }

  // ─────────────────────────────────────────────────────────────────
  // Team Services Table
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get enriched services table data
   */
  async getServicesTable(
    teamId: string,
    options: TeamServicesTableOptions = {},
    activeServiceIds?: ReadonlySet<string>,
  ): Promise<TeamServiceRow[]> {
    const { segment = 'all', search, sortBy = 'name', sortDir = 'asc' } = options;
    const allScans = await this.getLatestScansForTeam(teamId);
    const scans = activeServiceIds
      ? allScans.filter(s => activeServiceIds.has(s.serviceId))
      : allScans;

    // Get momentum history for all services
    const momentumHistoryByService = await this.getServiceMomentumHistory(
      scans.map(s => s.serviceId)
    );

    // Map to TeamServiceRow
    let rows: TeamServiceRow[] = scans.map(scan => {
      const nextStep = this.resolveNextStep(scan);
      const attentionCircuitCount = this.countAttentionCircuits(scan);

      const serviceSeries = momentumHistoryByService[scan.serviceId] || [];
      return {
        serviceId: scan.serviceId,
        serviceName: scan.serviceName,
        readinessStatus: scan.readinessStatus as ReadinessStatus,
        hasTelemetry: scan.readinessStatus !== 'TELEMETRY_MISSING',
        nextStep,
        coreCount: scan.coreCount ?? 0,
        circuitCount: scan.circuitCount ?? 0,
        attentionCircuitCount,
        momentum: serviceSeries.length > 0 
          ? buildMomentumData(serviceSeries, '7d')
          : generateEmptyMomentumData('7d'),
      };
    });

    // Filter by segment
    if (segment !== 'all') {
      const segmentToState: Record<string, ReadinessStatus> = {
        flight_ready: 'FLIGHT_READY',
        preflight: 'PRE_FLIGHT',
        telemetry_missing: 'TELEMETRY_MISSING',
      };
      const targetState = segmentToState[segment];
      if (targetState) {
        rows = rows.filter(r => r.readinessStatus === targetState);
      }
    }

    // Filter by search
    if (search) {
      const query = search.toLowerCase();
      rows = rows.filter(r => r.serviceName.toLowerCase().includes(query));
    }

    // Sort
    rows.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'nextStep':
          // Services with a next step float up (progress-first)
          cmp = (b.nextStep ? 1 : 0) - (a.nextStep ? 1 : 0);
          break;
        default:
          // sortBy === 'name' (default A-Z)
          cmp = a.serviceName.localeCompare(b.serviceName);
      }
      return sortDir === 'desc' ? -cmp : cmp;
    });

    return rows;
  }

  // ─────────────────────────────────────────────────────────────────
  // Team Vitality
  // ─────────────────────────────────────────────────────────────────

  /**
   * V3: Get team vitality data with time-based state derivation
   * 
   * Uses deriveCircuitState(lastPassedAt, thresholds) to determine NOMINAL/DEGRADING/DOWN
   * at view-time, ensuring scan-cadence independence.
   * 
   * Returns:
   * - Positive lead: "X of Y services fully nominal"
   * - Counts: degradingCount, downCount
   * - Top 3 degrading circuits sorted by expiresAt (soonest first)
   * - Celebration when all services are fully nominal
   */
  async getVitality(teamId: string, activeServiceIds?: ReadonlySet<string>): Promise<TeamVitality> {
    const allScans = await this.getLatestScansForTeam(teamId);
    const scans = activeServiceIds
      ? allScans.filter(s => activeServiceIds.has(s.serviceId))
      : allScans;

    // Track per-service vitality state for the positive lead
    const serviceVitality = new Map<string, {
      serviceName: string;
      hasNonNominal: boolean;
    }>();

    const allDegrading: DegradingCircuit[] = [];
    let downCount = 0;

    for (const scan of scans) {
      const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];
      
      // Initialize service as fully nominal
      if (!serviceVitality.has(scan.serviceId)) {
        serviceVitality.set(scan.serviceId, {
          serviceName: scan.serviceName,
          hasNonNominal: false,
        });
      }

      for (const pack of rulepackResults) {
        if (pack.badge?.achievementType === 'CIRCUIT') {
          const circuitId = `${scan.serviceId}:${pack.rulepackId}`;
          const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
          const title = rulepackConfig?.name ?? pack.rulepackId;
          const thresholds = getVitalityThresholdsForRulepack(rulepackConfig);

          // V3: Time-based state derivation
          // deriveCircuitState handles all cases: currently passing, never passed, and time-based degradation
          const circuitState = deriveCircuitState(pack.badge.lastPassedAt, thresholds, new Date(), pack.badge.baselineMet);

          if (circuitState === 'DEGRADING') {
            const lastPassedAt = pack.badge.lastPassedAt!;
            const lastPassedTime = new Date(lastPassedAt).getTime();
            const expiresAtTime = lastPassedTime + (thresholds.downAfterHours * 60 * 60 * 1000);
            const degradingProgress = calculateDegradingProgress(lastPassedAt, thresholds) ?? 0.5;
            const pctRemaining = Math.round((1 - degradingProgress) * 100);

            allDegrading.push({
              id: circuitId,
              title,
              expiresAt: new Date(expiresAtTime).toISOString(),
              pctRemaining,
              rulepackId: pack.rulepackId,
              serviceId: scan.serviceId,
              serviceName: scan.serviceName,
            });

            // Mark service as having non-nominal circuits
            serviceVitality.get(scan.serviceId)!.hasNonNominal = true;
          } else if (circuitState === 'DOWN') {
            downCount++;
            serviceVitality.get(scan.serviceId)!.hasNonNominal = true;
          }
          // NOMINAL circuits: don't mark hasNonNominal
        }
      }
    }

    // Compute positive lead metrics
    const servicesFullyNominalCount = [...serviceVitality.values()]
      .filter(s => !s.hasNonNominal).length;
    const totalServicesWithCircuits = serviceVitality.size;

    // Sort degrading circuits by expiresAt ASC (soonest first) and slice to max 3
    const degradingCircuits = allDegrading
      .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime())
      .slice(0, 3);

    // All-nominal: all services with circuits are fully nominal
    const allNominal = servicesFullyNominalCount === totalServicesWithCircuits
      && totalServicesWithCircuits > 0;

    // Team-level Flight Ready: all services with circuits must be FLIGHT_READY
    const servicesWithCircuitIds = new Set(serviceVitality.keys());
    const preFlightCount = scans
      .filter(s => servicesWithCircuitIds.has(s.serviceId) && s.readinessStatus !== 'FLIGHT_READY')
      .length;
    const isFlightReady = allNominal && preFlightCount === 0;

    // Team-level all cores earned: every service has all evaluable cores earned
    const allCoresEarned = scans.length > 0 && scans.every(scan => {
      const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];
      const coreResults = rulepackResults.filter(
        r => r.badge?.achievementType === 'CORE' && r.badge?.badgeLevel !== 'NOT_EVALUATED',
      );
      return coreResults.length > 0 && coreResults.every(r => r.badge?.baselineMet);
    });

    // Four-state celebration model
    const tier = resolveCelebrationTier({ allCircuitsNominal: allNominal, isFlightReady, allCoresEarned });
    const celebration = tier
      ? { tier, ...buildCelebrationText({ altitude: 'team', tier, servicesCount: totalServicesWithCircuits, preFlightCount }) }
      : undefined;

    return {
      servicesFullyNominalCount,
      totalServicesWithCircuits,
      degradingCount: allDegrading.length,
      downCount,
      degradingCircuits,
      allNominal,
      celebration,
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Closest Wins
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get services that are 1 step away from FLIGHT_READY (closest wins)
   * Returns enriched services with progress context, coaching text, readiness impact, and common blockers
   */
  async getClosestWinsServices(
    teamId: string,
    teamName: string,
    options: { limit: number; offset: number; q?: string },
    activeServiceIds?: ReadonlySet<string>,
  ): Promise<ClosestWinsResponse> {
    const { limit, offset, q } = options;
    
    const allScans = await this.getLatestScansForTeam(teamId);
    const scans = activeServiceIds
      ? allScans.filter(s => activeServiceIds.has(s.serviceId))
      : allScans;
    const closestWinScans = scans.filter(s => s.isClosestWin);
    
    // Apply search filter if provided
    let filteredScans = closestWinScans;
    if (q) {
      const query = q.toLowerCase();
      filteredScans = closestWinScans.filter(s => 
        s.serviceName.toLowerCase().includes(query)
      );
    }
    
    const total = filteredScans.length;
    const paginatedScans = filteredScans.slice(offset, offset + limit);
    
    // Build enriched service items
    const services: ClosestWinService[] = [];
    
    for (const scan of paginatedScans) {
      const enriched = this.buildClosestWinService(scan, teamId, teamName);
      if (enriched) {
        services.push(enriched);
      }
    }
    
    // Compute readiness impact from all team scans (not just filtered)
    const readinessImpact = this.computeReadinessImpact(scans, closestWinScans.length);
    
    // Compute common blockers across ALL closest win scans (pre-filter, pre-pagination)
    const commonBlockers = this.computeCommonBlockers(closestWinScans);
    
    // Build coaching text from computed context
    const coaching = buildClosestWinsCoaching({
      closestWinsCount: closestWinScans.length,
      totalServices: scans.length,
      currentFlightReadyPct: readinessImpact.currentFlightReadyPct,
      projectedFlightReadyPct: readinessImpact.projectedFlightReadyPct,
      scope: 'team',
    });
    
    // Freshness: most recent scan timestamp
    const lastEvaluatedAt = scans.length > 0
      ? scans.reduce((latest, s) => s.createdAt > latest ? s.createdAt : latest, scans[0].createdAt).toISOString()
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
   * Build an enriched ClosestWinService with progress context and hydrated blocking item
   */
  private buildClosestWinService(
    scan: LatestScanForTeam,
    teamId: string,
    teamName: string,
  ): ClosestWinService | null {
    const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];
    
    // Compute progress: count required rulepacks meeting baseline vs total required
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
        // First failing required rulepack = the blocking item
        blockingItem = this.extractBlockingItem(pack);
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
   * Uses ConfigResolver to get coaching fields (impact, effort, implication)
   */
  private extractBlockingItem(pack: RulepackResultData): ClosestWinBlockingItem {
    const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
    const pillarConfig = this.pillars.find(p => p.id === pack.pillarId);
    
    const failingCheck = pack.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
    const blockedCheck = pack.checks?.find(c => c.blockingStatus === 'BLOCKED');
    const relevantTruthCheck = failingCheck ?? blockedCheck;
    
    // Hydrate to get config fields (View-Layer Hydration Contract)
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
   * Compute readiness impact: current vs projected Flight Ready percentage
   */
  private computeReadinessImpact(
    allScans: LatestScanForTeam[],
    closestWinsCount: number,
  ): ClosestWinsReadinessImpact {
    const totalServices = allScans.length;
    const currentFlightReadyCount = allScans.filter(s => s.readinessStatus === 'FLIGHT_READY').length;
    const projectedFlightReadyCount = currentFlightReadyCount + closestWinsCount;
    
    return {
      currentFlightReadyCount,
      currentFlightReadyPct: totalServices > 0 ? Math.round((currentFlightReadyCount / totalServices) * 100) : 0,
      projectedFlightReadyCount,
      projectedFlightReadyPct: totalServices > 0 ? Math.round((projectedFlightReadyCount / totalServices) * 100) : 0,
      totalServices,
    };
  }

  /**
   * Detect common blocking patterns across closest-win services
   * Groups by blocking rulepack, sorted by frequency descending
   */
  private computeCommonBlockers(closestWinScans: LatestScanForTeam[]): ClosestWinsCommonBlocker[] {
    const blockerCounts = new Map<string, { rulepackName: string; count: number }>();
    
    for (const scan of closestWinScans) {
      const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];
      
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
  // Private helpers
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get current state for each service in a team (delegates to ScanQueryService)
   */
  private async getLatestScansForTeam(teamId: string): Promise<LatestScanForTeam[]> {
    return this.scanQueryService.getLatestScansForTeam(teamId);
  }

  /**
   * Find the top blocker across team services
   * Returns UpgradeRecommendation with type and recommendationKey for drawer routing
   */
  private findTopBlocker(scans: LatestScanForTeam[]): UpgradeRecommendation | null {
    // Count failing rulepacks across services
    const rulepackFailures: Map<string, {
      rulepackId: string;
      pillarId: string;
      ruleId?: string;
      missingContextKey?: string;
      title: string;
      implication?: string;
      remediation?: string;
      count: number;
      isBlockedNotFailing: boolean;
    }> = new Map();

    for (const scan of scans) {
      const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];
      for (const pack of rulepackResults) {
        if (pack.badge?.baselineRequired !== undefined && !pack.badge.baselineMet) {
          const existing = rulepackFailures.get(pack.rulepackId);
          if (existing) {
            existing.count++;
          } else {
            const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
            // Look for FAIL check first, fall back to BLOCKED check for metadata
            const failingTruthCheck = pack.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
            const blockedTruthCheck = pack.checks?.find(c => c.blockingStatus === 'BLOCKED');
            const relevantTruthCheck = failingTruthCheck ?? blockedTruthCheck;
            const isBlockedNotFailing = !failingTruthCheck && !!blockedTruthCheck;
            // Hydrate to get config fields (View-Layer Hydration Contract)
            const relevantCheck = relevantTruthCheck
              ? this.configResolver.hydrateCheck(relevantTruthCheck)
              : undefined;
            
            rulepackFailures.set(pack.rulepackId, {
              rulepackId: pack.rulepackId,
              pillarId: pack.pillarId,
              ruleId: relevantCheck?.ruleId,
              missingContextKey: blockedTruthCheck?.missingContextKey,
              title: rulepackConfig?.name ?? pack.rulepackId,
              implication: relevantCheck?.implication ?? rulepackConfig?.rationale,
              remediation: relevantCheck?.remediation,
              count: 1,
              isBlockedNotFailing,
            });
          }
        }
      }
    }

    if (rulepackFailures.size === 0) {
      return null;
    }

    // Find the most common blocker
    const topEntry = [...rulepackFailures.values()].sort((a, b) => b.count - a.count)[0];

    // Determine upgrade type: UNBLOCK_TELEMETRY if blocked without failing, else REACH_BASELINE
    const type: UpgradeType = topEntry.isBlockedNotFailing 
      ? 'UNBLOCK_TELEMETRY' 
      : 'REACH_BASELINE';

    // Use signal-centric title for UNBLOCK_TELEMETRY, rulepack name for others
    const title = type === 'UNBLOCK_TELEMETRY'
      ? buildTelemetryTitle(topEntry.missingContextKey)
      : topEntry.title;

    const vocab = getUpgradeTypeVocabulary(type);
    return {
      type,
      typeLabel: vocab.label,
      typeDescription: vocab.description,
      recommendationKey: buildRecommendationKey(type, {
        rulepackId: topEntry.rulepackId,
        ruleId: topEntry.ruleId,
        missingContextKey: topEntry.missingContextKey,
      }),
      title,
      implication: topEntry.implication,
      remediation: topEntry.remediation,
      pillarId: topEntry.pillarId,
      rulepackId: topEntry.rulepackId,
      ruleId: topEntry.ruleId,
      affectedServicesCount: topEntry.count,
    };
  }

  /**
   * Get momentum history for a team — scoped to active fleet.
   * Computes daily momentum from badge states: (circuits × 10) per day
   * Note: Core bursts require comparing consecutive days - simplified here to Circuit daily only
   * Fleet scope: scoped to activeServiceIds — ServiceDirectory is sole fleet authority.
   */
  private async getTeamMomentumHistory(
    teamId: string,
    timeframe: MomentumTimeframe,
    activeServiceIds: ReadonlySet<string>,
  ): Promise<number[]> {
    if (this.momentumQueryService) {
      return this.momentumQueryService.getTeamHistory(teamId, timeframe, activeServiceIds);
    }
    return [];
  }

  /**
   * Get momentum history per service (delegates to MomentumQueryService)
   */
  private async getServiceMomentumHistory(
    serviceIds: string[],
    timeframe: MomentumTimeframe = '7d',
  ): Promise<Record<string, number[]>> {
    if (this.momentumQueryService) {
      return this.momentumQueryService.getMultiServiceHistory(serviceIds, timeframe);
    }
    return {};
  }

  /**
   * Resolve the single next step for a service (progress-first priority cascade)
   * 1. closestWin if present (PRE_FLIGHT, 1 step away — most motivating)
   * 2. topUpgrade as fallback (highest-priority failing check)
   * 3. null when nothing failing
   */
  private resolveNextStep(scan: LatestScanForTeam): UpgradeRecommendation | null {
    return this.getClosestWinForService(scan) ?? this.getTopUpgradeForService(scan);
  }

  /**
   * Get closest win for a service
   * Returns UpgradeRecommendation with type and recommendationKey for drawer routing
   */
  private getClosestWinForService(scan: LatestScanForTeam): UpgradeRecommendation | null {
    if (scan.readinessStatus !== 'PRE_FLIGHT') {
      return null;
    }

    const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];
    
    // Find the single failing required rulepack
    for (const pack of rulepackResults) {
      if (pack.badge?.baselineRequired !== undefined && !pack.badge.baselineMet) {
        const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
        const failingTruthCheck = pack.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
        const blockedTruthCheck = pack.checks?.find(c => c.blockingStatus === 'BLOCKED');
        const relevantTruthCheck = failingTruthCheck ?? blockedTruthCheck;
        // Hydrate to get config fields (View-Layer Hydration Contract)
        const relevantCheck = relevantTruthCheck
          ? this.configResolver.hydrateCheck(relevantTruthCheck)
          : undefined;
        
        // Determine type: blocked check without failing = telemetry, else baseline
        const type: UpgradeType = !failingTruthCheck && blockedTruthCheck 
          ? 'UNBLOCK_TELEMETRY' 
          : 'REACH_BASELINE';
        
        // Use signal-centric title for UNBLOCK_TELEMETRY, rulepack name for others
        const title = type === 'UNBLOCK_TELEMETRY'
          ? buildTelemetryTitle(blockedTruthCheck?.missingContextKey)
          : (rulepackConfig?.name ?? pack.rulepackId);
        
        const closestVocab = getUpgradeTypeVocabulary(type);
        return {
          type,
          typeLabel: closestVocab.label,
          typeDescription: closestVocab.description,
          recommendationKey: buildRecommendationKey(type, {
            rulepackId: pack.rulepackId,
            ruleId: relevantCheck?.ruleId,
            missingContextKey: blockedTruthCheck?.missingContextKey,
          }),
          title,
          upgradeTitle: relevantCheck?.name,
          pillarId: pack.pillarId,
          rulepackId: pack.rulepackId,
          ruleId: relevantCheck?.ruleId,
          implication: relevantCheck?.implication ?? rulepackConfig?.rationale,
          remediation: relevantCheck?.remediation,
        };
      }
    }

    return null;
  }

  /**
   * Get top upgrade for a service
   * Returns UpgradeRecommendation with type and recommendationKey for drawer routing
   */
  private getTopUpgradeForService(scan: LatestScanForTeam): UpgradeRecommendation | null {
    const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];

    // Find highest impact failing check
    let topUpgrade: UpgradeRecommendation | null = null;
    let topPriority = -1;

    for (const pack of rulepackResults) {
      // Lookup rulepack config for name
      const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
      
      for (const truthCheck of pack.checks ?? []) {
        if (truthCheck.status === CHECK_STATUS.NOT_MET || truthCheck.status === 'WARN') {
          // Hydrate to get config fields (View-Layer Hydration Contract)
          const check = this.configResolver.hydrateCheck(truthCheck);
          const priority = this.calculateCheckPriority(check.impact, check.effort);
          if (priority > topPriority) {
            topPriority = priority;
            
            // Determine type based on check characteristics
            const type: UpgradeType = truthCheck.blockingStatus === 'BLOCKED' 
              ? 'UNBLOCK_TELEMETRY' 
              : 'REACH_BASELINE';
            
            // Use signal-centric title for UNBLOCK_TELEMETRY, rulepack name for others
            const title = type === 'UNBLOCK_TELEMETRY'
              ? buildTelemetryTitle(truthCheck.missingContextKey)
              : (rulepackConfig?.name ?? pack.rulepackId);
            
            const topVocab = getUpgradeTypeVocabulary(type);
            topUpgrade = {
              type,
              typeLabel: topVocab.label,
              typeDescription: topVocab.description,
              recommendationKey: buildRecommendationKey(type, {
                rulepackId: pack.rulepackId,
                ruleId: check.ruleId,
                missingContextKey: truthCheck.missingContextKey,
              }),
              title,
              upgradeTitle: check.name,
              impact: check.impact,
              effort: check.effort,
              pillarId: pack.pillarId,
              rulepackId: pack.rulepackId,
              ruleId: check.ruleId,
              implication: check.implication,
              remediation: check.remediation,
            };
          }
        }
      }
    }

    return topUpgrade;
  }

  /**
   * Count circuits needing attention (DEGRADING or DOWN) using time-based state derivation
   */
  private countAttentionCircuits(scan: LatestScanForTeam): number {
    let attentionCount = 0;
    
    const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];
    for (const pack of rulepackResults) {
      if (pack.badge?.achievementType === 'CIRCUIT') {
        const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);
        const thresholds = getVitalityThresholdsForRulepack(rulepackConfig);
        
        // Time-based state derivation with baselineMet parameter
        // deriveCircuitState handles all cases: currently passing, never passed, and time-based degradation
        const circuitState = deriveCircuitState(pack.badge.lastPassedAt, thresholds, new Date(), pack.badge.baselineMet);
        if (circuitState === 'DEGRADING' || circuitState === 'DOWN') {
          attentionCount += 1;
        }
      }
    }
    
    return attentionCount;
  }

  /**
   * Calculate check priority based on impact and effort
   */
  private calculateCheckPriority(
    impact: ImpactLevel | undefined,
    effort: EffortLevel | undefined,
  ): number {
    const impactScore = { HIGH: 30, MEDIUM: 20, LOW: 10 }[impact ?? 'MEDIUM'];
    const effortPenalty = { SIGNIFICANT: 15, MODERATE: 10, SMALL: 5 }[effort ?? 'MODERATE'];
    return impactScore - effortPenalty;
  }

  /**
   * Aggregate issues across all team services
   */
  private aggregateIssuesAcrossServices(
    scans: LatestScanForTeam[],
    pillarFilter?: string,
  ) {
    const telemetryMissing: Map<string, AggregatedIssue> = new Map();
    const baselineGaps: Map<string, AggregatedIssue> = new Map();
    const downCircuits: Map<string, AggregatedIssue> = new Map();
    const quickWins: Map<string, AggregatedIssue> = new Map();
    const optimize: Map<string, AggregatedIssue> = new Map();

    for (const scan of scans) {
      const rulepackResults = (scan.data as ScanData | null)?.rulepackResults ?? [];
      
      for (const pack of rulepackResults) {
        if (pillarFilter && pack.pillarId !== pillarFilter) {
          continue;
        }

        const rulepackConfig = this.rulepacks.find(r => r.id === pack.rulepackId);

        // Check for telemetry missing (blocked checks)
        // Key by missingContextKey only - same signal blocking multiple rulepacks = ONE recommendation
        for (const truthCheck of pack.checks ?? []) {
          if (truthCheck.blockingStatus === 'BLOCKED') {
            // Hydrate to get config fields (View-Layer Hydration Contract)
            const check = this.configResolver.hydrateCheck(truthCheck);
            const key = buildTelemetryKey(truthCheck.missingContextKey);
            const existing = telemetryMissing.get(key);
            if (existing) {
              existing.affectedServices.add(scan.serviceId);
            } else {
              telemetryMissing.set(key, {
                rulepackId: pack.rulepackId,
                pillarId: pack.pillarId,
                ruleId: check.ruleId,
                title: rulepackConfig?.name ?? pack.rulepackId,
                missingContextKey: truthCheck.missingContextKey,
                missingSignalText: check.missingSignalText,
                affectedServices: new Set([scan.serviceId]),
                tags: check.tags,
              });
            }
          }
        }

        // Mutually exclusive rulepack classification (kernel single source of truth).
        // Once a rulepack is classified as BASELINE or VITALITY, none of its individual
        // rules can leak into REDUCE_FRICTION or OPTIMIZE — mutual exclusion by design.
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
          // RULE_LEVEL: process individual checks for quickWins / optimize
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
                    impact: check.impact,
                    effort: check.effort,
                    affectedServices: new Set([scan.serviceId]),
                    tags: check.tags,
                  });
                }
              } else {
                const key = `${pack.rulepackId}:${check.ruleId}:opt`;
                const existing = optimize.get(key);
                if (existing) {
                  existing.affectedServices.add(scan.serviceId);
                } else {
                  optimize.set(key, {
                    rulepackId: pack.rulepackId,
                    pillarId: pack.pillarId,
                    ruleId: check.ruleId,
                    title: rulepackConfig?.name ?? pack.rulepackId,
                    upgradeTitle: check.name,
                    remediation: check.remediation,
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

    // Sort each category by affected services count
    const sortByAffected = (a: AggregatedIssue, b: AggregatedIssue) =>
      b.affectedServices.size - a.affectedServices.size;

    return {
      telemetryMissing: [...telemetryMissing.values()].sort(sortByAffected),
      baselineGaps: [...baselineGaps.values()].sort(sortByAffected),
      downCircuits: [...downCircuits.values()].sort(sortByAffected),
      quickWins: [...quickWins.values()].sort(sortByAffected),
      optimize: [...optimize.values()].sort(sortByAffected),
    };
  }

  /**
   * Return empty huddle for team with no scans
   */
  private emptyHuddle(
    teamId: string,
    teamName: string,
    totalServices: number,
    timeframe: MomentumTimeframe = '7d',
  ): TeamHuddle {
    const pillarIds = this.pillars.map(p => p.id);
    return {
      teamId,
      teamName,
      readinessDistribution: { flightReady: 0, preFlight: 0, telemetryMissing: 0 },
      totalServices,
      closestWinsCount: 0,
      coveragePct: 0,
      lastEvaluatedAt: new Date().toISOString(),
      topBlocker: null,
      momentum: generateEmptyMomentumData(timeframe),
      pillarReadiness: {
        distributions: {},
        pillarOrder: pillarIds,
        pillarNames: Object.fromEntries(this.pillars.map(p => [p.id, p.name])),
        pillarDescriptions: Object.fromEntries(this.pillars.map(p => [p.id, p.description])),
        totalServices: 0,
      },
      coachingLabels: getOrgCoachingLabels(),
    };
  }
}

interface AggregatedIssue {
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
