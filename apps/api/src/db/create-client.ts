// apps/api/src/db/create-client.ts
// PrismaClient factory — single point for client creation with Prisma 7 driver adapter.

import { PrismaClient } from './prisma.js';
import { PrismaPg } from '@prisma/adapter-pg';

interface CreateClientOptions {
  connectionString: string;
  logLevel?: string;
}

/**
 * Create a PrismaClient instance with PostgreSQL driver adapter.
 * All PrismaClient instances should be created through this factory.
 */
export function createPrismaClient(options: CreateClientOptions): PrismaClient {
  const adapter = new PrismaPg({ connectionString: options.connectionString });

  return new PrismaClient({
    adapter,
    log: options.logLevel === 'debug'
      ? ['query', 'info', 'warn', 'error']
      : ['error'],
  });
}
