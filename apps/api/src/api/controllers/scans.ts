// apps/api/src/api/controllers/scans.ts
// Scans API controller - fire-and-forget fan-out trigger for evaluations

import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AppContext } from '../../index.js';
import {
  TriggerScanBodySchema,
  TriggerScanResponseSchema,
} from '../schemas/index.js';
import { enqueueBulkServiceScans } from '../../queue/producer.js';

/**
 * Scans controller factory
 * Resolves target services and fans out individual BullMQ jobs per service.
 */
export function scansController(ctx: AppContext): FastifyPluginAsync {
  return async function (fastify: FastifyInstance): Promise<void> {
    const app = fastify.withTypeProvider<ZodTypeProvider>();

    // POST /scans - Trigger a new evaluation
    app.post('/', {
      schema: {
        tags: ['scans'],
        summary: 'Trigger scan',
        description: 'Resolves target services and enqueues one evaluation job per service. Returns immediately.',
        body: TriggerScanBodySchema,
        response: {
          202: TriggerScanResponseSchema,
        },
      },
    }, async (request, reply) => {
      const { serviceId, teamId } = request.body;
      const { serviceDirectory } = ctx;

      let serviceIds: string[];

      if (serviceId) {
        serviceIds = [serviceId];
      } else if (teamId) {
        const services = await serviceDirectory.getServicesByTeam(teamId);
        serviceIds = services.map(s => s.id);
      } else {
        const services = await serviceDirectory.listServices({ limit: 10000 });
        serviceIds = services.map(s => s.id);
      }

      await enqueueBulkServiceScans(serviceIds);

      return reply.status(202).send({
        status: 'ACCEPTED' as const,
      });
    });
  };
}
