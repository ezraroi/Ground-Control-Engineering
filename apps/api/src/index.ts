// apps/api/src/index.ts
// Ground Control API Entry Point

// Load environment variables first (before any other imports that might use them)
import 'dotenv/config';

// Initialize OpenTelemetry metrics (must be early, before other imports use meter)
import { shutdownMetrics } from './lib/instrumentation.js';
import {
  httpRequestDuration,
  httpActiveRequests,
  normalizeRoute,
} from './lib/metrics.js';

import Fastify from 'fastify';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  serializerCompiler,
  validatorCompiler,
  jsonSchemaTransform,
  ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { createPrismaClient } from './db/create-client.js';
import type { PrismaClient } from './db/prisma.js';
import { ScanRepository } from './db/repositories/scan-repository.js';
import { ScanQueryService } from './db/queries/scan-query-service.js';
import { MomentumQueryService } from './db/queries/momentum-query-service.js';
import { registerRoutes } from './api/routes.js';
import { loadConfig } from './config/loader.js';
import { createLogger } from './lib/logger.js';
import { HealthResponseSchema } from './api/schemas/common.js';
import {
  BackstageCatalogClient,
  CatalogRepository,
  CatalogSyncService,
  ServiceDirectory,
} from './catalog/index.js';
import { startScanWorker, stopScanWorker } from './queue/worker.js';
import { startScheduler, stopScheduler } from './queue/scheduler.js';
import { CheckRegistry } from './engine/registries/check-registry.js';
import { registerStaticFiles } from './plugins/static-files.js';
import { registerBuiltinChecks } from './engine/checks/index.js';

const logger = createLogger('server');

/**
 * Application context - shared dependencies for routes and services
 */
export interface AppContext {
  db: PrismaClient;
  config: Awaited<ReturnType<typeof loadConfig>>;
  catalogClient: BackstageCatalogClient;
  catalogSync: CatalogSyncService;
  serviceDirectory: ServiceDirectory;
  checkRegistry: CheckRegistry;
  scanRepository: ScanRepository;
  scanQueryService: ScanQueryService;
  momentumQueryService: MomentumQueryService;
}

