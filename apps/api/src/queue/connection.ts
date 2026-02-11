// apps/api/src/queue/connection.ts
// Redis connection configuration for BullMQ

import { createLogger } from '../lib/logger.js';

const logger = createLogger('redis');

export interface RedisConnectionOptions {
  host: string;
  port: number;
  maxRetriesPerRequest: null;
}

let connectionOptions: RedisConnectionOptions | null = null;

export function getRedisConnectionOptions(): RedisConnectionOptions {
  if (!connectionOptions) {
    const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);
    
    connectionOptions = {
      host: url.hostname,
      port: parseInt(url.port || '6379', 10),
      maxRetriesPerRequest: null, // Required for BullMQ
    };
    
    logger.info({ host: connectionOptions.host, port: connectionOptions.port }, 'Redis connection configured');
  }
  
  return connectionOptions;
}
