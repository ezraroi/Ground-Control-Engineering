// apps/api/prisma.config.ts
// Prisma CLI configuration (Prisma 7+)

import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    // process.env over Prisma's env() — generate never connects, so a missing URL is fine
    url: process.env.DATABASE_URL ?? '',
  },
});
