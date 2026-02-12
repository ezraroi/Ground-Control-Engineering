// apps/api/src/api/controllers/org.ts
// Org-level API controller (Mission Map altitude)
// Absorbs mission-map, spotlight, and evidence endpoints under /org

import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AppContext } from '../../index.js';
import type { SpotlightConfig } from '../../config/spotlight-schemas.js';
import type { RulepackConfig } from '../../domain/interfaces/rulepack.js';
import { CHECK_STATUS } from '../../domain/schemas/enums.js';
import { getActiveSpotlight } from '../../config/loader.js';
import { spotlightMatchesCandidate } from '../../view-layer/spotlight-decorator.js';
import {
  getMatchedProtocols,
  computeSpotlightScope,
  findStartHereUpgrade,
  buildSpotlightCardSummary,
} from '../../view-layer/spotlight-scope.js';
import { getCoachingTopicVocabulary } from '../../view-layer/vocabulary-provider.js';
import { ReadinessAggregator } from '../../view-layer/readiness-aggregator.js';
import type { z } from 'zod';
import {
  // Readiness
  TeamReadinessQuerySchema,
  TeamReadinessResponseSchema,
  MissionMapSummarySchema,
  MissionMapSummaryQuerySchema,
  OrgRecommendationsResponseSchema,
  OrgRecommendationsQuerySchema,
  OrgDeckCardSchema,
  // Upgrade brief (shared schemas)
  UpgradeBriefParamsSchema,
  OrgUpgradeBriefQuerySchema,
  UpgradeBriefResponseSchema,
  OrgUpgradeServicesQuerySchema,
  UpgradeServicesResponseSchema,
  // Vitality brief
  VitalityBriefParamsSchema,
  VitalityBriefResponseSchema,
  // Spotlight
  SpotlightIdParamSchema,
  SpotlightBriefResponseSchema,
  SpotlightServicesQuerySchema,
  SpotlightServicesResponseSchema,
  GetActiveSpotlightResponseSchema,
  // Closest Wins
  GetClosestWinsQuerySchema,
  GetClosestWinsResponseSchema,
  // Evidence
  GetOrgEvidenceQuerySchema,
  GetOrgEvidenceResponseSchema,
} from '../schemas/index.js';
import { NotFoundResponseSchema, InternalErrorResponseSchema } from '../schemas/common.js';

// ─────────────────────────────────────────────────────────────────
// Spotlight helpers (moved from spotlight controller)
// ─────────────────────────────────────────────────────────────────

/** Rulepack matches spotlight (canonical: pillar or rulepack) */
function rulepackMatchesSpotlight(spotlight: SpotlightConfig, rp: RulepackConfig): boolean {
  return spotlightMatchesCandidate(spotlight, { pillarId: rp.pillarId, rulepackId: rp.id });
}

/** Normalize to ISO string (Prisma $queryRaw returns timestamps as strings, not Date) */
function toIsoString(value: Date | string): string {
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  }
  return value.toISOString();
}

/** Rule matches spotlight (canonical: pillar, rulepack, ruleId, or tags) */
function ruleMatchesSpotlight(
  spotlight: SpotlightConfig,
  rp: RulepackConfig,
  ruleId: string,
  tags: string[] | undefined,
): boolean {
  return spotlightMatchesCandidate(spotlight, {
    pillarId: rp.pillarId,
    rulepackId: rp.id,
    ruleId,
    tags: tags ?? [],
  });
}

/** Determine service status summary based on scan data */
function getServiceStatusSummary(
  readinessStatus: string,
  failedRequiredChecks: number,
): 'blocked' | 'one_step_away' | 'failing' | 'ready' {
  if (readinessStatus === 'TELEMETRY_MISSING') return 'blocked';
  if (readinessStatus === 'FLIGHT_READY') return 'ready';
  if (failedRequiredChecks === 1) return 'one_step_away';
  return 'failing';
}

