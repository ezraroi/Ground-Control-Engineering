// apps/api/test/helpers/test-app.ts
// Build Fastify app instance for testing

import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import {
  serializerCompiler,
  validatorCompiler,
  ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { createPrismaClient } from '../../src/db/create-client.js';
import type { PrismaClient } from '../../src/db/prisma.js';
import { registerRoutes } from '../../src/api/routes.js';
import { loadConfig, type GroundControlConfig } from '../../src/config/loader.js';
import { ServiceDirectory } from '../../src/catalog/directory/service-directory.js';
import { BackstageCatalogClient } from '../../src/catalog/clients/backstage-client.js';
import { CatalogSyncService } from '../../src/catalog/sync/catalog-sync-service.js';
import { CatalogRepository } from '../../src/catalog/repository/catalog-repository.js';
import { CheckRegistry } from '../../src/engine/registries/check-registry.js';
import { registerBuiltinChecks } from '../../src/engine/checks/index.js';
import { ProtocolMetadataResolver } from '../../src/config/protocol-metadata-resolver.js';
import { ScanRepository } from '../../src/db/repositories/scan-repository.js';
import { ScanQueryService } from '../../src/db/queries/scan-query-service.js';
import { MomentumQueryService } from '../../src/db/queries/momentum-query-service.js';
import { loadTestEnv } from '../setup/test-env.js';
import type { AppContext } from '../../src/index.js';

export interface TestAppContext {
  app: FastifyInstance;
  db: PrismaClient;
  config: GroundControlConfig;
  cleanup: () => Promise<void>;
}

/**
 * Build a Fastify instance for testing
 * - Uses test database from testcontainers
 * - Skips catalog sync (tests create their own data)
 * - Disables logging for cleaner test output
 */
export async function buildTestApp(): Promise<TestAppContext> {
  const { databaseUrl, redisHost, redisPort } = loadTestEnv();

  // Set env vars for components that read from process.env
  process.env.DATABASE_URL = databaseUrl;
  process.env.REDIS_HOST = redisHost;
  process.env.REDIS_PORT = redisPort;
  process.env.SKIP_CATALOG_SYNC = 'true';
  process.env.SKIP_WORKER = 'true';

  // Initialize database via factory
  const db = createPrismaClient({
    connectionString: databaseUrl,
    logLevel: process.env.DEBUG ? 'debug' : undefined,
  });
  await db.$connect();

  // Load config (pillars + rulepacks)
  const config = await loadConfig();

  // Initialize catalog layer (no sync, just directory)
  const catalogClient = new BackstageCatalogClient({
    baseUrl: 'http://localhost:7007', // Not used in tests
    token: undefined,
  });
  const catalogRepository = new CatalogRepository(db);
  const catalogSync = new CatalogSyncService(catalogClient, catalogRepository, {
    intervalMs: 0,
    syncOnStartup: false,
    timeoutMs: 5000,
  });
  const serviceDirectory = new ServiceDirectory(db);

  // Initialize check registry (required by Flight Deck V2 endpoints)
  const checkRegistry = new CheckRegistry();
  registerBuiltinChecks(checkRegistry);

  // Build Flight Manual protocol metadata
  const protocolMetadata = new ProtocolMetadataResolver(checkRegistry, config.rulepacks, config.pillars);

  // Initialize repositories and query services
  const scanRepository = new ScanRepository(db);
  const scanQueryService = new ScanQueryService(db);
  const momentumQueryService = new MomentumQueryService(db);

  // Build app context
  const appContext: AppContext = {
    db,
    config,
    catalogClient,
    catalogSync,
    serviceDirectory,
    checkRegistry,
    scanRepository,
    scanQueryService,
    momentumQueryService,
  };

  // Create Fastify instance
  const app = Fastify({
    logger: false, // Quiet for tests
  }).withTypeProvider<ZodTypeProvider>();

  // Set Zod validators
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Register CORS
  await app.register(cors, { origin: true });

  // Decorate with context
  app.decorate('ctx', appContext);

  // Health endpoint (simplified for tests)
  app.get('/health', async () => ({
    status: 'ok' as const,
    timestamp: new Date().toISOString(),
  }));

  // Register API routes
  await registerRoutes(app, config, appContext, protocolMetadata);

  // Ready the app
  await app.ready();

  return {
    app,
    db,
    config,
    cleanup: async () => {
      await app.close();
      await db.$disconnect();
    },
  };
}
