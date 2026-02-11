// apps/api/src/api/controllers/services.ts
// Services API controller

import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AppContext } from '../../index.js';
import type { EvaluationSnapshot } from '../../domain/interfaces/snapshot.js';
import {
  ListServicesQuerySchema,
  ListServicesResponseSchema,
  GetServiceParamsSchema,
  GetServiceResponseSchema,
  GetServiceSnapshotParamsSchema,
  ServiceSnapshotSchema,
  GetServiceHistoryParamsSchema,
  GetServiceHistoryResponseSchema,
  NotFoundResponseSchema,
  GetServiceDeckParamsSchema,
  GetServiceDeckQuerySchema,
  GetServiceDeckResponseSchema,
  GetProtocolDetailParamsSchema,
  GetProtocolDetailResponseSchema,
  GetEvidenceParamsSchema,
  GetEvidenceQuerySchema,
  GetEvidenceResponseSchema,
  // Service-altitude upgrade brief schemas
  UpgradeBriefParamsSchema,
  ServiceUpgradeBriefQuerySchema,
  UpgradeBriefResponseSchema,
} from '../schemas/index.js';
import { FlightDeckAggregator } from '../../view-layer/flight-deck-aggregator.js';
import { getFocusModeConfig } from '../../config/loader.js';
import type { FocusMode, ServiceDeckOptions, EvidenceOptions } from '@ground-control/shared';

/**
 * Services controller factory
 * Uses ServiceDirectory for service metadata (from DB mirror, not Backstage)
 */
