// apps/api/src/api/controllers/teams.ts
// Teams API controller

import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AppContext } from '../../index.js';
import {
  ListTeamsResponseSchema,
  GetTeamParamsSchema,
  GetTeamResponseSchema,
  GetTeamServicesParamsSchema,
  GetTeamServicesResponseSchema,
  NotFoundResponseSchema,
  // V2: Team Console schemas
  GetTeamHuddleParamsSchema,
  GetTeamHuddleQuerySchema,
  GetTeamHuddleResponseSchema,
  GetTeamUpgradesParamsSchema,
  TeamUpgradesQuerySchema,
  GetTeamUpgradesResponseSchema,
  GetTeamServicesTableParamsSchema,
  TeamServicesTableQuerySchema,
  GetTeamServicesTableResponseSchema,
  GetTeamVitalityParamsSchema,
  GetTeamVitalityQuerySchema,
  GetTeamVitalityResponseSchema,
  // Closest Wins schemas
  GetClosestWinsParamsSchema,
  GetClosestWinsQuerySchema,
  GetClosestWinsResponseSchema,
  // Upgrade brief schemas (team altitude)
  UpgradeBriefParamsSchema,
  TeamUpgradeBriefQuerySchema,
  UpgradeBriefResponseSchema,
  TeamUpgradeServicesQuerySchema,
  UpgradeServicesResponseSchema,
  // Vitality brief schemas (team altitude)
  VitalityBriefParamsSchema,
  VitalityBriefResponseSchema,
} from '../schemas/index.js';
import { TeamConsoleAggregator } from '../../view-layer/team-console-aggregator.js';
import { ReadinessAggregator } from '../../view-layer/readiness-aggregator.js';
import { getActiveSpotlight } from '../../config/loader.js';

/**
 * Teams controller factory
 * Uses ServiceDirectory for team/service metadata
 * V2: Adds Squad Console endpoints (huddle, upgrades, services-table, vitality)
 */
