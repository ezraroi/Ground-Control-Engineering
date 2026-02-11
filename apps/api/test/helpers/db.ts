// apps/api/test/helpers/db.ts
// Database utilities for tests

import { PrismaClient, Prisma } from '../../src/generated/prisma/client.js';
import { createPrismaClient } from '../../src/db/create-client.js';
import { loadTestEnv } from '../setup/test-env.js';
import { createScan, type ScanFactoryInput } from './factories.js';

let testDb: PrismaClient | null = null;

/**
 * Get the test database client (singleton)
 * Uses the same createPrismaClient factory as production code.
 */
export function getTestDb(): PrismaClient {
  if (!testDb) {
    const { databaseUrl } = loadTestEnv();
    testDb = createPrismaClient({
      connectionString: databaseUrl,
      logLevel: process.env.DEBUG ? 'debug' : undefined,
    });
  }
  return testDb;
}

/**
 * Truncate all tables - reset DB to clean state
 * Order matters: delete children before parents
 */
export async function resetDatabase(db: PrismaClient): Promise<void> {
  await db.$transaction([
    db.serviceState.deleteMany(),
    db.scan.deleteMany(),
    db.service.deleteMany(),
    db.group.deleteMany(),
  ]);
}

/**
 * Disconnect the test database client
 */
export async function disconnectTestDb(): Promise<void> {
  if (testDb) {
    await testDb.$disconnect();
    testDb = null;
  }
}

/**
 * Insert a Scan AND the corresponding ServiceState record.
 *
 * ScanQueryService now reads from ServiceState, so integration tests that
 * exercise any endpoint backed by aggregate queries must create both rows.
 *
 * ServiceState.lastEvaluatedAt is always set to now() so the record
 * passes the 3-day freshness guard regardless of the Scan's createdAt.
 */
export async function insertScanAndState(
  db: PrismaClient,
  input: ScanFactoryInput,
): Promise<{ id: string; serviceId: string }> {
  const scanData = createScan(input);
  const scan = await db.scan.create({ data: scanData });

  const pillarScores = (input.pillarScores ?? { production_health: 80, cloud_native: 70 }) as Record<string, number>;
  const readinessStatus = input.readinessStatus ?? 'PRE_FLIGHT';

  // Allow explicit per-pillar readiness overrides; fall back to uniform derivation
  const pillarReadiness: Record<string, string> = input.pillarReadiness
    ? { ...input.pillarReadiness }
    : Object.fromEntries(Object.keys(pillarScores).map(id => [id, readinessStatus]));

  const stateFields = {
    readinessStatus,
    pillarReadiness: pillarReadiness as unknown as Prisma.InputJsonValue,
    pillarScores: pillarScores as unknown as Prisma.InputJsonValue,
    globalScore: input.globalScore ?? 75,
    signalCoveragePct: 100,
    blockedRulepackIds: [] as unknown as Prisma.InputJsonValue,
    coreCount: input.coreCount ?? 0,
    circuitCount: input.circuitCount ?? 0,
    riskLevel: input.riskLevel ?? 'NOMINAL',
    isClosestWin: input.isClosestWin ?? false,
    failingRequiredCount: input.failingRequiredCount ?? 0,
    lastEvaluatedAt: new Date(),
    latestScanId: scan.id,
    teamId: input.teamIdAtScan ?? '',
    groupId: input.groupIdAtScan ?? null,
  };

  await db.serviceState.upsert({
    where: { serviceId: input.serviceId },
    create: { serviceId: input.serviceId, ...stateFields },
    update: stateFields,
  });

  return scan;
}
