// apps/api/test/setup/global-setup.ts
// Testcontainers global setup - starts Postgres and Redis before all tests

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { execSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ECR mirror prefix — avoids DockerHub rate limits in CI
const ECR_MIRROR = '092574054921.dkr.ecr.eu-west-1.amazonaws.com/remote/dockerhub/library';
const ciImage = (name: string) => (process.env.CI ? `${ECR_MIRROR}/${name}` : name);

// Store container refs for teardown
let postgresContainer: StartedPostgreSqlContainer;
let redisContainer: StartedRedisContainer;

export async function setup() {
  console.log('\n🚀 Starting test containers...\n');

  // Start PostgreSQL container
  console.log('  📦 Starting PostgreSQL...');
  postgresContainer = await new PostgreSqlContainer(ciImage('postgres:16-alpine'))
    .withDatabase('groundcontrol_test')
    .withUsername('test')
    .withPassword('test')
    .start();

  const databaseUrl = postgresContainer.getConnectionUri();
  console.log(`  ✅ PostgreSQL ready at ${postgresContainer.getHost()}:${postgresContainer.getPort()}`);

  // Start Redis container
  console.log('  📦 Starting Redis...');
  redisContainer = await new RedisContainer(ciImage('redis:7-alpine')).start();
  
  const redisHost = redisContainer.getHost();
  const redisPort = redisContainer.getPort();
  console.log(`  ✅ Redis ready at ${redisHost}:${redisPort}`);

  // Write env file for tests to read
  const envContent = `DATABASE_URL=${databaseUrl}\nREDIS_HOST=${redisHost}\nREDIS_PORT=${redisPort}\n`;
  const envPath = join(__dirname, '.test-env');
  mkdirSync(dirname(envPath), { recursive: true });
  writeFileSync(envPath, envContent);

  // Run Prisma migrations
  console.log('  🔄 Running Prisma migrations...');
  try {
    execSync('npx prisma migrate deploy', {
      cwd: join(__dirname, '../..'),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    });
    console.log('  ✅ Database schema ready');
  } catch (error) {
    console.error('  ❌ Migration failed:', error);
    throw error;
  }

  console.log('\n✨ Test environment ready!\n');
}

export async function teardown() {
  console.log('\n🧹 Stopping test containers...');
  
  if (redisContainer) {
    await redisContainer.stop();
    console.log('  ✅ Redis stopped');
  }
  
  if (postgresContainer) {
    await postgresContainer.stop();
    console.log('  ✅ PostgreSQL stopped');
  }
  
  console.log('✨ Cleanup complete!\n');
}
