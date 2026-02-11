// apps/api/src/db/prisma.ts
// Barrel re-export for Prisma client types and classes.
// All source files import Prisma from here — single point of change for Prisma upgrades.

export { PrismaClient, Prisma } from '../generated/prisma/client.js';
export type { Group, Service, Scan } from '../generated/prisma/client.js';