async function main() {
  const config = await loadConfig();

  // ─────────────────────────────────────────────────────────────────
  // Initialize Database
  // ─────────────────────────────────────────────────────────────────
  if (!process.env.DATABASE_URL) {
    logger.error('DATABASE_URL is not set');
    process.exit(1);
  }

  const db = createPrismaClient({
    connectionString: process.env.DATABASE_URL,
    logLevel: process.env.LOG_LEVEL,
  });

  // Force a real connection to verify credentials and reachability
  try {
    await db.$queryRaw`SELECT 1`;
    logger.info('Database connected');
  } catch (err) {
    logger.error(err, 'Failed to connect to database');
    process.exit(1);
  }

  // ─────────────────────────────────────────────────────────────────
  // Initialize Catalog Layer
  // ─────────────────────────────────────────────────────────────────
  const catalogClient = new BackstageCatalogClient({
    baseUrl: process.env.BACKSTAGE_URL ?? 'https://platform.appsflyer.engineering',
    token: process.env.BACKSTAGE_TOKEN,
  });

  const catalogRepository = new CatalogRepository(db);

  const catalogSync = new CatalogSyncService(catalogClient, catalogRepository, {
    intervalMs: parseInt(process.env.CATALOG_SYNC_INTERVAL_MS ?? '3600000', 10), // 60 min default
    syncOnStartup: process.env.CATALOG_SYNC_ON_STARTUP !== 'false',
    timeoutMs: parseInt(process.env.CATALOG_SYNC_TIMEOUT_MS ?? '300000', 10), // 5 min default
  });

  const serviceDirectory = new ServiceDirectory(db);

  // Start catalog sync (unless disabled for local development)
  if (process.env.SKIP_CATALOG_SYNC !== 'true') {
    await catalogSync.start();
    logger.info('Catalog sync service started');
  } else {
    logger.warn('Catalog sync skipped (SKIP_CATALOG_SYNC=true)');
  }

  // ─────────────────────────────────────────────────────────────────
  // Initialize Check Registry (for check name lookups in views)
  // ─────────────────────────────────────────────────────────────────
  const checkRegistry = new CheckRegistry();
  registerBuiltinChecks(checkRegistry);
  logger.info({ checks: checkRegistry.getIds() }, 'Check registry initialized');

  // ─────────────────────────────────────────────────────────────────
  // Build Flight Manual protocol metadata (static, resolved once)
  // ─────────────────────────────────────────────────────────────────
  const { ProtocolMetadataResolver } = await import('./config/protocol-metadata-resolver.js');
  const protocolMetadata = new ProtocolMetadataResolver(checkRegistry, config.rulepacks, config.pillars);

  // ─────────────────────────────────────────────────────────────────
  // Initialize Repositories & Query Services
  // ─────────────────────────────────────────────────────────────────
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

  // ─────────────────────────────────────────────────────────────────
  // Start Scan Worker (BullMQ consumer)
  // ─────────────────────────────────────────────────────────────────
  if (process.env.SKIP_WORKER !== 'true') {
    startScanWorker({
      db,
      config,
      serviceDirectory,
      scanRepository,
    });
    logger.info('Scan worker started');
  } else {
    logger.warn('Scan worker skipped (SKIP_WORKER=true)');
  }

  // ─────────────────────────────────────────────────────────────────
  // Start Scheduler (BullMQ repeatable jobs for scheduled scans)
  // ─────────────────────────────────────────────────────────────────
  if (process.env.ENABLE_SCHEDULER === 'true') {
    await startScheduler({
      enabled: true,
      cronExpression: process.env.SCAN_CRON ?? '0 6,18 * * *', // Default: 6 AM and 6 PM UTC
    });
    logger.info('Scheduler started');
  } else {
    logger.warn('Scheduler skipped (SKIP_SCHEDULER=true)');
  }

  // ─────────────────────────────────────────────────────────────────
  // Initialize Fastify
  // ─────────────────────────────────────────────────────────────────
  const fastify = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
    },
  }).withTypeProvider<ZodTypeProvider>();

  // Decorate fastify with app context for access in routes
  fastify.decorate('ctx', appContext);

  // Set Zod validators
  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);

  // Register plugins
  await fastify.register(cors, {
    origin: true, // TODO: Configure for production
  });

  // Register Swagger (OpenAPI)
  await fastify.register(swagger, {
    openapi: {
      info: {
        title: 'Ground Control API',
        description: 'Gamified engineering excellence platform API',
        version: '0.1.0',
      },
      servers: [
        {
          url: `http://localhost:${process.env.API_PORT ?? 3001}`,
          description: 'Local development',
        },
      ],
      tags: [
        { name: 'health', description: 'Health check endpoints' },
        { name: 'services', description: 'Service management and evaluation' },
        { name: 'teams', description: 'Team management' },
        { name: 'scans', description: 'Evaluation triggers (async)' },
        { name: 'mission-map', description: 'Team readiness and org aggregations' },
        { name: 'config', description: 'Configuration metadata' },
      ],
    },
    transform: jsonSchemaTransform,
  });

  // Register Swagger UI
  await fastify.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
    },
  });

  // ─────────────────────────────────────────────────────────────────
  // HTTP Metrics Hooks (OpenTelemetry)
  // ─────────────────────────────────────────────────────────────────
  fastify.addHook('onRequest', (request, _reply, done) => {
    httpActiveRequests.add(1);
    request.metricsStartTime = Date.now();
    done();
  });

  fastify.addHook('onResponse', (request, reply, done) => {
    httpActiveRequests.add(-1);
    const duration = Date.now() - (request.metricsStartTime ?? Date.now());
    const route = normalizeRoute(request.routeOptions?.url ?? request.url);
    
    httpRequestDuration.record(duration, {
      route,
      method: request.method,
      status_code: String(reply.statusCode),
    });
    done();
  });

  // Health check (includes catalog sync status)
  fastify.get('/health', {
    schema: {
      tags: ['health'],
      summary: 'Health check',
      description: 'Returns API health status',
      response: {
        200: HealthResponseSchema,
      },
    },
  }, async () => {
    const catalogHealth = catalogSync.getHealth();
    return {
      status: 'ok' as const,
      timestamp: new Date().toISOString(),
      catalog: catalogHealth,
    };
  });

  // Register routes under /api prefix (matches frontend API_BASE = '/api')
  await fastify.register(async (instance) => {
    await registerRoutes(instance, config, appContext, protocolMetadata);
  }, { prefix: '/api' });

  // Serve web app static files in production (single-container deployment)
  await registerStaticFiles(fastify);

  // ─────────────────────────────────────────────────────────────────
  // Graceful Shutdown
  // ─────────────────────────────────────────────────────────────────
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);

    // Stop accepting new requests
    await fastify.close();
    logger.info('HTTP server closed');

    // Stop scheduler
    await stopScheduler();
    logger.info('Scheduler stopped');

    // Stop scan worker
    await stopScanWorker();
    logger.info('Scan worker stopped');

    // Stop catalog sync
    catalogSync.stop();
    logger.info('Catalog sync stopped');

    // Disconnect from database
    await db.$disconnect();
    logger.info('Database disconnected');

    // Shutdown metrics
    await shutdownMetrics();
    logger.info('Metrics shutdown');

    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // ─────────────────────────────────────────────────────────────────
  // Start Server
  // ─────────────────────────────────────────────────────────────────
  const port = parseInt(process.env.API_PORT ?? '3001', 10);
  const host = process.env.API_HOST ?? '0.0.0.0';

  try {
    await fastify.listen({ port, host });
    logger.info(`Ground Control API running at http://${host}:${port}`);
    logger.info(`Swagger UI available at http://${host}:${port}/docs`);
  } catch (err) {
    logger.error(err, 'Failed to start server');
    process.exit(1);
  }
}

main();

// ─────────────────────────────────────────────────────────────────
// Type augmentation for Fastify
// ─────────────────────────────────────────────────────────────────
declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
  }
  interface FastifyRequest {
    metricsStartTime?: number;
  }
}
