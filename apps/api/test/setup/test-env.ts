// apps/api/test/setup/test-env.ts
// Loads test environment from global setup

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Load test environment variables from global setup
 */
export function loadTestEnv(): { databaseUrl: string; redisHost: string; redisPort: string } {
  const envPath = join(__dirname, '.test-env');
  
  try {
    const content = readFileSync(envPath, 'utf-8');
    const lines = content.split('\n').filter(Boolean);
    const env: Record<string, string> = {};
    
    for (const line of lines) {
      const [key, ...valueParts] = line.split('=');
      env[key] = valueParts.join('=');
    }
    
    return {
      databaseUrl: env.DATABASE_URL,
      redisHost: env.REDIS_HOST,
      redisPort: env.REDIS_PORT,
    };
  } catch {
    throw new Error(
      'Test environment not found. Make sure global setup ran successfully.\n' +
      'Run: npm test (not vitest directly)'
    );
  }
}
