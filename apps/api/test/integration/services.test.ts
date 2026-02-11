// apps/api/test/integration/services.test.ts
// Services API integration tests

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { buildTestApp, type TestAppContext } from '../helpers/test-app.js';
import { resetDatabase, insertScanAndState } from '../helpers/db.js';
import { createTeam, createService } from '../helpers/factories.js';

// URL-encode IDs that contain special characters (colons, slashes)
const encodeId = (id: string) => encodeURIComponent(id);

describe('Services API', () => {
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
  // GET /services
  // ============================================================
  describe('GET /services', () => {
    it('returns empty list when no services exist', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/services',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.data).toEqual([]);
      expect(body.pagination).toMatchObject({
        limit: 20,
        offset: 0,
        total: 0,
      });
    });

    it('returns services with pagination metadata', async () => {
      // Arrange
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.createMany({
        data: [
          createService({ ownerTeamId: team.id }),
          createService({ ownerTeamId: team.id }),
          createService({ ownerTeamId: team.id }),
        ],
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/services?limit=2&offset=0',
      });

      // Assert
      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.data).toHaveLength(2);
      expect(body.pagination).toMatchObject({
        limit: 2,
        offset: 0,
        total: 3,
      });
    });

    it('filters by teamId', async () => {
      // Arrange
      const team1 = await ctx.db.group.create({ data: createTeam() });
      const team2 = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({ 
        data: createService({ ownerTeamId: team1.id, id: 'team1-svc', displayName: 'Team 1 Service' }),
      });
      await ctx.db.service.create({ 
        data: createService({ ownerTeamId: team2.id, id: 'team2-svc', displayName: 'Team 2 Service' }),
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services?teamId=${team1.id}`,
      });

      // Assert
      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.data).toHaveLength(1);
      expect(body.data[0].displayName).toBe('Team 1 Service');
    });

    it('filters by lifecycle', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, lifecycle: 'production' }),
      });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, lifecycle: 'experimental' }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/services?lifecycle=production',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toHaveLength(1);
    });

    it('excludes inactive services', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, isActive: true }),
      });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, isActive: false }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/services',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toHaveLength(1);
    });

    it('returns service with correct shape', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({
        data: createService({
          ownerTeamId: team.id,
          id: 'my-service',
          displayName: 'My Service',
          repoRef: 'repository:default/my-repo',
          lifecycle: 'production',
          language: 'TypeScript',
        }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/services',
      });

      const service = res.json().data[0];
      expect(service).toMatchObject({
        id: 'my-service',
        displayName: 'My Service',
        ownerTeamId: team.id,
        repoRef: 'repository:default/my-repo',
        lifecycle: 'production',
        language: 'TypeScript',
      });
    });
  });

  // ============================================================
  // GET /services/:id
  // ============================================================
  describe('GET /services/:id', () => {
    it('returns 404 for non-existent service', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId('does-not-exist')}`,
      });

      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ error: 'Not found' });
    });

    it('returns 404 for inactive service', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, isActive: false }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns service details', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({
          ownerTeamId: team.id,
          id: 'my-service',
          displayName: 'My Service',
        }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}`,
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        id: 'my-service',
        displayName: 'My Service',
        ownerTeamId: team.id,
      });
    });
  });

  // ============================================================
  // GET /services/:id/snapshot
  // ============================================================
  describe('GET /services/:id/snapshot', () => {
    it('returns 404 for non-existent service', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId('does-not-exist')}/snapshot`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns 404 when service has no scans', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/snapshot`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns latest snapshot', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      // Create older scan
      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        globalScore: 50,
        createdAt: new Date('2024-01-01'),
      });

      // Create newer scan
      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        globalScore: 80,
        createdAt: new Date('2024-01-02'),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/snapshot`,
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.serviceId).toBe(service.id);
      expect(body).toHaveProperty('timestamp');
      expect(body).toHaveProperty('scoringPolicyVersion');
      expect(body).toHaveProperty('pillarScores');
      expect(body).toHaveProperty('pillarReadiness');
    });
  });

  // ============================================================
  // GET /services/:id/history
  // ============================================================
  describe('GET /services/:id/history', () => {
    it('returns 404 for non-existent service', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId('does-not-exist')}/history`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns empty history when no scans exist', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/history`,
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().history).toEqual([]);
    });

    it('returns history entries in descending order', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        globalScore: 50,
        createdAt: new Date('2024-01-01'),
      });
      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        globalScore: 80,
        createdAt: new Date('2024-01-02'),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/history`,
      });

      expect(res.statusCode).toBe(200);
      
      const history = res.json().history;
      expect(history).toHaveLength(2);
      expect(history[0].globalScore).toBe(80); // Most recent first
      expect(history[1].globalScore).toBe(50);
    });

    it('returns history entry with correct shape', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        globalScore: 75,
        pillarScores: { 'pillar-1': 80, 'pillar-2': 70 },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/history`,
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().history[0];
      expect(entry).toHaveProperty('date');
      expect(entry.globalScore).toBe(75);
      expect(entry.pillarScores).toEqual({ 'pillar-1': 80, 'pillar-2': 70 });
    });
  });

  // ============================================================
  // GET /services/:id/deck — Celebration field
  // ============================================================
  describe('GET /services/:id/deck - celebration', () => {
    /**
     * Build a full EvaluationSnapshot-shaped data object for the deck endpoint.
     * The Flight Deck aggregator reads the raw snapshot from scan.data (unlike
     * team vitality which reads from ServiceState), so all top-level fields
     * must be present.
     */
    function buildSnapshotData(
      serviceId: string,
      readinessStatus: string,
      rulepackResults: unknown[],
    ) {
      return {
        serviceId,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 1,
          totalRuleCount: 1,
          blockedRuleCount: 0,
          notApplicableRuleCount: 0,
        },
        pillarScores: { production_health: 80 },
        pillarReadiness: { production_health: readinessStatus },
        rulepackResults,
        contextErrors: {},
      };
    }

    it('returns earned_celebration when all circuits nominal and flight ready', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, id: 'healthy-svc', displayName: 'Healthy Service' }),
      });

      // NOMINAL circuit + FLIGHT_READY → earned_celebration (Tier C)
      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
        data: buildSnapshotData(service.id, 'FLIGHT_READY', [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          checks: [],
          badge: {
            achievementType: 'CIRCUIT',
            badgeLevel: 'PASS',
            baselineMet: true,
            lastPassedAt: new Date().toISOString(),
          },
        }]),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/deck?timeframe=7d`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.cockpit.celebration).toBeDefined();
      expect(body.cockpit.celebration.tier).toBe('earned_celebration');
      expect(typeof body.cockpit.celebration.text).toBe('string');
      expect(typeof body.cockpit.celebration.subtitle).toBe('string');
    });

    it('returns crew_encouragement when all circuits nominal but not flight ready', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, id: 'preflight-svc', displayName: 'Pre-flight Service' }),
      });

      // NOMINAL circuit + PRE_FLIGHT → crew_encouragement (Tier B)
      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: buildSnapshotData(service.id, 'PRE_FLIGHT', [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          checks: [],
          badge: {
            achievementType: 'CIRCUIT',
            badgeLevel: 'PASS',
            baselineMet: true,
            lastPassedAt: new Date().toISOString(),
          },
        }]),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/deck?timeframe=7d`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.cockpit.celebration).toBeDefined();
      expect(body.cockpit.celebration.tier).toBe('crew_encouragement');
      expect(typeof body.cockpit.celebration.text).toBe('string');
      expect(typeof body.cockpit.celebration.subtitle).toBe('string');
    });

    it('returns full_mastery when all circuits nominal, flight ready, and all cores earned', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, id: 'mastery-svc', displayName: 'Mastery Service' }),
      });

      // NOMINAL circuit + earned CORE + FLIGHT_READY → full_mastery (Tier C peak)
      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
        data: buildSnapshotData(service.id, 'FLIGHT_READY', [
          {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            checks: [],
            badge: {
              achievementType: 'CIRCUIT',
              badgeLevel: 'PASS',
              baselineMet: true,
              lastPassedAt: new Date().toISOString(),
            },
          },
          {
            rulepackId: 'cloud_native',
            pillarId: 'cloud_native',
            checks: [],
            badge: {
              achievementType: 'CORE',
              badgeLevel: 'PASS',
              baselineMet: true,
            },
          },
        ]),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/deck?timeframe=7d`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.cockpit.celebration).toBeDefined();
      expect(body.cockpit.celebration.tier).toBe('full_mastery');
      expect(typeof body.cockpit.celebration.text).toBe('string');
      expect(typeof body.cockpit.celebration.subtitle).toBe('string');
    });

    it('returns no celebration when circuits are degrading', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, id: 'degrading-svc', displayName: 'Degrading Service' }),
      });

      // DEGRADING circuit: lastPassedAt 30h ago for safety_net (24h/72h thresholds)
      const lastPassedAt = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: buildSnapshotData(service.id, 'PRE_FLIGHT', [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          checks: [],
          badge: {
            achievementType: 'CIRCUIT',
            badgeLevel: 'NONE',
            baselineMet: false,
            lastPassedAt,
          },
        }]),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/deck?timeframe=7d`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.cockpit.celebration).toBeUndefined();
    });
  });
});
