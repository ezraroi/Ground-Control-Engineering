// apps/api/src/plugins/static-files.ts
// Serve the web app's static files in production (single-container deployment)

import { join, dirname } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Resolved path to web dist — relative to compiled API output */
const WEB_DIST = join(__dirname, '..', '..', '..', '..', 'apps', 'web', 'dist');

export async function registerStaticFiles(fastify: FastifyInstance) {
  if (process.env.NODE_ENV !== 'production') return;
  if (!existsSync(WEB_DIST)) return;

  await fastify.register(fastifyStatic, {
    root: WEB_DIST,
    prefix: '/',
    wildcard: false,
  });

  // SPA fallback — serve index.html for unmatched routes (client-side routing)
  const indexHtml = readFileSync(join(WEB_DIST, 'index.html'), 'utf-8');
  fastify.setNotFoundHandler((_request, reply) => {
    return reply.type('text/html').send(indexHtml);
  });
}
