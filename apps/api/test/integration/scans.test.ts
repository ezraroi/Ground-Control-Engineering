// apps/api/test/integration/scans.test.ts
// Scans API integration tests

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { buildTestApp, type TestAppContext } from '../helpers/test-app.js';
import { resetDatabase } from '../helpers/db.js';
import { createTeam, createService } from '../helpers/factories.js';

describe('Scans API', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await buildTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.db);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // ============================================================
  // POST /scans - Fire-and-forget trigger
  // ============================================================
  describe('POST /scans', () => {
    it('triggers a service scan and returns 202', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      const res = await ctx.app.inject({
        method: 'POST',
        url: '/scans',
        payload: { serviceId: service.id },
      });

      expect(res.statusCode).toBe(202);
      expect(res.json()).toMatchObject({ status: 'ACCEPTED' });
    });

    it('triggers a team scan', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });

      const res = await ctx.app.inject({
        method: 'POST',
        url: '/scans',
        payload: { teamId: team.id },
      });

      expect(res.statusCode).toBe(202);
      expect(res.json()).toMatchObject({ status: 'ACCEPTED' });
    });

    it('triggers an org-wide scan (no serviceId or teamId)', async () => {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/scans',
        payload: {},
      });

      expect(res.statusCode).toBe(202);
      expect(res.json()).toMatchObject({ status: 'ACCEPTED' });
    });
  });
});