/** Build a lookup set of spotlight selectors for filtering */
function buildSpotlightLookup(spotlight: SpotlightConfig): {
  pillarIds: Set<string>;
  rulepackIds: Set<string>;
  ruleIds: Set<string>;
  tags: Set<string>;
} {
  return {
    pillarIds: new Set(spotlight.matchAny.pillarIds ?? []),
    rulepackIds: new Set(spotlight.matchAny.rulepackIds ?? []),
    ruleIds: new Set(spotlight.matchAny.ruleIds ?? []),
    tags: new Set(spotlight.matchAny.tags ?? []),
  };
}

/**
 * Org controller factory
 * Provides org-wide readiness views, recommendations,
 * upgrade/vitality briefs, spotlight, and evidence — all at org altitude
 */
export function orgController(ctx: AppContext): FastifyPluginAsync {
  return async function (fastify: FastifyInstance): Promise<void> {
    const app = fastify.withTypeProvider<ZodTypeProvider>();
    const { db, serviceDirectory, config, scanQueryService, momentumQueryService } = ctx;

    const activeSpotlight = getActiveSpotlight(config);

    const aggregator = new ReadinessAggregator(
      db,
      config.pillars,
      config.rulepacks,
      config.configResolver,
      activeSpotlight,
      scanQueryService,
      momentumQueryService,
    );

    // Build spotlight lookup for team readiness filtering
    const spotlightLookup = new Map<string, ReturnType<typeof buildSpotlightLookup>>();
    for (const spotlight of config.spotlights) {
      spotlightLookup.set(spotlight.id, buildSpotlightLookup(spotlight));
    }

    // ─────────────────────────────────────────────────────────────────
    // Readiness endpoints (from mission-map controller)
    // ─────────────────────────────────────────────────────────────────

    // GET /org/teams
    app.get('/teams', {
      schema: {
        tags: ['org'],
        summary: 'Get team readiness',
        description: 'Returns team readiness data sorted by name (default) or closestWins. Optionally filter by spotlight scope.',
        querystring: TeamReadinessQuerySchema,
        response: { 200: TeamReadinessResponseSchema },
      },
    }, async (request) => {
      const { sortBy, timeWindow, limit, spotlight: spotlightId, pillar } = request.query;
      const [serviceCountByTeam, activeServiceIdList] = await Promise.all([
        serviceDirectory.countServicesByTeam(),
        serviceDirectory.getAllServiceIds(),
      ]);
      const activeServiceIds = new Set(activeServiceIdList);
      let data = await aggregator.getTeamReadiness({ sortBy, timeWindow, limit, pillar, serviceCountByTeam, activeServiceIds });

      if (spotlightId) {
        const selectors = spotlightLookup.get(spotlightId);
        if (selectors) {
          data = data.filter(team => {
            const teamPillarIds = Object.keys(team.pillarScores);
            return teamPillarIds.some(pillarId => selectors.pillarIds.has(pillarId));
          });
        }
      }

      return { data };
    });

    // GET /org/summary
    app.get('/summary', {
      schema: {
        tags: ['org'],
        summary: 'Get org summary',
        description: 'Returns organization-wide summary including readiness distribution, coaching metrics, and vitality.',
        querystring: MissionMapSummaryQuerySchema,
        response: { 200: MissionMapSummarySchema },
      },
    }, async (request) => {
      const { timeWindow, pillar } = request.query;
      const [totalServices, totalTeams, activeServiceIdList] = await Promise.all([
        serviceDirectory.countServices(),
        serviceDirectory.countTeamsWithActiveServices(),
        serviceDirectory.getAllServiceIds(),
      ]);
      const activeServiceIds = new Set(activeServiceIdList);
      return aggregator.getSummary(totalServices, totalTeams, timeWindow, pillar, activeServiceIds);
    });

    // GET /org/recommendations
    // Returns a polymorphic deck of cards: spotlight (slot 0 when active) + diverse recommendations.
    // The `max` parameter is the total visual slot budget (default 3).
    app.get('/recommendations', {
      schema: {
        tags: ['org'],
        summary: 'Get org-level deck cards (spotlight + recommendations)',
        description: 'Returns a polymorphic deck of cards. When a spotlight is active it occupies slot 0; remaining slots are filled with diverse upgrade recommendations.',
        querystring: OrgRecommendationsQuerySchema,
        response: { 200: OrgRecommendationsResponseSchema },
      },
    }, async (request) => {
      const { pillar, focusMode, max } = request.query;
      const currentSpotlight = getActiveSpotlight(config);
      const activeServiceIds = new Set(await serviceDirectory.getAllServiceIds());

      const cards: z.infer<typeof OrgDeckCardSchema>[] = [];

      if (currentSpotlight) {
        const spotlightCard = await buildSpotlightCardSummary(
          currentSpotlight, config.rulepacks, scanQueryService, config.configResolver,
        );
        cards.push({ kind: 'spotlight' as const, ...spotlightCard });

        const recs = await aggregator.getOrgUpgrades({ pillar, focusMode, max: max - 1, activeServiceIds });
        for (const r of recs) cards.push({ kind: 'recommendation' as const, ...r });
      } else {
        const recs = await aggregator.getOrgUpgrades({ pillar, focusMode, max, activeServiceIds });
        for (const r of recs) cards.push({ kind: 'recommendation' as const, ...r });
      }

      return { data: cards };
    });

    // ─────────────────────────────────────────────────────────────────
    // Upgrade brief endpoints (org altitude — no teamId)
    // ─────────────────────────────────────────────────────────────────

    // GET /org/upgrades/:recommendationKey/brief
    app.get('/upgrades/:recommendationKey/brief', {
      schema: {
        tags: ['org'],
        summary: 'Get org-scoped upgrade brief',
        description: 'Returns detailed brief for an upgrade recommendation at org altitude.',
        params: UpgradeBriefParamsSchema,
        querystring: OrgUpgradeBriefQuerySchema,
        response: { 200: UpgradeBriefResponseSchema },
      },
    }, async (request, _reply) => {
      const { recommendationKey } = request.params;
      const { type } = request.query;
      const activeServiceIds = new Set(await serviceDirectory.getAllServiceIds());
      const brief = await aggregator.getUpgradeBrief(recommendationKey, { type, activeServiceIds });

      if (!brief) {
        throw Object.assign(new Error('Recommendation not found'), { statusCode: 404 });
      }

      return brief;
    });

    // GET /org/upgrades/:recommendationKey/services
    app.get('/upgrades/:recommendationKey/services', {
      schema: {
        tags: ['org'],
        summary: 'Get org-scoped affected services for upgrade',
        description: 'Returns paginated list of services affected by this upgrade recommendation at org altitude.',
        params: UpgradeBriefParamsSchema,
        querystring: OrgUpgradeServicesQuerySchema,
        response: { 200: UpgradeServicesResponseSchema },
      },
    }, async (request, _reply) => {
      const { recommendationKey } = request.params;
      const { limit, offset, q, type } = request.query;
      const activeServiceIds = new Set(await serviceDirectory.getAllServiceIds());

      const result = await aggregator.getUpgradeServices(recommendationKey, { limit, offset, q, type, activeServiceIds });

      if (!result) {
        throw Object.assign(new Error('Recommendation not found'), { statusCode: 404 });
      }

      return result;
    });

    // ─────────────────────────────────────────────────────────────────
    // Vitality brief (org altitude — no teamId)
    // ─────────────────────────────────────────────────────────────────

    // GET /org/vitality/:state/brief
    app.get('/vitality/:state/brief', {
      schema: {
        tags: ['org'],
        summary: 'Get org-scoped vitality brief',
        description: 'Returns services with circuits in the requested state at org altitude.',
        params: VitalityBriefParamsSchema,
        response: { 200: VitalityBriefResponseSchema },
      },
    }, async (request) => {
      const { state } = request.params;
      const activeServiceIds = new Set(await serviceDirectory.getAllServiceIds());
      return aggregator.getVitalityBrief(state, { activeServiceIds });
    });

    // ─────────────────────────────────────────────────────────────────
    // Closest Wins brief (org altitude — services 1 step from FLIGHT_READY)
    // ─────────────────────────────────────────────────────────────────

    // GET /org/closest-wins
    app.get('/closest-wins', {
      schema: {
        tags: ['org'],
        summary: 'Get org-scoped closest wins brief',
        description: 'Returns services that are exactly 1 step away from FLIGHT_READY at org altitude.',
        querystring: GetClosestWinsQuerySchema,
        response: { 200: GetClosestWinsResponseSchema },
      },
    }, async (request) => {
      const { limit, offset, q } = request.query;

      // Parallel: fetch active services, teams, and org summary for readiness impact context
      const [activeServiceIdList, teams, totalServices, totalTeams] = await Promise.all([
        serviceDirectory.getAllServiceIds(),
        serviceDirectory.listTeams(),
        serviceDirectory.countServices(),
        serviceDirectory.countTeamsWithActiveServices(),
      ]);

      const activeServiceIds = new Set(activeServiceIdList);
      const teamLookup = new Map(teams.map(t => [t.id, t.displayName]));
      const summary = await aggregator.getSummary(totalServices, totalTeams, '7d', undefined, activeServiceIds);

      return aggregator.getClosestWinsBrief(
        { limit, offset, q },
        {
          activeServiceIds,
          teamLookup,
          totalOrgServices: summary.totalEvaluated,
          currentFlightReadyCount: summary.readinessDistribution.flightReady,
        },
      );
    });

    // ─────────────────────────────────────────────────────────────────
    // Spotlight endpoints (org-level focus overlay)
    // ─────────────────────────────────────────────────────────────────

    const findSpotlight = (id: string): SpotlightConfig | undefined => {
      return config.spotlights.find(s => s.id === id);
    };

    // GET /org/spotlight/active
    app.get('/spotlight/active', {
      schema: {
        tags: ['org'],
        summary: 'Get active spotlight card summary',
        description: 'Returns enriched spotlight data for the Mission Map card. Returns null when no spotlight is enabled.',
        response: {
          200: GetActiveSpotlightResponseSchema,
          500: InternalErrorResponseSchema,
        },
      },
    }, async () => {
      const currentSpotlight = getActiveSpotlight(config);
      if (!currentSpotlight) {
        return { spotlight: null };
      }

      const spotlight = await buildSpotlightCardSummary(
        currentSpotlight, config.rulepacks, scanQueryService, config.configResolver,
      );
      return { spotlight };
    });

    // GET /org/spotlight/:id/brief
    app.get('/spotlight/:id/brief', {
      schema: {
        tags: ['org'],
        summary: 'Get spotlight brief',
        description: 'Returns focus area summary including top upgrade and matched protocols.',
        params: SpotlightIdParamSchema,
        response: {
          200: SpotlightBriefResponseSchema,
          404: NotFoundResponseSchema,
          500: InternalErrorResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;

      const spotlight = findSpotlight(id);
      if (!spotlight) {
        return reply.status(404).send({ error: 'Not found' });
      }

      const protocols = getMatchedProtocols(spotlight, config.rulepacks);
      const matchedRulepackIds = new Set(protocols.map((p) => p.id));
      const latestScans = await scanQueryService.getLatestScansForSpotlight();
      const scope = computeSpotlightScope(matchedRulepackIds, latestScans);
      const startHereUpgrade = findStartHereUpgrade(matchedRulepackIds, latestScans, config.configResolver);

      let startHere = null;
      if (startHereUpgrade) {
        const ruleConfig = config.configResolver.getRuleConfigFields(startHereUpgrade.rulepackId, startHereUpgrade.ruleId ?? '');
        startHere = {
          type: 'REACH_BASELINE' as const,
          title: startHereUpgrade.title,
          action: startHereUpgrade.action,
          priority: 100,
          pillarId: config.rulepacks.find((rp) => rp.id === startHereUpgrade.rulepackId)?.pillarId ?? '',
          rulepackId: startHereUpgrade.rulepackId,
          ruleId: startHereUpgrade.ruleId,
          impact: startHereUpgrade.impact,
          effort: startHereUpgrade.effort,
          tags: ruleConfig?.tags ?? [],
          affectedServicesCount: scope.servicesAffected,
          evidenceRuleId: startHereUpgrade.ruleId ?? null,
        };
      }

      const [allActiveIds, totalServices] = await Promise.all([
        serviceDirectory.getAllServiceIds(),
        serviceDirectory.countServices(),
      ]);
      const directoryServiceIds = new Set(allActiveIds);
      const evaluatedServices = latestScans.filter((scan) => directoryServiceIds.has(scan.serviceId)).length;
      const evaluatedPct = totalServices > 0 ? Math.round((evaluatedServices / totalServices) * 100) : 0;
      const lastEvalTs = toIsoString(
        latestScans.length > 0 ? latestScans[0].createdAt : new Date(),
      );

      const matchedFullRulepacks = config.rulepacks.filter((rp) =>
        rulepackMatchesSpotlight(spotlight, rp),
      );

      const ruleIdToTitle = new Map<string, string>();
      for (const rp of config.rulepacks) {
        for (const rule of rp.rules) {
          if (!ruleIdToTitle.has(rule.ruleId) && rule.implication) {
            ruleIdToTitle.set(rule.ruleId, rule.implication);
          }
        }
      }

      const ruleIdFailingCount = new Map<string, number>();
      const protocolFailingCount = new Map<string, number>();

      for (const scan of latestScans) {
        const scanData = scan.data as {
          rulepackResults?: Array<{
            rulepackId: string;
            pillarId: string;
            badge?: { baselineMet: boolean };
            checks?: Array<{ ruleId: string; status: string; implication?: string }>;
          }>;
        } | null;
        const rulepackResults = scanData?.rulepackResults ?? [];

        for (const rr of rulepackResults) {
          if (!matchedRulepackIds.has(rr.rulepackId)) continue;
          const rp = matchedFullRulepacks.find((p) => p.id === rr.rulepackId);
          if (!rp) continue;

          if (rr.badge && !rr.badge.baselineMet) {
            protocolFailingCount.set(
              rr.rulepackId,
              (protocolFailingCount.get(rr.rulepackId) ?? 0) + 1,
            );
          }

          for (const check of rr.checks ?? []) {
            if (check.status !== CHECK_STATUS.NOT_MET) continue;
            const ruleConfig = rp.rules.find((r) => r.ruleId === check.ruleId);
            if (!ruleMatchesSpotlight(spotlight, rp, check.ruleId, ruleConfig?.tags)) continue;
            ruleIdFailingCount.set(
              check.ruleId,
              (ruleIdFailingCount.get(check.ruleId) ?? 0) + 1,
            );
          }
        }
      }

      const topChecks = Array.from(ruleIdFailingCount.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([ruleId, failingServices]) => ({
          ruleId,
          title: ruleIdToTitle.get(ruleId) ?? ruleId,
          failingServices,
        }));

      const topProtocols = Array.from(protocolFailingCount.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([rpId, failingServices]) => {
          const rp = matchedFullRulepacks.find((p) => p.id === rpId);
          return { id: rpId, name: rp?.name ?? rpId, failingServices };
        });

      const protocolSummaries = matchedFullRulepacks.map((rp) => {
        let protocolOneStepAway = 0;
        const protocolRuleCount = new Map<string, number>();

        for (const scan of latestScans) {
          const scanData = scan.data as {
            rulepackResults?: Array<{
              rulepackId: string;
              badge?: { baselineMet: boolean };
              checks?: Array<{ ruleId: string; status: string }>;
            }>;
          } | null;
          const rr = scanData?.rulepackResults?.find((r) => r.rulepackId === rp.id);
          if (rr && rr.badge && !rr.badge.baselineMet) {
            const failingCount =
              scanData?.rulepackResults?.filter((r) => r.badge && !r.badge.baselineMet).length ?? 0;
            if (failingCount === 1) protocolOneStepAway++;
          }
          for (const check of rr?.checks ?? []) {
            if (check.status !== CHECK_STATUS.NOT_MET) continue;
            const ruleConfig = rp.rules.find((r) => r.ruleId === check.ruleId);
            if (!ruleMatchesSpotlight(spotlight, rp, check.ruleId, ruleConfig?.tags)) continue;
            protocolRuleCount.set(
              check.ruleId,
              (protocolRuleCount.get(check.ruleId) ?? 0) + 1,
            );
          }
        }

        const topChecksForProtocol = Array.from(protocolRuleCount.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([ruleId, failingServices]) => ({
            ruleId,
            title: ruleIdToTitle.get(ruleId) ?? ruleId,
            failingServices,
          }));

        return {
          id: rp.id,
          name: rp.name,
          description: rp.description,
          servicesOneStepAway: protocolOneStepAway,
          topChecks: topChecksForProtocol,
        };
      });

      const payload = {
        spotlight: {
          id: spotlight.id,
          title: spotlight.title,
          description: spotlight.description,
          ui: spotlight.ui
            ? { badgeText: spotlight.ui.badgeText, badgeIcon: spotlight.ui.badgeIcon }
            : undefined,
        },
        coverage: {
          evaluatedPct,
          lastEvalTs,
          teamsCount: scope.teamsAffected,
          servicesCount: scope.servicesAffected,
        },
        evidenceSummary: {
          affectedServicesCount: scope.servicesAffected,
          evaluatedPct,
          lastEvalTs,
          topProtocols: topProtocols.length > 0 ? topProtocols : undefined,
          topChecks: topChecks.length > 0 ? topChecks : undefined,
        },
        startHere,
        protocols: protocolSummaries.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description ?? undefined,
          servicesOneStepAway: p.servicesOneStepAway,
          topChecks:
            (p.topChecks?.length ?? 0) > 0
              ? p.topChecks!.map((c) => ({
                  ruleId: c.ruleId,
                  title: c.title,
                  failingServices: c.failingServices,
                }))
              : undefined,
        })),
      };

      const parsed = SpotlightBriefResponseSchema.safeParse(payload);
      if (!parsed.success) {
        const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
        request.log.warn({ issues }, 'Brief response schema validation failed');
        return reply.status(500).send({
          statusCode: 500,
          error: 'Internal Server Error',
          message: 'Response doesn\'t match the schema',
          details: issues,
        });
      }
      return parsed.data;
    });

    // GET /org/spotlight/:id/services
    app.get('/spotlight/:id/services', {
      schema: {
        tags: ['org'],
        summary: 'Get spotlight services',
        description: 'Returns services affected by the spotlight scope.',
        params: SpotlightIdParamSchema,
        querystring: SpotlightServicesQuerySchema,
        response: {
          200: SpotlightServicesResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      const { limit, offset, q } = request.query;

      const spotlight = findSpotlight(id);
      if (!spotlight) {
        return reply.status(404).send({ error: 'Not found' });
      }

      const matchedProtocols = config.rulepacks.filter((rp) =>
        rulepackMatchesSpotlight(spotlight, rp),
      );
      const matchedRulepackIds = new Set(matchedProtocols.map((rp) => rp.id));

      const latestScans = await scanQueryService.getLatestScansForSpotlight();

      const services = await serviceDirectory.listServices({ limit: 10000 });
      const teams = await serviceDirectory.listTeams();
      const serviceMap = new Map(services.map((s) => [s.id, s]));
      const teamMap = new Map(teams.map((t) => [t.id, t]));

      const affectedServices: Array<{
        serviceId: string;
        serviceName: string;
        teamId: string;
        teamName: string;
        statusSummary: 'blocked' | 'one_step_away' | 'failing' | 'ready';
        primaryUpgrade?: { ruleId: string; title: string };
        flightDeckUrl: string;
      }> = [];

      for (const scan of latestScans) {
        const scanData = scan.data as { rulepackResults?: Array<{ rulepackId: string; badge?: { baselineMet: boolean }; checks?: Array<{ ruleId: string; status: string; implication?: string }> }> } | null;
        const rulepackResults = scanData?.rulepackResults ?? [];

        const failingMatchedRulepacks = rulepackResults.filter(rr =>
          matchedRulepackIds.has(rr.rulepackId) && rr.badge && !rr.badge.baselineMet
        );

        if (failingMatchedRulepacks.length === 0) continue;

        const service = serviceMap.get(scan.serviceId);
        const teamId = scan.teamIdAtScan ?? service?.ownerTeamId ?? '';
        const team = teamMap.get(teamId);

        let primaryUpgrade: { ruleId: string; title: string } | undefined;
        for (const rr of failingMatchedRulepacks) {
          const failingCheck = rr.checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
          if (failingCheck) {
            primaryUpgrade = {
              ruleId: failingCheck.ruleId,
              title: failingCheck.implication ?? failingCheck.ruleId,
            };
            break;
          }
        }

        const statusSummary = getServiceStatusSummary(
          scan.readinessStatus,
          failingMatchedRulepacks.length,
        );

        affectedServices.push({
          serviceId: scan.serviceId,
          serviceName: service?.displayName ?? scan.serviceId,
          teamId,
          teamName: team?.displayName ?? teamId,
          statusSummary,
          primaryUpgrade,
          flightDeckUrl: `/service/${encodeURIComponent(scan.serviceId)}`,
        });
      }

      let filtered = affectedServices;
      if (q && q.trim()) {
        const lower = q.trim().toLowerCase();
        filtered = affectedServices.filter(
          (s) =>
            s.serviceName.toLowerCase().includes(lower) ||
            s.teamName.toLowerCase().includes(lower),
        );
      }

      const statusOrder = { one_step_away: 0, failing: 1, blocked: 2, ready: 3 };
      filtered.sort(
        (a, b) =>
          statusOrder[a.statusSummary] - statusOrder[b.statusSummary] ||
          a.serviceId.localeCompare(b.serviceId),
      );

      const total = filtered.length;
      const paginated = filtered.slice(offset, offset + limit);

      return {
        services: paginated,
        pagination: { total, limit, offset },
      };
    });

    // ─────────────────────────────────────────────────────────────────
    // Evidence endpoint (org altitude — spotlight-scoped)
    // ─────────────────────────────────────────────────────────────────

    // GET /org/evidence
    app.get('/evidence', {
      schema: {
        tags: ['org'],
        summary: 'Get org-level evidence',
        description: 'Returns rule/protocol explanation with aggregated counts and sample services. Used from Mission Map spotlight drawer.',
        querystring: GetOrgEvidenceQuerySchema,
        response: {
          200: GetOrgEvidenceResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { targetType, targetId } = request.query;

      const currentSpotlight = getActiveSpotlight(config);
      if (!currentSpotlight) {
        return reply.status(404).send({ error: 'Not found' });
      }

      const [services, totalServicesCount] = await Promise.all([
        serviceDirectory.listServices({ limit: 10000 }),
        serviceDirectory.countServices(),
      ]);
      const serviceMap = new Map(services.map((s) => [s.id, s]));

      if (targetType === 'rule') {
        let ruleConfig: { implication?: string; remediation?: string; impact?: string; effort?: string } | undefined;
        let rulepackConfig: { id: string; name: string; pillarId: string; rules: Array<{ ruleId: string; tags?: string[] }> } | undefined;

        for (const rp of config.rulepacks) {
          const rule = rp.rules.find((r) => r.ruleId === targetId);
          if (rule) {
            if (!spotlightMatchesCandidate(currentSpotlight, {
              pillarId: rp.pillarId,
              rulepackId: rp.id,
              ruleId: rule.ruleId,
              tags: rule.tags,
            })) {
              return reply.status(404).send({ error: 'Not found' });
            }
            ruleConfig = rule;
            rulepackConfig = rp;
            break;
          }
        }

        if (!ruleConfig || !rulepackConfig) {
          return reply.status(404).send({ error: 'Not found' });
        }

        const latestScans = await scanQueryService.getLatestScansForSpotlight();
        const serviceIdsFailingRule: string[] = [];

        for (const scan of latestScans) {
          const scanData = scan.data as {
            rulepackResults?: Array<{
              rulepackId: string;
              checks?: Array<{ ruleId: string; status: string }>;
            }>;
          } | null;
          const rr = scanData?.rulepackResults?.find((r) => r.rulepackId === rulepackConfig!.id);
          const check = rr?.checks?.find((c) => c.ruleId === targetId && c.status === CHECK_STATUS.NOT_MET);
          if (check) {
            serviceIdsFailingRule.push(scan.serviceId);
          }
        }

        const sampleServices = serviceIdsFailingRule.slice(0, 5).map((serviceId) => {
          const service = serviceMap.get(serviceId);
          return {
            serviceId,
            serviceName: service?.displayName ?? serviceId,
            flightDeckUrl: `/service/${encodeURIComponent(serviceId)}`,
          };
        });

        const lastEvalTs = toIsoString(
          latestScans.length > 0 ? latestScans[0].createdAt : new Date(),
        );
        const evaluatedPct =
          totalServicesCount > 0 ? Math.round((latestScans.length / totalServicesCount) * 100) : 0;

        const evalCoverageVocab = getCoachingTopicVocabulary('evaluationCoverage');

        return {
          target: { type: 'rule' as const, id: targetId, title: ruleConfig.implication ?? targetId },
          conclusion: {
            state: 'org',
            stateLabel: 'Org-wide',
            stateDescription: 'Aggregated view across all evaluated services.',
            summary: `${serviceIdsFailingRule.length} services affected`,
          },
          coverage: {
            evaluatedPct,
            lastEvaluatedAt: lastEvalTs,
            label: evalCoverageVocab.label,
            description: evalCoverageVocab.description,
          },
          signals: [],
          versions: { protocolVersion: 'v1' },
          implication: ruleConfig.implication,
          remediation: ruleConfig.remediation,
          impact: ruleConfig.impact as 'LOW' | 'MEDIUM' | 'HIGH' | undefined,
          effort: ruleConfig.effort as 'SMALL' | 'MODERATE' | 'SIGNIFICANT' | undefined,
          orgLevel: {
            failingServicesCount: serviceIdsFailingRule.length,
            sampleServices,
          },
        };
      }

      // targetType === 'protocol' (rulepack)
      const rp = config.rulepacks.find((p) => p.id === targetId);
      if (!rp || !spotlightMatchesCandidate(currentSpotlight, { pillarId: rp.pillarId, rulepackId: rp.id })) {
        return reply.status(404).send({ error: 'Not found' });
      }

      const latestScans = await scanQueryService.getLatestScansForSpotlight();
      const serviceIdsFailingProtocol: string[] = [];

      for (const scan of latestScans) {
        const scanData = scan.data as {
          rulepackResults?: Array<{ rulepackId: string; badge?: { baselineMet: boolean } }>;
        } | null;
        const rr = scanData?.rulepackResults?.find((r) => r.rulepackId === targetId);
        if (rr?.badge && !rr.badge.baselineMet) {
          serviceIdsFailingProtocol.push(scan.serviceId);
        }
      }

      const sampleServices = serviceIdsFailingProtocol.slice(0, 5).map((serviceId) => {
        const service = serviceMap.get(serviceId);
        return {
          serviceId,
          serviceName: service?.displayName ?? serviceId,
          flightDeckUrl: `/service/${encodeURIComponent(serviceId)}`,
        };
      });

      const lastEvalTs = toIsoString(
        latestScans.length > 0 ? latestScans[0].createdAt : new Date(),
      );
      const evaluatedPct =
        totalServicesCount > 0 ? Math.round((latestScans.length / totalServicesCount) * 100) : 0;

      const evalCoverageVocab = getCoachingTopicVocabulary('evaluationCoverage');

      return {
        target: { type: 'protocol' as const, id: targetId, title: rp.name },
        conclusion: {
          state: 'org',
          stateLabel: 'Org-wide',
          stateDescription: 'Aggregated view across all evaluated services.',
          summary: `${serviceIdsFailingProtocol.length} services affected`,
        },
        coverage: {
          evaluatedPct,
          lastEvaluatedAt: lastEvalTs,
          label: evalCoverageVocab.label,
          description: evalCoverageVocab.description,
        },
        signals: [],
        versions: { protocolVersion: 'v1' },
        implication: rp.rules[0]?.implication,
        remediation: rp.rules[0]?.remediation,
        orgLevel: {
          failingServicesCount: serviceIdsFailingProtocol.length,
          sampleServices,
        },
      };
    });
  };
}
