// apps/api/test/integration/health.test.ts
// Health endpoint integration tests

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildTestApp, type TestAppContext } from '../helpers/test-app.js';

describe('Health API', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await buildTestApp();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  describe('GET /health', () => {
    it('returns ok status', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/health',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.status).toBe('ok');
      expect(body.timestamp).toBeDefined();
      expect(new Date(body.timestamp).getTime()).not.toBeNaN();
    });
  });
});