export function servicesController(ctx: AppContext): FastifyPluginAsync {
  return async function (fastify: FastifyInstance): Promise<void> {
    const app = fastify.withTypeProvider<ZodTypeProvider>();
    const { serviceDirectory, scanRepository, db, config } = ctx;

    // GET /services - List all services
    app.get('/', {
      schema: {
        tags: ['services'],
        summary: 'List services',
        description: 'Returns a paginated list of services. Supports filtering by team.',
        querystring: ListServicesQuerySchema,
        response: {
          200: ListServicesResponseSchema,
        },
      },
    }, async (request) => {
      const { teamId, lifecycle, limit, offset } = request.query;
      
      const [services, total] = await Promise.all([
        serviceDirectory.listServices({ teamId, lifecycle, limit, offset }),
        serviceDirectory.countServices({ teamId, lifecycle }),
      ]);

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
        pagination: { limit, offset, total },
      };
    });

    // GET /services/:id - Get service details
    app.get('/:id', {
      schema: {
        tags: ['services'],
        summary: 'Get service',
        description: 'Returns details for a specific service by ID.',
        params: GetServiceParamsSchema,
        response: {
          200: GetServiceResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      
      const service = await serviceDirectory.getService(id);
      if (!service) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      return {
        id: service.id,
        displayName: service.displayName,
        ownerTeamId: service.ownerTeamId,
        repoRef: service.repoRef,
        lifecycle: service.lifecycle,
        language: service.language,
        serviceMetadata: service.serviceMetadata,
      };
    });

    // GET /services/:id/snapshot - Get latest evaluation snapshot
    app.get('/:id/snapshot', {
      schema: {
        tags: ['services'],
        summary: 'Get service snapshot',
        description: 'Returns the latest evaluation snapshot for a service.',
        params: GetServiceSnapshotParamsSchema,
        response: {
          200: ServiceSnapshotSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      
      const service = await serviceDirectory.getService(id);
      if (!service) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const latestScan = await scanRepository.getLatestByServiceId(id);

      if (!latestScan) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped Prisma Json column
      return latestScan.data as any;
    });

    // GET /services/:id/history - Get historical scores
    app.get('/:id/history', {
      schema: {
        tags: ['services'],
        summary: 'Get service history',
        description: 'Returns historical scores for a service.',
        params: GetServiceHistoryParamsSchema,
        response: {
          200: GetServiceHistoryResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      
      const service = await serviceDirectory.getService(id);
      if (!service) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const scans = await scanRepository.getHistoryByServiceId(id, 30);

      return {
        history: scans.map(s => ({
          date: s.createdAt.toISOString(),
          globalScore: s.globalScore,
          pillarScores: s.pillarScores as Record<string, number>,
        })),
      };
    });

    // ─────────────────────────────────────────────────────────────────
    // V2 Flight Deck Endpoints
    // ─────────────────────────────────────────────────────────────────

    // Create aggregator instance (with ConfigResolver for view-time config hydration)
    const flightDeckAggregator = new FlightDeckAggregator(
      db,
      config.pillars,
      config.rulepacks,
      ctx.checkRegistry,
      config.configResolver,
      ctx.momentumQueryService,
    );

    // GET /services/:id/deck - Combined Flight Deck BFF endpoint
    app.get('/:id/deck', {
      schema: {
        tags: ['services', 'flight-deck'],
        summary: 'Get service deck',
        description: 'V2: Returns combined Flight Deck data including cockpit, next best upgrade, readiness ladder, and protocols.',
        params: GetServiceDeckParamsSchema,
        querystring: GetServiceDeckQuerySchema,
        response: {
          200: GetServiceDeckResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      const { pillar, focus, timeframe } = request.query;
      
      const service = await serviceDirectory.getService(id);
      if (!service) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      // Look up owner team display name
      const ownerTeam = await serviceDirectory.getTeam(service.ownerTeamId);
      const ownerTeamDisplayName = ownerTeam?.displayName;

      // Fetch latest snapshot
      const latestScan = await scanRepository.getLatestByServiceId(id);

      const snapshot = latestScan?.data as unknown as EvaluationSnapshot | null;
      
      // Look up focus mode config from YAML if focus is specified
      const focusModeConfig = focus
        ? getFocusModeConfig(config.focusModes, focus)
        : undefined;
      
      const options: ServiceDeckOptions & { focusModeConfig?: typeof focusModeConfig } = {
        pillar,
        focus: focus as FocusMode | undefined,
        timeframe,
        focusModeConfig,
      };

      const deck = await flightDeckAggregator.getDeck(
        id,
        { ...service, ownerTeamDisplayName },
        snapshot,
        options,
      );

      return deck;
    });

    // GET /services/:id/protocols/:protocolId - Protocol detail
    app.get('/:id/protocols/:protocolId', {
      schema: {
        tags: ['services', 'flight-deck'],
        summary: 'Get protocol detail',
        description: 'Returns detailed protocol view with all rules.',
        params: GetProtocolDetailParamsSchema,
        response: {
          200: GetProtocolDetailResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id, protocolId } = request.params;
      
      const service = await serviceDirectory.getService(id);
      if (!service) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      // Fetch latest snapshot
      const latestScan = await scanRepository.getLatestByServiceId(id);

      if (!latestScan) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const snapshot = latestScan.data as unknown as EvaluationSnapshot;
      const detail = flightDeckAggregator.getProtocolDetail(snapshot, protocolId);

      if (!detail) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      return detail;
    });

    // GET /services/:id/evidence - Evidence drawer data
    app.get('/:id/evidence', {
      schema: {
        tags: ['services', 'flight-deck'],
        summary: 'Get evidence',
        description: 'Returns evidence data for trust and transparency.',
        params: GetEvidenceParamsSchema,
        querystring: GetEvidenceQuerySchema,
        response: {
          200: GetEvidenceResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id } = request.params;
      const { targetType, targetId, timeframe } = request.query;
      
      const service = await serviceDirectory.getService(id);
      if (!service) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      // Fetch latest snapshot
      const latestScan = await scanRepository.getLatestByServiceId(id);

      if (!latestScan) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const snapshot = latestScan.data as unknown as EvaluationSnapshot;
      const options: EvidenceOptions = {
        targetType,
        targetId,
        timeframe,
      };

      const evidence = flightDeckAggregator.getEvidence(snapshot, options);

      if (!evidence) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      return evidence;
    });

    // ─────────────────────────────────────────────────────────────────
    // Service-altitude upgrade brief
    // ─────────────────────────────────────────────────────────────────

    // GET /services/:id/upgrades/:recommendationKey/brief
    app.get('/:id/upgrades/:recommendationKey/brief', {
      schema: {
        tags: ['services', 'flight-deck'],
        summary: 'Get service-scoped upgrade brief',
        description: 'Returns detailed brief for an upgrade recommendation scoped to a single service.',
        params: GetServiceParamsSchema.merge(UpgradeBriefParamsSchema),
        querystring: ServiceUpgradeBriefQuerySchema,
        response: {
          200: UpgradeBriefResponseSchema,
          404: NotFoundResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { id, recommendationKey } = request.params;
      const { type } = request.query;

      const service = await serviceDirectory.getService(id);
      if (!service) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const latestScan = await scanRepository.getLatestByServiceId(id);
      if (!latestScan) {
        return reply.status(404).send({ error: 'Not found' as const });
      }

      const snapshot = latestScan.data as unknown as EvaluationSnapshot;
      const ownerTeam = await serviceDirectory.getTeam(service.ownerTeamId);

      const brief = flightDeckAggregator.getUpgradeBrief(
        snapshot,
        {
          id: service.id,
          displayName: service.displayName,
          ownerTeamId: service.ownerTeamId,
          ownerTeamDisplayName: ownerTeam?.displayName,
        },
        recommendationKey,
        type,
      );

      if (!brief) {
        reply.code(404);
        throw new Error('Recommendation not found');
      }

      return brief;
    });
  };
}
