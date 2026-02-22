// apps/api/src/queue/connection.ts
// Redis connection configuration for BullMQ

import { createLogger } from '../lib/logger.js';

const logger = createLogger('redis');

export interface RedisConnectionOptions {
  host: string;
  port: number;
  password?: string;
  tls?: Record<string, unknown>;
  maxRetriesPerRequest: null;
}

let connectionOptions: RedisConnectionOptions | null = null;

export function getRedisConnectionOptions(): RedisConnectionOptions {
  if (!connectionOptions) {
    const host = process.env.REDIS_HOST ?? 'localhost';
    const port = parseInt(process.env.REDIS_PORT ?? '6379', 10);
    const password = process.env.REDIS_AUTH_TOKEN;
    const useTls = process.env.REDIS_TLS === 'true';

    connectionOptions = {
      host,
      port,
      ...(password && { password }),
      ...(useTls && { tls: {} }),
      maxRetriesPerRequest: null, // Required for BullMQ
    };

    logger.info(
      { host, port, tls: useTls },
      'Redis connection configured',
    );
  }

  return connectionOptions;
}