export function teamsController(ctx: AppContext): FastifyPluginAsync {
  return async function (fastify: FastifyInstance): Promise<void> {
    const app = fastify.withTypeProvider<ZodTypeProvider>();
    const { serviceDirectory, db, config, scanQueryService, momentumQueryService } = ctx;

    // Get active spotlight from config (for recommendation decoration)
    const activeSpotlight = getActiveSpotlight(config);

    // Create TeamConsoleAggregator instance (with query services for clean DB access)
    const teamConsoleAggregator = new TeamConsoleAggregator(
      db,
      config.pillars,
      config.rulepacks,
      config.configResolver,
      activeSpotlight,
      scanQueryService,
      momentumQueryService,
    );

    // ReadinessAggregator for team-scoped upgrade briefs, services, and vitality briefs
    const readinessAggregator = new ReadinessAggregator(
      db,
      config.pillars,
      config.rulepacks,
      config.configResolver,
      activeSpotlight,
      scanQueryService,
      momentumQueryService,
    );

    // GET /teams - List all teams
    app.get('/', {
      schema: {
        tags: ['teams'],
        summary: 'List teams',
        description: 'Returns all teams in the organization.',
        response: {
          200: ListTeamsResponseSchema,
        },
      },
    }, async () => {
      const teams = await serviceDirectory.listTeams();
      return {
        data: teams.map(t => ({
          id: t.id,
          displayName: t.displayName,
        })),
      };
    });

    // GET /teams/:id - Get team details
    app.get('/:id', {
      schema: {
        tags: ['teams'],
        summary: 'Get team',
        description: 'Returns details for a specific team by ID.',
        params: GetTeamParamsSchema,
        response: {
          200: GetTeamResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      
      const team = await serviceDirectory.getTeam(id);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      return {
        id: team.id,
        displayName: team.displayName,
      };
    });

    // GET /teams/:id/services - List services for a team
    app.get('/:id/services', {
      schema: {
        tags: ['teams'],
        summary: 'List team services',
        description: 'Returns all services owned by a specific team.',
        params: GetTeamServicesParamsSchema,
        response: {
          200: GetTeamServicesResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      
      const team = await serviceDirectory.getTeam(id);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const services = await serviceDirectory.getServicesByTeam(id);
      return {
        data: services.map(s => ({
          id: s.id,
          displayName: s.displayName,
          ownerTeamId: s.ownerTeamId,
          repoRef: s.repoRef,
          lifecycle: s.lifecycle,
          language: s.language,
          serviceMetadata: s.serviceMetadata,
        })),
      };
    });

    // ─────────────────────────────────────────────────────────────────
    // V2: Squad Console Endpoints
    // ─────────────────────────────────────────────────────────────────

    // GET /teams/:id/huddle - Team Huddle data for orientation panel
    app.get('/:id/huddle', {
      schema: {
        tags: ['teams'],
        summary: 'Get team huddle',
        description: 'Returns team huddle data: readiness spine, closest wins, top blocker, trajectory.',
        params: GetTeamHuddleParamsSchema,
        querystring: GetTeamHuddleQuerySchema,
        response: {
          200: GetTeamHuddleResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      const { timeWindow } = request.query;
      
      const [team, totalServices, activeServiceIdList] = await Promise.all([
        serviceDirectory.getTeam(id),
        serviceDirectory.countServices({ teamId: id }),
        serviceDirectory.getAllServiceIds(),
      ]);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const activeServiceIds = new Set(activeServiceIdList);
      const huddle = await teamConsoleAggregator.getHuddle(id, team.displayName, totalServices, timeWindow, activeServiceIds);
      return huddle;
    });

    // GET /teams/:id/recommendations - Team upgrade recommendations
    app.get('/:id/recommendations', {
      schema: {
        tags: ['teams'],
        summary: 'Get team recommendations',
        description: 'Returns curated upgrade recommendations for the team (3-5 items).',
        params: GetTeamUpgradesParamsSchema,
        querystring: TeamUpgradesQuerySchema,
        response: {
          200: GetTeamUpgradesResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      const { pillar, focusMode, max } = request.query;
      
      const [team, activeServiceIdList] = await Promise.all([
        serviceDirectory.getTeam(id),
        serviceDirectory.getAllServiceIds(),
      ]);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const activeServiceIds = new Set(activeServiceIdList);
      const recommendations = await teamConsoleAggregator.getUpgrades(id, {
        pillar,
        focusMode,
        max,
      }, activeServiceIds);

      return { recommendations };
    });

    // GET /teams/:id/services-table - Enriched services table data
    app.get('/:id/services-table', {
      schema: {
        tags: ['teams'],
        summary: 'Get team services table',
        description: 'Returns enriched service rows for the services table with mastery state, closest win, top upgrade, vitality.',
        params: GetTeamServicesTableParamsSchema,
        querystring: TeamServicesTableQuerySchema,
        response: {
          200: GetTeamServicesTableResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      const { segment, search, sortBy, sortDir } = request.query;
      
      const [team, activeServiceIdList] = await Promise.all([
        serviceDirectory.getTeam(id),
        serviceDirectory.getAllServiceIds(),
      ]);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const activeServiceIds = new Set(activeServiceIdList);
      const services = await teamConsoleAggregator.getServicesTable(id, {
        segment,
        search,
        sortBy,
        sortDir,
      }, activeServiceIds);

      return { services };
    });

    // GET /teams/:id/vitality - Team vitality data (Circuits and Momentum)
    app.get('/:id/vitality', {
      schema: {
        tags: ['teams'],
        summary: 'Get team vitality',
        description: 'Returns team vitality data: circuits (nominal/degrading/down), momentum, trajectory.',
        params: GetTeamVitalityParamsSchema,
        querystring: GetTeamVitalityQuerySchema,
        response: {
          200: GetTeamVitalityResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      
      const [team, activeServiceIdList] = await Promise.all([
        serviceDirectory.getTeam(id),
        serviceDirectory.getAllServiceIds(),
      ]);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const activeServiceIds = new Set(activeServiceIdList);
      const vitality = await teamConsoleAggregator.getVitality(id, activeServiceIds);
      return vitality;
    });

    // GET /teams/:id/closest-wins - Services 1 step away from FLIGHT_READY
    app.get('/:id/closest-wins', {
      schema: {
        tags: ['teams'],
        summary: 'Get closest wins services',
        description: 'Returns services that are exactly 1 step away from FLIGHT_READY (closest wins).',
        params: GetClosestWinsParamsSchema,
        querystring: GetClosestWinsQuerySchema,
        response: {
          200: GetClosestWinsResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      const { limit, offset, q } = request.query;
      
      const [team, activeServiceIdList] = await Promise.all([
        serviceDirectory.getTeam(id),
        serviceDirectory.getAllServiceIds(),
      ]);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const activeServiceIds = new Set(activeServiceIdList);
      const result = await teamConsoleAggregator.getClosestWinsServices(
        id,
        team.displayName,
        { limit, offset, q },
        activeServiceIds,
      );
      return result;
    });

    // ─────────────────────────────────────────────────────────────────
    // Team-altitude upgrade brief and vitality brief endpoints
    // ─────────────────────────────────────────────────────────────────

    // GET /teams/:id/upgrades/:recommendationKey/brief
    app.get('/:id/upgrades/:recommendationKey/brief', {
      schema: {
        tags: ['teams'],
        summary: 'Get team-scoped upgrade brief',
        description: 'Returns detailed brief for an upgrade recommendation scoped to a specific team.',
        params: GetTeamUpgradesParamsSchema.merge(UpgradeBriefParamsSchema),
        querystring: TeamUpgradeBriefQuerySchema,
        response: {
          200: UpgradeBriefResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id, recommendationKey } = request.params;
      const { type } = request.query;

      const [team, activeServiceIdList] = await Promise.all([
        serviceDirectory.getTeam(id),
        serviceDirectory.getAllServiceIds(),
      ]);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const activeServiceIds = new Set(activeServiceIdList);
      const brief = await readinessAggregator.getUpgradeBrief(recommendationKey, { teamId: id, type, activeServiceIds });

      if (!brief) {
        reply.code(404);
        throw new Error('Recommendation not found');
      }

      return brief;
    });

    // GET /teams/:id/upgrades/:recommendationKey/services
    app.get('/:id/upgrades/:recommendationKey/services', {
      schema: {
        tags: ['teams'],
        summary: 'Get team-scoped affected services for upgrade',
        description: 'Returns paginated list of services affected by this upgrade, scoped to a specific team.',
        params: GetTeamUpgradesParamsSchema.merge(UpgradeBriefParamsSchema),
        querystring: TeamUpgradeServicesQuerySchema,
        response: {
          200: UpgradeServicesResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id, recommendationKey } = request.params;
      const { limit, offset, q, type } = request.query;

      const [team, activeServiceIdList] = await Promise.all([
        serviceDirectory.getTeam(id),
        serviceDirectory.getAllServiceIds(),
      ]);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const activeServiceIds = new Set(activeServiceIdList);
      const result = await readinessAggregator.getUpgradeServices(recommendationKey, {
        limit, offset, q, teamId: id, type, activeServiceIds,
      });

      if (!result) {
        reply.code(404);
        throw new Error('Recommendation not found');
      }

      return result;
    });

    // GET /teams/:id/vitality/:state/brief
    app.get('/:id/vitality/:state/brief', {
      schema: {
        tags: ['teams'],
        summary: 'Get team-scoped vitality brief',
        description: 'Returns services with circuits in the requested state, scoped to a specific team.',
        params: GetTeamVitalityParamsSchema.merge(VitalityBriefParamsSchema),
        response: {
          200: VitalityBriefResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id, state } = request.params;

      const [team, activeServiceIdList] = await Promise.all([
        serviceDirectory.getTeam(id),
        serviceDirectory.getAllServiceIds(),
      ]);
      if (!team) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const activeServiceIds = new Set(activeServiceIdList);
      const brief = await readinessAggregator.getVitalityBrief(state, { teamId: id, activeServiceIds });
      return brief;
    });
  };
}
