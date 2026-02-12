// apps/api/src/api/routes.ts
// API route registration

import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { GroundControlConfig } from '../config/loader.js';
import type { ProtocolMetadataResolver } from '../config/protocol-metadata-resolver.js';
import type { AppContext } from '../index.js';
import { servicesController } from './controllers/services.js';
import { teamsController } from './controllers/teams.js';
import { scansController } from './controllers/scans.js';
import { orgController } from './controllers/org.js';
import { configController } from './controllers/config.js';

export async function registerRoutes(
  fastify: FastifyInstance,
  config: GroundControlConfig,
  ctx: AppContext,
  protocolMetadata: ProtocolMetadataResolver,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  // Org-level endpoints (readiness, recommendations, briefs, spotlight, evidence)
  await app.register(orgController(ctx), { prefix: '/org' });

  // Team-level endpoints (huddle, recommendations, briefs, vitality, services-table, closest-wins)
  await app.register(teamsController(ctx), { prefix: '/teams' });

  // Service-level endpoints (deck, protocols, evidence, recommendations, briefs, history, snapshot)
  await app.register(servicesController(ctx), { prefix: '/services' });

  // Scans endpoints (async trigger)
  await app.register(scansController(ctx), { prefix: '/scans' });

  // Config metadata endpoints (includes Flight Manual protocol tree)
  await app.register(configController({ config, protocolMetadata }), { prefix: '/config' });
}
