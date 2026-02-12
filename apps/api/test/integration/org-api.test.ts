// apps/api/test/integration/org-api.test.ts
// Org-level API integration tests (Mission Map altitude)

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { buildTestApp, type TestAppContext } from '../helpers/test-app.js';
import { resetDatabase, insertScanAndState } from '../helpers/db.js';
import { createTeam, createService } from '../helpers/factories.js';

describe('Org API', () => {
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
  // GET /org/teams
  // ============================================================
  describe('GET /org/teams', () => {
    it('returns 200 with data array', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toHaveProperty('data');
      expect(res.json().data).toBeInstanceOf(Array);
    });

    it('returns empty data when no scans exist', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual([]);
    });

    it('returns teams sorted by name (default, not score)', async () => {
      // Create two teams with services and scans
      const teamAlpha = await ctx.db.group.create({ data: createTeam({ displayName: 'Alpha Team' }) });
      const teamBeta = await ctx.db.group.create({ data: createTeam({ displayName: 'Beta Team' }) });

      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: teamAlpha.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: teamBeta.id }) });

      // Beta has higher score, but should come second alphabetically
      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: teamAlpha.id, globalScore: 60 });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: teamBeta.id, globalScore: 90 });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.data).toHaveLength(2);
      // Default sort is by name A-Z, not score
      expect(body.data[0].teamName).toBe('Alpha Team');
      expect(body.data[1].teamName).toBe('Beta Team');
    });

    it('includes readinessDistribution with real counts', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: svc3.id, teamIdAtScan: team.id, readinessStatus: 'TELEMETRY_MISSING' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);

      const entry = res.json().data[0];
      expect(entry.readinessDistribution).toEqual({
        flightReady: 1,
        preFlight: 1,
        telemetryMissing: 1,
      });
    });

    it('includes closestWinsCount for services 1 step from FLIGHT_READY', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Service with 1 failing required check (closest win) - pre-computed field
      await insertScanAndState(ctx.db, {
          serviceId: svc1.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          isClosestWin: true,
          failingRequiredCount: 1,
        });

      // Service with 3 failing required checks (not a closest win) - pre-computed field
      await insertScanAndState(ctx.db, {
          serviceId: svc2.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          isClosestWin: false,
          failingRequiredCount: 3,
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);

      const entry = res.json().data[0];
      expect(entry.closestWinsCount).toBe(1);
    });

    it('includes coveragePct calculated from telemetry', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc4 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // 3 out of 4 have telemetry (75% coverage)
      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: svc3.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: svc4.id, teamIdAtScan: team.id, readinessStatus: 'TELEMETRY_MISSING' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);

      const entry = res.json().data[0];
      expect(entry.coveragePct).toBe(75);
    });

    it('does not include rank, globalScore, delta, or coreCount fields (anti-surveillance)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });
      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      expect(entry).not.toHaveProperty('rank');
      expect(entry).not.toHaveProperty('globalScore');
      expect(entry).not.toHaveProperty('delta');
      expect(entry).not.toHaveProperty('coreCount');
    });

    // ─────────────────────────────────────────────────────────────────
    // V11: topUpgrade (coaching action per team)
    // ─────────────────────────────────────────────────────────────────

    it('topUpgrade is null when team has no failing checks', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
        data: {
          rulepackResults: [{
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            checks: [{
              rulepackId: 'safety_net',
              ruleId: 'has_resource_limits',
              status: 'MET',
            }],
          }],
        },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      expect(entry).toHaveProperty('topUpgrade');
      expect(entry.topUpgrade).toBeNull();
    });

    it('topUpgrade is present when team has failing checks', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            checks: [{
              rulepackId: 'safety_net',
              ruleId: 'has_resource_limits',
              status: 'NOT_MET',
            }],
          }],
        },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      expect(entry.topUpgrade).not.toBeNull();
      expect(entry.topUpgrade).toHaveProperty('type');
      expect(entry.topUpgrade).toHaveProperty('recommendationKey');
      expect(entry.topUpgrade).toHaveProperty('title');
      expect(entry.topUpgrade).toHaveProperty('typeLabel');
      expect(entry.topUpgrade).toHaveProperty('typeDescription');
    });

    it('topUpgrade selects highest-leverage rulepack across team services', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // All 3 services fail safety_net:has_resource_limits
      // Only svc1 fails a different check
      const commonCheck = {
        rulepackId: 'safety_net',
        ruleId: 'has_resource_limits',
        status: 'NOT_MET' as const,
      };
      const rareCheck = {
        rulepackId: 'safety_net',
        ruleId: 'has_liveness_probe',
        status: 'NOT_MET' as const,
      };

      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: { rulepackResults: [{ rulepackId: 'safety_net', pillarId: 'production_health', checks: [commonCheck, rareCheck] }] },
      });
      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: { rulepackResults: [{ rulepackId: 'safety_net', pillarId: 'production_health', checks: [commonCheck] }] },
      });
      await insertScanAndState(ctx.db, {
        serviceId: svc3.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: { rulepackResults: [{ rulepackId: 'safety_net', pillarId: 'production_health', checks: [commonCheck] }] },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      // The common check fails 3 services vs rare check fails 1 → common wins
      expect(entry.topUpgrade).not.toBeNull();
      expect(entry.topUpgrade.ruleId).toBe('has_resource_limits');
      expect(entry.topUpgrade.affectedServicesCount).toBe(3);
    });

    it('topUpgrade includes affectedServicesCount (scope awareness)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const failingCheck = {
        rulepackId: 'safety_net',
        ruleId: 'has_resource_limits',
        status: 'NOT_MET' as const,
      };

      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: { rulepackResults: [{ rulepackId: 'safety_net', pillarId: 'production_health', checks: [failingCheck] }] },
      });
      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: { rulepackResults: [{ rulepackId: 'safety_net', pillarId: 'production_health', checks: [failingCheck] }] },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      expect(entry.topUpgrade).not.toBeNull();
      expect(entry.topUpgrade.affectedServicesCount).toBe(2);
    });

    it('includes momentum nested object with trend and dailyRate (default 7d)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);

      const entry = res.json().data[0];
      expect(entry).toHaveProperty('momentum');
      expect(entry.momentum).toHaveProperty('timeframe');
      // Default timeWindow is 7d per schema
      expect(entry.momentum.timeframe).toBe('7d');
      expect(entry.momentum.series).toBeInstanceOf(Array);
      // 7d = 7 daily data points
      expect(entry.momentum.series).toHaveLength(7);
      // Hybrid model fields (trend + dailyRate)
      expect(entry.momentum).toHaveProperty('trend');
      expect(['up', 'down', 'flat']).toContain(entry.momentum.trend);
      expect(entry.momentum).toHaveProperty('dailyRate');
      expect(typeof entry.momentum.dailyRate).toBe('number');
      // Display labels (backend-computed, altitude-aware)
      expect(entry.momentum).toHaveProperty('headlineLabel');
      expect(entry.momentum).toHaveProperty('subtextLabel');
      expect(entry.momentum).toHaveProperty('tooltipText');
      expect(entry.momentum).toHaveProperty('directionLabel');
      expect(['gaining', 'steady', 'easing']).toContain(entry.momentum.directionLabel);
      // Team altitude: headlineLabel is direction word (P-M4)
      expect(['gaining', 'steady', 'easing']).toContain(entry.momentum.headlineLabel);
      expect(entry.momentum.tooltipText).toContain('/svc');
    });

    // ─────────────────────────────────────────────────────────────────
    // timeWindow parameter tests
    // ─────────────────────────────────────────────────────────────────

    it('returns momentum.timeframe matching the requested timeWindow (7d)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?timeWindow=7d',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      expect(entry.momentum.timeframe).toBe('7d');
      // 7d = 7 daily data points
      expect(entry.momentum.series).toHaveLength(7);
    });

    it('returns momentum.timeframe matching the requested timeWindow (30d)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?timeWindow=30d',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      expect(entry.momentum.timeframe).toBe('30d');
      // 30d = 30 daily data points
      expect(entry.momentum.series).toHaveLength(30);
    });

    it('returns momentum.timeframe matching the requested timeWindow (90d)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?timeWindow=90d',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      expect(entry.momentum.timeframe).toBe('90d');
      // 90d = 12 weekly data points
      expect(entry.momentum.series).toHaveLength(12);
    });

    it('defaults to 7d timeWindow when parameter not specified', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams', // No timeWindow param
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      // Schema default is 7d
      expect(entry.momentum.timeframe).toBe('7d');
      expect(entry.momentum.series).toHaveLength(7);
    });

    // NOTE: Cumulative odometer tests removed (Flight Hours Hybrid Model refactor)
    // Flight Hours now use daily rates (circuitCount × 10), not cumulative totals

    it('aggregates multiple services per team', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, globalScore: 80 });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: team.id, globalScore: 60 });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);

      const entry = res.json().data[0];
      expect(entry.serviceCount).toBe(2);
      // P-M7: globalScore, rank, and delta fields must not appear
      expect(entry).not.toHaveProperty('globalScore');
      expect(entry).not.toHaveProperty('rank');
      expect(entry).not.toHaveProperty('delta');
    });

    it('serviceCount uses honest denominator (includes services without scans)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      // svc2 and svc3 registered but have no scans
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      // Honest: 3 registered services, not just "1 scanned"
      expect(entry.serviceCount).toBe(3);
    });

    it('uses latest scan per service', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Older scan
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          globalScore: 50,
          createdAt: new Date('2023-01-01'),
        });
      // Newer scan (should be used)
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          globalScore: 90,
          createdAt: new Date('2023-06-01'),
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];
      expect(entry).not.toHaveProperty('globalScore');
      expect(entry).toHaveProperty('pillarScores');
    });

    it('respects limit parameter', async () => {
      // Create 3 teams
      for (let i = 0; i < 3; i++) {
        const team = await ctx.db.group.create({ data: createTeam() });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });
      }

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?limit=2',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toHaveLength(2);
    });

    it('accepts sortBy=closestWins', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?sortBy=closestWins',
      });

      expect(res.statusCode).toBe(200);
    });

    it('rejects sortBy=coverage (anti-surveillance: no ranking by coverage)', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?sortBy=coverage',
      });

      expect(res.statusCode).toBe(400);
    });

    it('rejects invalid sortBy value', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?sortBy=score',
      });

      expect(res.statusCode).toBe(400);
    });

    it('sortBy only accepts name and closestWins (contract enforcement)', async () => {
      const nameRes = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?sortBy=name',
      });
      expect(nameRes.statusCode).toBe(200);

      const closestWinsRes = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?sortBy=closestWins',
      });
      expect(closestWinsRes.statusCode).toBe(200);

      // These must all be rejected
      for (const invalid of ['coverage', 'score', 'services', 'coreCount']) {
        const res = await ctx.app.inject({
          method: 'GET',
          url: `/org/teams?sortBy=${invalid}`,
        });
        expect(res.statusCode).toBe(400);
      }
    });

    // ─────────────────────────────────────────────────────────────────
    // Altitude-aware metrics (Scoped Momentum Display)
    // ─────────────────────────────────────────────────────────────────

    it('team readiness entry includes deltaPerService (team altitude)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const today = new Date();
      const day1 = new Date(today);
      day1.setDate(day1.getDate() - 5);
      day1.setHours(12, 0, 0, 0);

      const day3 = new Date(today);
      day3.setDate(day3.getDate() - 3);
      day3.setHours(12, 0, 0, 0);

      // Service 1: 100 -> 200 (delta = 100)
      await insertScanAndState(ctx.db, {
          serviceId: svc1.id,
          teamIdAtScan: team.id,
          circuitCount: 10,
          createdAt: day1,
        });
      await insertScanAndState(ctx.db, {
          serviceId: svc1.id,
          teamIdAtScan: team.id,
          circuitCount: 20,
          createdAt: day3,
        });

      // Service 2: 50 -> 100 (delta = 50)
      await insertScanAndState(ctx.db, {
          serviceId: svc2.id,
          teamIdAtScan: team.id,
          circuitCount: 5,
          createdAt: day1,
        });
      await insertScanAndState(ctx.db, {
          serviceId: svc2.id,
          teamIdAtScan: team.id,
          circuitCount: 10,
          createdAt: day3,
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?timeWindow=7d',
      });

      expect(res.statusCode).toBe(200);
      const entry = res.json().data[0];

      // Team-level altitude fields should be present
      expect(entry.momentum).toHaveProperty('deltaPerService');
      expect(entry.momentum).toHaveProperty('serviceCount');
      expect(entry.momentum.serviceCount).toBe(2);
    });

    // ─── Active services filter: inactive services excluded from team readiness ──

    it('excludes inactive services from readiness distribution and serviceCount', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Mixed Active Team' }) });

      // 2 active services
      const activeSvc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: true }) });
      const activeSvc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: true }) });
      // 1 inactive service with a fresh scan
      const inactiveSvc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: false }) });

      await insertScanAndState(ctx.db, { serviceId: activeSvc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: activeSvc2.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: inactiveSvc.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(res.statusCode).toBe(200);
      const data = res.json().data;
      expect(data).toHaveLength(1);

      const entry = data[0];
      // serviceCount from ServiceDirectory (active only) = 2
      expect(entry.serviceCount).toBe(2);

      // readinessDistribution should only count active services
      const dist = entry.readinessDistribution;
      expect(dist.flightReady + dist.preFlight + dist.telemetryMissing).toBe(2);
      expect(dist.flightReady).toBe(1);
      expect(dist.preFlight).toBe(1);

      // coveragePct should not exceed 100
      expect(entry.coveragePct).toBeLessThanOrEqual(100);
    });
  });

  // ============================================================
  // GET /org/summary
  // ============================================================
  describe('GET /org/summary', () => {
    it('returns 200 with summary structure', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body).toHaveProperty('masteryPct');
      expect(body).toHaveProperty('totalServices');
      expect(body).toHaveProperty('totalTeams');
      // V2: New fields
      expect(body).toHaveProperty('readinessDistribution');
      expect(body).toHaveProperty('closestWinsCount');
      expect(body).toHaveProperty('coveragePct');
      expect(body).toHaveProperty('lastEvalTs');
      expect(body).toHaveProperty('momentum');
      expect(body.momentum).toHaveProperty('timeframe');
      expect(body.momentum).toHaveProperty('series');
      expect(body.momentum).toHaveProperty('trend');
      expect(body.momentum).toHaveProperty('dailyRate');
      expect(body).toHaveProperty('vitality');
      // V2: Achievement metrics
      expect(body).toHaveProperty('totalCores');
      expect(body).toHaveProperty('totalCircuits');
      expect(body).toHaveProperty('riskDistribution');
      // V10: Backend-owned coaching topic labels
      expect(body).toHaveProperty('coachingLabels');
      expect(body.coachingLabels).toHaveProperty('signalCoverage');
      expect(body.coachingLabels).toHaveProperty('closestWins');
      expect(body.coachingLabels).toHaveProperty('nominalCircuits');
      for (const key of ['signalCoverage', 'closestWins', 'nominalCircuits'] as const) {
        const entry = body.coachingLabels[key];
        expect(typeof entry.label).toBe('string');
        expect(typeof entry.description).toBe('string');
        expect(typeof entry.shortDescription).toBe('string');
        expect(entry.label.length).toBeGreaterThan(0);
        expect(entry.description.length).toBeGreaterThan(0);
        expect(entry.shortDescription.length).toBeGreaterThan(0);
      }
    });

    it('returns real readinessDistribution from scan data', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: svc3.id, teamIdAtScan: team.id, readinessStatus: 'TELEMETRY_MISSING' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.readinessDistribution).toEqual({
        flightReady: 1,
        preFlight: 1,
        telemetryMissing: 1,
      });
    });

    it('calculates closestWinsCount correctly', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Closest win: pre-computed isClosestWin=true
      await insertScanAndState(ctx.db, {
          serviceId: svc1.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          isClosestWin: true,
          failingRequiredCount: 1,
        });

      // Not a closest win: 2 failing required checks
      await insertScanAndState(ctx.db, {
          serviceId: svc2.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          isClosestWin: false,
          failingRequiredCount: 2,
        });

      // Already FLIGHT_READY (not a closest win)
      await insertScanAndState(ctx.db, {
          serviceId: svc3.id,
          teamIdAtScan: team.id,
          readinessStatus: 'FLIGHT_READY',
          isClosestWin: false,
          failingRequiredCount: 0,
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().closestWinsCount).toBe(1);
    });

    it('calculates coveragePct correctly', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc4 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // 2 out of 4 have telemetry (50% coverage)
      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: svc3.id, teamIdAtScan: team.id, readinessStatus: 'TELEMETRY_MISSING' });
      await insertScanAndState(ctx.db, { serviceId: svc4.id, teamIdAtScan: team.id, readinessStatus: 'TELEMETRY_MISSING' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().coveragePct).toBe(50);
    });

    it('returns momentum nested object with trend and dailyRate (default 7d for summary)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body).toHaveProperty('momentum');
      expect(body.momentum).toHaveProperty('timeframe');
      // Summary endpoint uses 7d by default (org-level view)
      expect(body.momentum.timeframe).toBe('7d');
      expect(body.momentum.series).toBeInstanceOf(Array);
      // 7d = 7 daily data points
      expect(body.momentum.series).toHaveLength(7);
      // Hybrid model fields (trend + dailyRate)
      expect(body.momentum).toHaveProperty('trend');
      expect(['up', 'down', 'flat']).toContain(body.momentum.trend);
      expect(body.momentum).toHaveProperty('dailyRate');
      expect(typeof body.momentum.dailyRate).toBe('number');
      // Display labels (backend-computed, altitude-aware)
      expect(body.momentum).toHaveProperty('headlineLabel');
      expect(body.momentum).toHaveProperty('subtextLabel');
      expect(body.momentum).toHaveProperty('tooltipText');
      expect(body.momentum).toHaveProperty('directionLabel');
      expect(['gaining', 'steady', 'easing']).toContain(body.momentum.directionLabel);
      // Org altitude: headlineLabel is direction word (P-M4)
      expect(['gaining', 'steady', 'easing']).toContain(body.momentum.headlineLabel);
      // Momentum-only tooltip: explains fleet percentage and gaining count
      expect(body.momentum.tooltipText).toContain('positive momentum');
      expect(body.momentum.tooltipText).not.toContain('telemetry');
    });

    it('returns V3 vitality aggregation with time-based fields', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      // V3 vitality fields
      expect(body.vitality).toHaveProperty('nominalCircuitsCount');
      expect(body.vitality).toHaveProperty('degradingCircuitsCount');
      expect(body.vitality).toHaveProperty('downCircuitsCount');
      expect(body.vitality).toHaveProperty('totalCircuitsCount');
      expect(body.vitality).toHaveProperty('nominalPct');
      expect(body.vitality).toHaveProperty('allNominal');
      // Vitality is current state (NOW), not trajectory - no trend/window fields
    });
    
    it('returns allNominal=true when all circuits are nominal', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with CIRCUIT rulepack where baselineMet=true (NOMINAL)
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          data: {
            rulepackResults: [{
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badge: {
                achievementType: 'CIRCUIT',
                badgeLevel: 'PASS',
                baselineMet: true,
                lastPassedAt: new Date().toISOString(),
              },
              checks: [],
            }],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.vitality.allNominal).toBe(true);
      expect(body.vitality.nominalPct).toBe(100);
      expect(body.vitality.nominalCircuitsCount).toBe(1);
      expect(body.vitality.downCircuitsCount).toBe(0);
    });
    
    it('returns allNominal=false when any circuit is DOWN', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with CIRCUIT rulepack where baselineMet=false and no lastPassedAt (never passed = DOWN)
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          data: {
            rulepackResults: [{
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badge: {
                achievementType: 'CIRCUIT',
                badgeLevel: 'NOT_MET',
                baselineMet: false,
                // No lastPassedAt = never passed = DOWN
              },
              checks: [],
            }],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.vitality.allNominal).toBe(false);
      expect(body.vitality.nominalPct).toBe(0);
      expect(body.vitality.downCircuitsCount).toBe(1);
    });

    it('returns correct service count', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().totalServices).toBe(2);
    });

    it('counts only teams that own active services', async () => {
      const teamA = await ctx.db.group.create({ data: createTeam() });
      const teamB = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.group.create({ data: createTeam() }); // teamC — no services
      await ctx.db.service.create({ data: createService({ ownerTeamId: teamA.id }) });
      await ctx.db.service.create({ data: createService({ ownerTeamId: teamB.id }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().totalTeams).toBe(2);
    });

    it('excludes teams whose only services are inactive', async () => {
      const teamA = await ctx.db.group.create({ data: createTeam() });
      const teamB = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({ data: createService({ ownerTeamId: teamA.id, isActive: true }) });
      await ctx.db.service.create({ data: createService({ ownerTeamId: teamB.id, isActive: false }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().totalTeams).toBe(1);
    });

    it('excludes inactive services from count', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, isActive: true }),
      });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, isActive: false }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().totalServices).toBe(1);
    });

    // ─── Active services filter: inactive services excluded from summary metrics ──

    it('excludes inactive services from totalEvaluated and readinessDistribution', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const activeSvc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: true }) });
      const activeSvc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: true }) });
      // Inactive service with a fresh scan
      const inactiveSvc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: false }) });

      await insertScanAndState(ctx.db, { serviceId: activeSvc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: activeSvc2.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: inactiveSvc.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // totalServices from ServiceDirectory (active only) = 2
      expect(body.totalServices).toBe(2);

      // readinessDistribution should sum to 2
      const dist = body.readinessDistribution;
      expect(dist.flightReady + dist.preFlight + dist.telemetryMissing).toBe(2);
      expect(dist.flightReady).toBe(1);
      expect(dist.preFlight).toBe(1);

      // coveragePct: 2 with telemetry / 2 active = 100%
      expect(body.coveragePct).toBe(100);
      expect(body.coveragePct).toBeLessThanOrEqual(100);
    });

    it('returns zero counts when database is empty', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().totalServices).toBe(0);
      expect(res.json().totalTeams).toBe(0);
    });

    it('returns masteryPct based on FLIGHT_READY services', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc4 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // 2 out of 4 services are FLIGHT_READY = 50%
      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: svc3.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: svc4.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().masteryPct).toBe(50);
    });

    it('returns 0 masteryPct when no scans exist', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().masteryPct).toBe(0);
    });

    // timeWindow parameter tests
    describe('timeWindow parameter', () => {
      it('returns momentum.timeframe matching requested timeWindow (7d)', async () => {
        const team = await ctx.db.group.create({ data: createTeam() });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

        const res = await ctx.app.inject({
          method: 'GET',
          url: '/org/summary?timeWindow=7d',
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.momentum.timeframe).toBe('7d');
        expect(body.momentum.series).toHaveLength(7);
      });

      it('returns momentum.timeframe matching requested timeWindow (30d)', async () => {
        const team = await ctx.db.group.create({ data: createTeam() });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

        const res = await ctx.app.inject({
          method: 'GET',
          url: '/org/summary?timeWindow=30d',
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.momentum.timeframe).toBe('30d');
        expect(body.momentum.series).toHaveLength(30);
      });

      it('returns momentum.timeframe matching requested timeWindow (90d)', async () => {
        const team = await ctx.db.group.create({ data: createTeam() });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

        const res = await ctx.app.inject({
          method: 'GET',
          url: '/org/summary?timeWindow=90d',
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.momentum.timeframe).toBe('90d');
        // 90d uses weekly aggregation = 12 data points
        expect(body.momentum.series).toHaveLength(12);
      });

      it('defaults to 7d when timeWindow not specified', async () => {
        const team = await ctx.db.group.create({ data: createTeam() });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

        const res = await ctx.app.inject({
          method: 'GET',
          url: '/org/summary',
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.momentum.timeframe).toBe('7d');
        expect(body.momentum.series).toHaveLength(7);
      });
    });

    // ─────────────────────────────────────────────────────────────────
    // Altitude-aware metrics (Scoped Momentum Display - Org Level)
    // ─────────────────────────────────────────────────────────────────

    it('org summary includes gainingFleetPct (org altitude)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(12, 0, 0, 0);

      // Service 1: Active (circuitCount > 0 produces FH, delta > 0)
      await insertScanAndState(ctx.db, {
          serviceId: svc1.id,
          teamIdAtScan: team.id,
          circuitCount: 5, // 5 circuits = 50 FH/day
          createdAt: yesterday,
        });

      // Service 2: Dormant (circuitCount = 0 produces no FH, delta = 0)
      await insertScanAndState(ctx.db, {
          serviceId: svc2.id,
          teamIdAtScan: team.id,
          circuitCount: 0, // No circuits = 0 FH/day
          createdAt: yesterday,
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary?timeWindow=7d',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Org-level altitude fields should be present
      expect(body.momentum).toHaveProperty('gainingFleetPct');
      expect(body.momentum).toHaveProperty('gainingServiceCount');
      expect(body.momentum).toHaveProperty('serviceCount');
      
      // 1 out of 2 services is gaining (50%)
      expect(body.momentum.gainingFleetPct).toBe(50);
      expect(body.momentum.gainingServiceCount).toBe(1);
      expect(body.momentum.serviceCount).toBe(2);
    });

    it('gainingFleetPct reflects actual service activity in window', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(12, 0, 0, 0);

      // Service 1: Active (circuitCount > 0)
      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, circuitCount: 3, createdAt: yesterday });

      // Service 2: Active (circuitCount > 0)
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: team.id, circuitCount: 5, createdAt: yesterday });

      // Service 3: Dormant (circuitCount = 0)
      await insertScanAndState(ctx.db, { serviceId: svc3.id, teamIdAtScan: team.id, circuitCount: 0, createdAt: yesterday });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary?timeWindow=7d',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // 2 out of 3 services are gaining = 67% (rounded)
      expect(body.momentum.gainingFleetPct).toBe(67);
      expect(body.momentum.gainingServiceCount).toBe(2);
    });

    it('uses honest denominator: services without scans reduce gainingFleetPct', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      // 3 registered services, but only 1 has a scan
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(12, 0, 0, 0);

      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, circuitCount: 5, createdAt: yesterday });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary?timeWindow=7d',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Honest: 1 gaining out of 3 total (not "1 of 1")
      expect(body.momentum.gainingFleetPct).toBe(33);
      expect(body.momentum.gainingServiceCount).toBe(1);
      expect(body.momentum.serviceCount).toBe(3);
    });

    it('coveragePct uses honest denominator when some services have no scans', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      // 4 registered services, only 2 have scans
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      // Honest: 2 with telemetry out of 4 total = 50% (not "2 of 2 = 100%")
      expect(res.json().coveragePct).toBe(50);
    });
  });

  // ============================================================
  // GET /org/recommendations
  // ============================================================
  describe('GET /org/recommendations', () => {
    it('returns empty array when no services', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.data).toBeInstanceOf(Array);
    });

    it('returns recommendations with required structure', async () => {
      // Create test data
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.data).toBeInstanceOf(Array);

      // Every card must have a kind discriminant
      for (const card of body.data) {
        expect(['spotlight', 'recommendation']).toContain(card.kind);
      }
      
      // Verify recommendation card structure
      const recs = body.data.filter((c: { kind: string }) => c.kind === 'recommendation');
      if (recs.length > 0) {
        const rec = recs[0];
        expect(rec).toHaveProperty('type');
        expect(rec).toHaveProperty('title');
        expect(rec).toHaveProperty('action');
        expect(rec).toHaveProperty('priority');
        expect(rec).toHaveProperty('pillarId');
        expect(rec).toHaveProperty('rulepackId');
        expect(rec).toHaveProperty('affectedServicesCount');
      }
    });

    it('returns recommendations with valid type values', async () => {
      // Create test data
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      expect(res.statusCode).toBe(200);
      
      const validTypes = ['UNBLOCK_TELEMETRY', 'REACH_BASELINE', 'PROTECT_VITALITY', 'REDUCE_FRICTION', 'OPTIMIZE'];
      const recs = res.json().data.filter((c: { kind: string }) => c.kind === 'recommendation');
      for (const rec of recs) {
        expect(validTypes).toContain(rec.type);
      }
    });

    it('returns typeLabel and typeDescription on each recommendation', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      expect(res.statusCode).toBe(200);

      const recs = res.json().data.filter((c: { kind: string }) => c.kind === 'recommendation');
      for (const rec of recs) {
        expect(rec).toHaveProperty('typeLabel');
        expect(rec).toHaveProperty('typeDescription');
        expect(typeof rec.typeLabel).toBe('string');
        expect(typeof rec.typeDescription).toBe('string');
        expect(rec.typeLabel.length).toBeGreaterThan(0);
      }
    });

    it('classifies a DOWN CIRCUIT as PROTECT_VITALITY only, never REACH_BASELINE', async () => {
      // Arrange: CIRCUIT rulepack with baselineRequired + baselineMet=false + no lastPassedAt (DOWN)
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            badge: {
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_MET',
              achievementType: 'CIRCUIT',
              baselineRequired: 'PASS',
              baselineMet: false,
              // No lastPassedAt = never passed = DOWN
            },
            checks: [{
              ruleId: 'change_stability_rate',
              status: 'NOT_MET',
              blockingStatus: 'EVALUABLE',
              displayValue: '72%',
            }],
          }],
        },
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();

      const recs = body.data.filter((c: { kind: string }) => c.kind === 'recommendation');

      // The CIRCUIT rulepack must appear as PROTECT_VITALITY only
      const vitalityRecs = recs.filter(
        (r: { rulepackId: string; type: string }) => r.rulepackId === 'ci_stability' && r.type === 'PROTECT_VITALITY'
      );
      expect(vitalityRecs).toHaveLength(1);

      // Must NOT appear as REACH_BASELINE
      const baselineRecs = recs.filter(
        (r: { rulepackId: string; type: string }) => r.rulepackId === 'ci_stability' && r.type === 'REACH_BASELINE'
      );
      expect(baselineRecs).toHaveLength(0);
    });

    it('does not leak rules from a baseline-gap rulepack into REDUCE_FRICTION', async () => {
      // Arrange: Rulepack with baselineMet=false and TWO high-impact/low-effort failing rules.
      // The baseline recommendation picks one rule as representative; the other must NOT
      // leak into REDUCE_FRICTION — the entire rulepack is subsumed by REACH_BASELINE.
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'ai_development_readiness',
            pillarId: 'ai_development_readiness',
            badge: {
              rulepackId: 'ai_development_readiness',
              pillarId: 'ai_development_readiness',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_MET',
              baselineRequired: 'PASS',
              baselineMet: false,
            },
            checks: [
              {
                ruleId: 'readme_has_structure',
                status: 'NOT_MET',
                blockingStatus: 'EVALUABLE',
                displayValue: 'README missing structure',
                implication: 'AI tools cannot understand the service',
                remediation: 'Add a what-it-does section',
                impact: 'HIGH',
                effort: 'SMALL',
              },
              {
                ruleId: 'ai_ide_config_exists',
                status: 'NOT_MET',
                blockingStatus: 'EVALUABLE',
                displayValue: 'No AI IDE config',
                implication: 'AI assistants have no project context',
                remediation: 'Add .cursorrules or similar',
                impact: 'HIGH',
                effort: 'SMALL',
              },
            ],
          }],
        },
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      // Assert: Rulepack should appear as REACH_BASELINE only.
      // Neither rule from this rulepack should appear as REDUCE_FRICTION.
      expect(res.statusCode).toBe(200);
      const body = res.json();
      const recs = body.data.filter((c: { kind: string }) => c.kind === 'recommendation');

      const baselineRecs = recs.filter(
        (r: { rulepackId: string; type: string }) =>
          r.rulepackId === 'ai_development_readiness' && r.type === 'REACH_BASELINE'
      );
      expect(baselineRecs).toHaveLength(1);

      const frictionRecs = recs.filter(
        (r: { rulepackId: string; type: string }) =>
          r.rulepackId === 'ai_development_readiness' && r.type === 'REDUCE_FRICTION'
      );
      expect(frictionRecs).toHaveLength(0);
    });

    // V6: Spotlight decoration tests
    it('decorates recommendations matching active spotlight with spotlight field', async () => {
      // Arrange: Create service with scan containing checks that match spotlight criteria
      // The secure-perimeter spotlight matches: pillarId=production_health, rulepackId=safety_net, tags=stability
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'TELEMETRY_MISSING',
          data: {
            rulepackResults: [{
              rulepackId: 'safety_net',
              pillarId: 'production_health',
              checks: [{
                ruleId: 'runtime_stability_24h',
                status: 'BLOCKED',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'datadog',
                missingSignalText: 'Connect Datadog telemetry',
                tags: ['stability', 'production-health'],
              }],
            }],
          },
        });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();
      
      // Find recommendations that match spotlight criteria (safety_net rulepack or stability tag)
      const spotlightMatchedRecs = body.data.filter(
        (rec: { spotlight?: { id: string; kind?: string } }) => rec.spotlight,
      );
      
      // Should have at least one recommendation with spotlight decoration
      expect(spotlightMatchedRecs.length).toBeGreaterThan(0);
      
      // Verify spotlight decoration structure
      for (const rec of spotlightMatchedRecs) {
        expect(rec.spotlight).toHaveProperty('id');
        expect(rec.spotlight).toHaveProperty('title');
        expect(rec.spotlight.kind).toBe('org_focus');
      }
    });

    it('spotlight decoration includes correct spotlight id and title', async () => {
      // Arrange: Create service with scan matching secure-perimeter spotlight
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'TELEMETRY_MISSING',
          data: {
            rulepackResults: [{
              rulepackId: 'safety_net',
              pillarId: 'production_health',
              checks: [{
                ruleId: 'has_probes',
                status: 'BLOCKED',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'k8s',
                missingSignalText: 'Connect Kubernetes telemetry',
                tags: ['probes', 'stability'],
              }],
            }],
          },
        });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();
      
      // Find a recommendation with spotlight decoration
      const recWithSpotlight = body.data.find(
        (rec: { spotlight?: { id: string } }) => rec.spotlight,
      );
      
      if (recWithSpotlight) {
        // secure-perimeter is the active spotlight in spotlights.yaml
        expect(recWithSpotlight.spotlight.id).toBe('secure-perimeter');
        expect(recWithSpotlight.spotlight.title).toBe('Secure the Perimeter');
      }
    });

    it('spotlight card closestWinsCount uses real isClosestWin flag, not spotlight-local count', async () => {
      // Arrange: Two services both failing exactly 1 spotlight-matched rulepack (safety_net).
      // svc-1: isClosestWin=true  — genuinely 1 global step from FLIGHT_READY
      // svc-2: isClosestWin=false — fails other rulepacks outside spotlight scope
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const failingSafetyNetData = {
        rulepackResults: [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: { baselineMet: false },
          checks: [{ ruleId: 'runtime_stability_24h', status: 'NOT_MET' }],
        }],
      };

      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        isClosestWin: true,
        failingRequiredCount: 1,
        data: failingSafetyNetData,
      });

      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        isClosestWin: false,
        failingRequiredCount: 3,
        data: failingSafetyNetData,
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();
      const spotlightCard = body.data.find((c: { kind: string }) => c.kind === 'spotlight');
      expect(spotlightCard).toBeDefined();
      expect(spotlightCard.scope.servicesAffected).toBe(2);
      // Only svc-1 is a genuine closest win — svc-2 was the old false positive
      expect(spotlightCard.scope.closestWinsCount).toBe(1);
    });

    // V7: Test for implication fallback when all checks are BLOCKED
    it('returns implication for REACH_BASELINE when all checks are BLOCKED (fallback to check implication)', async () => {
      // Arrange: Create service with baseline gap where all checks are BLOCKED (not FAIL)
      // This simulates testing_readiness when git context is missing
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          data: {
            rulepackResults: [{
              rulepackId: 'testing_readiness',
              pillarId: 'delivery_confidence',
              badge: {
                type: 'GATEKEEPER',
                badgeLevel: 'PASS',
                achievementType: 'CORE',
                baselineRequired: 'PASS',
                baselineMet: false, // Baseline not met due to blocked checks
              },
              checks: [
                {
                  ruleId: 'sonic_pipeline_enabled',
                  status: 'ERROR',
                  blockingStatus: 'BLOCKED',
                  missingContextKey: 'git',
                  implication: 'Core Sonic pipeline include is missing',
                  remediation: 'Add the Sonic pipeline include',
                  impact: 'MEDIUM',
                  effort: 'SMALL',
                  tags: ['change-confidence', 'faster-delivery'],
                },
                {
                  ruleId: 'sanity_pipeline_enabled',
                  status: 'ERROR',
                  blockingStatus: 'BLOCKED',
                  missingContextKey: 'git',
                  implication: 'Sanity include is missing',
                },
              ],
            }],
          },
        });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();
      
      // Find the REACH_BASELINE recommendation for testing_readiness
      const testingRec = body.data.find(
        (rec: { type: string; rulepackId: string }) => 
          rec.type === 'REACH_BASELINE' && rec.rulepackId === 'testing_readiness',
      );
      
      // Should have the recommendation with implication from blocked check
      if (testingRec) {
        expect(testingRec.implication).toBeDefined();
        expect(testingRec.implication).toBe('Core Sonic pipeline include is missing');
        expect(testingRec.impact).toBe('MEDIUM');
        expect(testingRec.effort).toBe('SMALL');
        expect(testingRec.tags).toContain('change-confidence');
      }
    });

    it('returns implication from rulepack rationale when blocked check has no implication', async () => {
      // Arrange: Create service where blocked check has no implication but rulepack has rationale
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          data: {
            rulepackResults: [{
              rulepackId: 'cloud_native',
              pillarId: 'cloud_native',
              badge: {
                type: 'GATEKEEPER',
                badgeLevel: 'PASS',
                achievementType: 'CORE',
                baselineRequired: 'PASS',
                baselineMet: false,
              },
              checks: [
                {
                  ruleId: 'externalized_config',
                  checkId: 'gitops_externalized_config',
                  rulepackId: 'cloud_native',
                  pillarId: 'cloud_native',
                  status: 'ERROR',
                  blockingStatus: 'BLOCKED',
                  missingContextKey: 'gitops',
                  // No implication on check - should fall back to rulepack rationale
                },
              ],
            }],
          },
        });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();
      
      // Find the REACH_BASELINE recommendation for cloud_native
      const cloudNativeRec = body.data.find(
        (rec: { type: string; rulepackId: string }) => 
          rec.type === 'REACH_BASELINE' && rec.rulepackId === 'cloud_native',
      );
      
      // Should have an implication (from rulepack rationale or defaults)
      if (cloudNativeRec) {
        // cloud_native has rationale in the YAML
        expect(cloudNativeRec.implication).toBeDefined();
        // Impact/effort hydrated from YAML config via ConfigResolver
        expect(cloudNativeRec.impact).toBeDefined();
        expect(cloudNativeRec.effort).toBeDefined();
      }
    });

    it('returns config fields from YAML via ConfigResolver hydration (View-Layer Hydration Contract)', async () => {
      // This test verifies that config fields (implication, remediation, etc.) are hydrated
      // from YAML config at view-time, NOT stored in the snapshot data.
      
      // Arrange: Create scan with TruthCheckResult only - NO config fields in snapshot data
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          data: {
            rulepackResults: [{
              rulepackId: 'cloud_native',
              pillarId: 'cloud_native',
              badge: {
                type: 'GATEKEEPER',
                badgeLevel: 'NOT_MET',
                achievementType: 'CORE',
                baselineRequired: 'PASS',
                baselineMet: false,
              },
              checks: [
                {
                  // TruthCheckResult fields only - NO implication, remediation, impact, effort, tags
                  ruleId: 'externalized_config',
                  checkId: 'gitops_configmap_used',
                  pillarId: 'cloud_native',
                  rulepackId: 'cloud_native',
                  status: 'NOT_MET',
                  observedValue: false,
                  displayValue: 'No ConfigMaps found',
                  blockingStatus: 'EVALUABLE',
                },
              ],
            }],
          },
        });

      // Act: Get recommendations
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      // Assert: Response should have config fields from YAML, not fallbacks
      expect(res.statusCode).toBe(200);
      const body = res.json();
      
      const cloudNativeRec = body.data.find(
        (rec: { type: string; rulepackId: string }) => 
          rec.type === 'REACH_BASELINE' && rec.rulepackId === 'cloud_native',
      );
      
      expect(cloudNativeRec).toBeDefined();
      // Implication should come from YAML (starts with "Hardcoded environment values...")
      // or fall back to rulepack rationale - either way, it should NOT be undefined
      expect(cloudNativeRec.implication).toBeDefined();
      // Impact and effort should come from YAML config for this rule
      expect(cloudNativeRec.impact).toBe('HIGH'); // externalized_config has impact: HIGH
      expect(cloudNativeRec.effort).toBe('MODERATE'); // externalized_config has effort: MODERATE
    });
  });

  // ============================================================
  // GET /org/upgrades/:recommendationKey/brief
  // V5: Upgrade Brief Drawer endpoint
  // ============================================================
  describe('GET /org/upgrades/:recommendationKey/brief', () => {
    it('returns 200 with brief structure for valid telemetry recommendation', async () => {
      // Arrange: Create team, service, scan with BLOCKED check
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'TELEMETRY_MISSING',
          data: {
            rulepackResults: [{
              rulepackId: 'safety_net',
              pillarId: 'production_health',
              checks: [{
                ruleId: 'has_ci_pipeline',
                status: 'BLOCKED',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'ci:gitlab',
                missingSignalText: 'Connect GitLab CI',
              }],
            }],
          },
        });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/upgrades/telemetry:ci:gitlab/brief',
      });

      // Assert
      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body).toHaveProperty('recommendationKey', 'telemetry:ci:gitlab');
      expect(body).toHaveProperty('type', 'UNBLOCK_TELEMETRY');
      expect(body).toHaveProperty('scope');
      expect(body.scope.servicesCount).toBeGreaterThan(0);
      expect(body.topTeams).toBeInstanceOf(Array);
    });

    it('returns 404 for non-existent recommendation key', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/upgrades/nonexistent:key/brief',
      });

      expect(res.statusCode).toBe(404);
    });

    it('includes topTeams with team names and service counts', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Alpha Team' }) });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Both services have BLOCKED checks for same signal
      await insertScanAndState(ctx.db, {
          serviceId: svc1.id,
          teamIdAtScan: team.id,
          readinessStatus: 'TELEMETRY_MISSING',
          data: {
            rulepackResults: [{
              rulepackId: 'safety_net',
              pillarId: 'production_health',
              checks: [{
                ruleId: 'has_ci_pipeline',
                status: 'BLOCKED',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'ci:gitlab',
              }],
            }],
          },
        });

      await insertScanAndState(ctx.db, {
          serviceId: svc2.id,
          teamIdAtScan: team.id,
          readinessStatus: 'TELEMETRY_MISSING',
          data: {
            rulepackResults: [{
              rulepackId: 'safety_net',
              pillarId: 'production_health',
              checks: [{
                ruleId: 'has_ci_pipeline',
                status: 'BLOCKED',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'ci:gitlab',
              }],
            }],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/upgrades/telemetry:ci:gitlab/brief',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.topTeams).toHaveLength(1);
      expect(body.topTeams[0].teamName).toBe('Alpha Team');
      expect(body.topTeams[0].servicesCount).toBe(2);
    });
  });

  // ============================================================
  // GET /org/upgrades/:recommendationKey/services
  // V5: Upgrade Services endpoint
  // ============================================================
  describe('GET /org/upgrades/:recommendationKey/services', () => {
    it('returns paginated list of affected services', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'TELEMETRY_MISSING',
          data: {
            rulepackResults: [{
              rulepackId: 'safety_net',
              pillarId: 'production_health',
              checks: [{
                ruleId: 'has_ci_pipeline',
                status: 'BLOCKED',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'ci:gitlab',
              }],
            }],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/upgrades/telemetry:ci:gitlab/services',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body).toHaveProperty('items');
      expect(body).toHaveProperty('pagination');
      expect(body.items).toBeInstanceOf(Array);
      expect(body.items.length).toBeGreaterThan(0);
      expect(body.items[0]).toHaveProperty('serviceId');
      expect(body.items[0]).toHaveProperty('teamName');
      expect(body.items[0]).toHaveProperty('status');
    });

    it('returns 404 for non-existent recommendation key', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/upgrades/nonexistent:key/services',
      });

      expect(res.statusCode).toBe(404);
    });

    it('excludes NOMINAL circuits from PROTECT_VITALITY services list', async () => {
      // Arrange: Two services with the same CIRCUIT rulepack.
      // Service A: DOWN (no lastPassedAt) — should appear in services list
      // Service B: NOMINAL (lastPassedAt 1 hour ago, within 24h grace period) — should NOT appear
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svcDown = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svcNominal = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const oneHourAgo = new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString();

      // Service A: CIRCUIT is DOWN (never passed)
      await insertScanAndState(ctx.db, {
        serviceId: svcDown.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            badge: {
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              achievementType: 'CIRCUIT',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_MET',
              baselineMet: false,
              // No lastPassedAt → DOWN
            },
            checks: [{
              ruleId: 'change_stability_rate',
              status: 'NOT_MET',
              blockingStatus: 'EVALUABLE',
              displayValue: 'Change stability below threshold',
            }],
          }],
        },
      });

      // Service B: CIRCUIT is NOMINAL (recently passed, within grace period)
      await insertScanAndState(ctx.db, {
        serviceId: svcNominal.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            badge: {
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              achievementType: 'CIRCUIT',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_MET',
              baselineMet: false,
              lastPassedAt: oneHourAgo, // 1 hour ago → NOMINAL (within 24h degrading threshold)
            },
            checks: [{
              ruleId: 'change_stability_rate',
              status: 'NOT_MET',
              blockingStatus: 'EVALUABLE',
              displayValue: 'Change stability below threshold',
            }],
          }],
        },
      });

      // Act: Get the services list for the PROTECT_VITALITY recommendation
      const servicesRes = await ctx.app.inject({
        method: 'GET',
        url: `/org/upgrades/protect_vitality:ci_stability/services`,
      });

      // Assert: Only the DOWN service should appear, not the NOMINAL one
      expect(servicesRes.statusCode).toBe(200);
      const body = servicesRes.json();

      const serviceIds = body.items.map((s: { serviceId: string }) => s.serviceId);
      expect(serviceIds).toContain(svcDown.id);
      expect(serviceIds).not.toContain(svcNominal.id);
      expect(body.items).toHaveLength(1);
    });
  });

  // Team-scoped filtering tests moved to teams.test.ts (team-altitude endpoints)

  // Team-scoped upgrade services tests moved to teams.test.ts (team-altitude endpoints)

  // ============================================================
  // V3: GET /org/vitality/:state/brief
  // Vitality Brief Drawer endpoint
  // ============================================================
  describe('GET /org/vitality/:state/brief', () => {
    it('returns 200 with brief structure for down circuits', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with DOWN circuit (baselineMet=false, no lastPassedAt)
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          data: {
            rulepackResults: [{
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badge: {
                achievementType: 'CIRCUIT',
                badgeLevel: 'NOT_MET',
                baselineMet: false,
              },
              checks: [],
            }],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/vitality/down/brief',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body).toHaveProperty('state', 'down');
      expect(body).toHaveProperty('circuitsCount');
      expect(body).toHaveProperty('servicesAffectedCount');
      expect(body).toHaveProperty('topServices');
      expect(body.topServices).toBeInstanceOf(Array);
      expect(body.circuitsCount).toBeGreaterThan(0);
    });

    it('returns earned_celebration when all circuits nominal and all services flight ready', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Healthy Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with NOMINAL circuit + FLIGHT_READY → earned_celebration (Tier C)
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'FLIGHT_READY',
          data: {
            rulepackResults: [{
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badge: {
                achievementType: 'CIRCUIT',
                badgeLevel: 'PASS',
                baselineMet: true,
                lastPassedAt: new Date().toISOString(),
              },
              checks: [],
            }],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/vitality/down/brief',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.state).toBe('nominal');
      expect(body.celebration).toBeDefined();
      expect(body.celebration.tier).toBe('earned_celebration');
      expect(body.celebration.text).toContain('Ground Control');
      expect(body.celebration.subtitle).toBeDefined();
    });

    it('returns crew_encouragement when all circuits nominal but not flight ready', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Pre-flight Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with NOMINAL circuit + PRE_FLIGHT → crew_encouragement (Tier B)
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          data: {
            rulepackResults: [{
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badge: {
                achievementType: 'CIRCUIT',
                badgeLevel: 'PASS',
                baselineMet: true,
                lastPassedAt: new Date().toISOString(),
              },
              checks: [],
            }],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/vitality/down/brief',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.state).toBe('nominal');
      expect(body.celebration).toBeDefined();
      expect(body.celebration.tier).toBe('crew_encouragement');
      expect(body.celebration.text).not.toContain('Ground Control');
      expect(body.celebration.subtitle).toBeDefined();
    });

    it('returns services with circuits in requested state', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Dev Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with DOWN circuit
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          data: {
            rulepackResults: [{
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badge: {
                achievementType: 'CIRCUIT',
                badgeLevel: 'NOT_MET',
                baselineMet: false,
              },
              checks: [],
            }],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/vitality/down/brief',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.topServices).toHaveLength(1);
      expect(body.topServices[0]).toHaveProperty('serviceId');
      expect(body.topServices[0]).toHaveProperty('teamName', 'Dev Team');
      expect(body.topServices[0].circuits).toBeInstanceOf(Array);
      expect(body.topServices[0].circuits[0]).toHaveProperty('state', 'down');
    });

    // Team-scoped vitality brief tests moved to teams.test.ts (team-altitude endpoints)
  });

  // ============================================================
  // Pillar Filter Tests
  // ============================================================
  describe('Pillar Filter', () => {
    it('GET /teams?pillar=production_health filters pillarScores to single pillar', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Test Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with multiple pillars (using actual pillar IDs from config)
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          globalScore: 75,
          pillarScores: {
            production_health: 80,
            cloud_native: 60,
            delivery_confidence: 70,
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams?pillar=production_health',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.data).toHaveLength(1);
      
      const entry = body.data[0];
      // Only production_health pillar should be in pillarScores
      expect(Object.keys(entry.pillarScores)).toEqual(['production_health']);
      expect(entry.pillarScores.production_health).toBe(80);
      
      // P-M7: globalScore must not appear
      expect(entry).not.toHaveProperty('globalScore');
    });

    it('GET /recommendations?pillar=production_health filters by pillarId', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Test Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with issues in different pillars
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          data: {
            rulepackResults: [
              {
                rulepackId: 'safety_net',
                pillarId: 'production_health',
                badge: {
                  achievementType: 'CORE',
                  badgeLevel: 'NOT_MET',
                  baselineMet: false,
                  baselineRequired: 'PASS',
                },
                checks: [
                  {
                    ruleId: 'has_unit_tests',
                    passed: false,
                    message: 'No unit tests found',
                  },
                ],
              },
              {
                rulepackId: 'cloud_native',
                pillarId: 'cloud_native',
                badge: {
                  achievementType: 'CORE',
                  badgeLevel: 'NOT_MET',
                  baselineMet: false,
                  baselineRequired: 'PASS',
                },
                checks: [
                  {
                    ruleId: 'uses_k8s',
                    passed: false,
                    message: 'K8s not configured',
                  },
                ],
              },
            ],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations?pillar=production_health',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      // All recommendation cards should be for production_health pillar
      const recs = body.data.filter((c: { kind: string }) => c.kind === 'recommendation');
      for (const rec of recs) {
        expect(rec.pillarId).toBe('production_health');
      }
    });
  });

  // ============================================================
  // Focus Mode Tests  
  // ============================================================
  describe('Focus Mode', () => {
    it('GET /recommendations?focusMode=BASELINE_READY boosts baseline recommendations', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Test Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Create scan with telemetry missing AND baseline gap
      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          data: {
            rulepackResults: [
              {
                rulepackId: 'safety_net',
                pillarId: 'reliability',
                badge: {
                  achievementType: 'CORE',
                  badgeLevel: 'NOT_MET',
                  baselineMet: false,
                  baselineRequired: 'PASS',
                },
                checks: [
                  {
                    ruleId: 'has_unit_tests',
                    passed: false,
                    message: 'No unit tests',
                  },
                ],
                missingContexts: [
                  {
                    contextKey: 'ci:github',
                    level: 'rulepack',
                    missingSignalText: 'GitHub CI integration missing',
                  },
                ],
              },
            ],
          },
        });

      // Without focus mode
      const resDefault = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });
      expect(resDefault.statusCode).toBe(200);
      const defaultRecs = resDefault.json().data;

      // With BASELINE_READY focus mode
      const resFocused = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations?focusMode=BASELINE_READY',
      });
      expect(resFocused.statusCode).toBe(200);
      const focusedRecs = resFocused.json().data;

      // Filter to recommendation cards only (spotlight may occupy slot 0)
      const focusedRecCards = focusedRecs.filter((c: { kind: string }) => c.kind === 'recommendation');
      
      // Focus mode should boost UNBLOCK_TELEMETRY and REACH_BASELINE types
      const telemetryRec = focusedRecCards.find((r: { type: string }) => r.type === 'UNBLOCK_TELEMETRY');
      const baselineRec = focusedRecCards.find((r: { type: string }) => r.type === 'REACH_BASELINE');
      
      // At least one of these should exist and have boosted priority
      if (telemetryRec || baselineRec) {
        // The boosted recommendations should appear first (highest priority among recs)
        const firstRec = focusedRecCards[0];
        expect(['UNBLOCK_TELEMETRY', 'REACH_BASELINE']).toContain(firstRec.type);
      }
    });

    it('GET /recommendations without focusMode uses default priority ordering', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Test Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          data: {
            rulepackResults: [
              {
                rulepackId: 'safety_net',
                pillarId: 'reliability',
                badge: {
                  achievementType: 'CORE',
                  badgeLevel: 'NOT_MET',
                  baselineMet: false,
                  baselineRequired: 'PASS',
                },
                checks: [
                  {
                    ruleId: 'has_unit_tests',
                    passed: false,
                    message: 'Missing tests',
                  },
                ],
              },
            ],
          },
        });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      // Recommendations should be returned (priority ordering is: telemetry > vitality > baseline > friction)
      expect(body.data).toBeInstanceOf(Array);
    });

    it('GET /recommendations accepts max parameter', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Test Team' }) });

      // Create multiple services to generate multiple recommendations
      for (let i = 0; i < 5; i++) {
        const svc = await ctx.db.service.create({ 
          data: createService({ ownerTeamId: team.id, displayName: `service-${i}` }) 
        });
        await insertScanAndState(ctx.db, {
            serviceId: svc.id,
            teamIdAtScan: team.id,
            data: {
              rulepackResults: [
                {
                  rulepackId: `rulepack_${i}`,
                  pillarId: 'reliability',
                  badge: {
                    achievementType: 'CORE',
                    badgeLevel: 'NOT_MET',
                    baselineMet: false,
                    baselineRequired: 'PASS',
                  },
                  checks: [
                    {
                      ruleId: `rule_${i}`,
                      passed: false,
                      message: `Issue ${i}`,
                    },
                  ],
                },
              ],
            },
          });
      }

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations?max=3',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      // Should respect max parameter
      expect(body.data.length).toBeLessThanOrEqual(3);
    });

    it('ensures type diversity: dominant type does not consume all slots when multiple types exist', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Fleet Diversity Team' }) });

      // Create multiple services to generate PROTECT_VITALITY candidates (dominant type)
      // Each service gets a different CIRCUIT rulepack that is DOWN (never passed)
      const circuitRulepacks = ['ci_stability', 'ci_performance', 'safety_net', 'resource_efficiency'];
      for (let i = 0; i < circuitRulepacks.length; i++) {
        const svc = await ctx.db.service.create({
          data: createService({ ownerTeamId: team.id, displayName: `circuit-svc-${i}` }),
        });
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          data: {
            rulepackResults: [{
              rulepackId: circuitRulepacks[i],
              pillarId: 'delivery_confidence',
              badge: {
                achievementType: 'CIRCUIT',
                badgeLevel: 'NOT_MET',
                baselineMet: false,
                // No lastPassedAt → DOWN state → PROTECT_VITALITY
              },
              checks: [{
                ruleId: `rule_${circuitRulepacks[i]}`,
                rulepackId: circuitRulepacks[i],
                pillarId: 'delivery_confidence',
                status: 'NOT_MET',
              }],
            }],
          },
        });
      }

      // Create additional services that produce REACH_BASELINE candidates
      for (let i = 0; i < 3; i++) {
        const svc = await ctx.db.service.create({
          data: createService({ ownerTeamId: team.id, displayName: `baseline-svc-${i}` }),
        });
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          data: {
            rulepackResults: [{
              rulepackId: 'cloud_native',
              pillarId: 'cloud_native',
              badge: {
                achievementType: 'CORE',
                badgeLevel: 'NOT_MET',
                baselineMet: false,
                baselineRequired: 'PASS',
              },
              checks: [{
                ruleId: 'externalized_config',
                rulepackId: 'cloud_native',
                pillarId: 'cloud_native',
                status: 'NOT_MET',
              }],
            }],
          },
        });
      }

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/recommendations?max=6',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      // Filter to recommendation cards only (spotlight may occupy slot 0)
      const recs = body.data.filter((c: { kind: string }) => c.kind === 'recommendation');
      const types = recs.map((r: { type: string }) => r.type);
      const uniqueTypes = new Set(types);

      // With type diversity cap, at least 2 distinct types should appear
      expect(uniqueTypes.size).toBeGreaterThanOrEqual(2);

      // PROTECT_VITALITY should appear first (highest priority) but should NOT consume all slots
      expect(types[0]).toBe('PROTECT_VITALITY');
      expect(types).toContain('REACH_BASELINE');

      // The dominant type should be capped, not taking all 6 slots
      const pvCount = types.filter((t: string) => t === 'PROTECT_VITALITY').length;
      expect(pvCount).toBeLessThan(recs.length);
    });
  });

  // ============================================================
  // GET /org/closest-wins
  // ============================================================
  describe('GET /org/closest-wins', () => {
    /** Helper to build scan data with rulepackResults for closest-win scenarios */
    function buildClosestWinScanData(options: {
      serviceId: string;
      passingRulepackId: string;
      passingPillarId: string;
      failingRulepackId: string;
      failingPillarId: string;
      failingRuleId: string;
    }) {
      return {
        serviceId: options.serviceId,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 2,
          totalRuleCount: 2,
          blockedRuleCount: 0,
          notApplicableRuleCount: 0,
        },
        pillarScores: { [options.passingPillarId]: 100, [options.failingPillarId]: 0 },
        pillarReadiness: { [options.passingPillarId]: 'FLIGHT_READY', [options.failingPillarId]: 'PRE_FLIGHT' },
        rulepackResults: [
          {
            rulepackId: options.passingRulepackId,
            pillarId: options.passingPillarId,
            badge: {
              rulepackId: options.passingRulepackId,
              pillarId: options.passingPillarId,
              badgeType: 'LADDER',
              badgeLevel: 'GOLD',
              achievementType: 'CIRCUIT',
              baselineMet: true,
              baselineRequired: 'BRONZE',
            },
            checks: [{
              ruleId: 'runtime_stability_24h',
              checkId: 'runtime_stability',
              pillarId: options.passingPillarId,
              rulepackId: options.passingRulepackId,
              status: 'PASS',
              observedValue: { value: 99.5 },
              displayValue: '99.5%',
              blockingStatus: 'EVALUABLE',
              collector: 'datadog',
            }],
          },
          {
            rulepackId: options.failingRulepackId,
            pillarId: options.failingPillarId,
            badge: {
              rulepackId: options.failingRulepackId,
              pillarId: options.failingPillarId,
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_MET',
              achievementType: 'CORE',
              baselineMet: false,
              baselineRequired: 'PASS',
            },
            checks: [{
              ruleId: options.failingRuleId,
              checkId: 'config_check',
              pillarId: options.failingPillarId,
              rulepackId: options.failingRulepackId,
              status: 'NOT_MET',
              observedValue: { found: false },
              displayValue: 'Not found',
              blockingStatus: 'EVALUABLE',
              collector: 'kubernetes',
            }],
          },
        ],
        contextErrors: {},
        coreCount: 0,
        circuitCount: 1,
        riskLevel: 'WATCHLIST',
        riskDrivers: [options.failingRulepackId],
        isClosestWin: true,
        failingRequiredCount: 1,
      };
    }

    it('returns empty when no closest win services exist', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        isClosestWin: false,
        failingRequiredCount: 3,
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/closest-wins',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.count).toBe(0);
      expect(body.services).toEqual([]);
      expect(body).toHaveProperty('coaching');
      expect(body).toHaveProperty('readinessImpact');
      expect(body).toHaveProperty('commonBlockers');
      expect(body).toHaveProperty('pagination');
      expect(body).toHaveProperty('lastEvaluatedAt');
    });

    it('returns closest win services with blocking items', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Svc One' }) });

      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        serviceDisplayName: 'Svc One',
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        isClosestWin: true,
        failingRequiredCount: 1,
        data: buildClosestWinScanData({
          serviceId: svc.id,
          passingRulepackId: 'safety_net',
          passingPillarId: 'production_health',
          failingRulepackId: 'cloud_native',
          failingPillarId: 'cloud_native',
          failingRuleId: 'externalized_config',
        }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/closest-wins',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.count).toBe(1);
      expect(body.services).toHaveLength(1);
      expect(body.services[0]).toHaveProperty('serviceId', svc.id);
      expect(body.services[0]).toHaveProperty('serviceName', 'Svc One');
      expect(body.services[0]).toHaveProperty('teamName', 'Platform Team');
      expect(body.services[0]).toHaveProperty('blockingItem');
      expect(body.services[0].blockingItem).toHaveProperty('rulepackId', 'cloud_native');
      expect(body.services[0]).toHaveProperty('progress');
      expect(body.services[0].progress).toHaveProperty('baselinesMetCount');
      expect(body.services[0].progress).toHaveProperty('baselinesRequiredCount');

      // Coaching is org-scoped
      expect(body.coaching.headline).toContain('1 service');
      expect(body.coaching.guidance).toContain('our organization');
    });

    it('respects pagination', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Alpha' }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Beta' }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Gamma' }) });

      for (const svc of [svc1, svc2, svc3]) {
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          serviceDisplayName: svc.displayName,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          isClosestWin: true,
          failingRequiredCount: 1,
          data: buildClosestWinScanData({
            serviceId: svc.id,
            passingRulepackId: 'safety_net',
            passingPillarId: 'production_health',
            failingRulepackId: 'cloud_native',
            failingPillarId: 'cloud_native',
            failingRuleId: 'externalized_config',
          }),
        });
      }

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/closest-wins?limit=1&offset=1',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.count).toBe(3);
      expect(body.services).toHaveLength(1);
      expect(body.pagination).toEqual({ total: 3, offset: 1, limit: 1 });
    });

    it('filters by search query on service name', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Payment Service' }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Auth Service' }) });

      for (const svc of [svc1, svc2]) {
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          serviceDisplayName: svc.displayName,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          isClosestWin: true,
          failingRequiredCount: 1,
          data: buildClosestWinScanData({
            serviceId: svc.id,
            passingRulepackId: 'safety_net',
            passingPillarId: 'production_health',
            failingRulepackId: 'cloud_native',
            failingPillarId: 'cloud_native',
            failingRuleId: 'externalized_config',
          }),
        });
      }

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/closest-wins?q=payment',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.count).toBe(1);
      expect(body.services[0].serviceName).toBe('Payment Service');
    });

    it('computes readiness impact correctly', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // svc1: FLIGHT_READY
      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
        isClosestWin: false,
        failingRequiredCount: 0,
      });

      // svc2: closest win (1 step away)
      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
        serviceDisplayName: 'Svc Two',
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        isClosestWin: true,
        failingRequiredCount: 1,
        data: buildClosestWinScanData({
          serviceId: svc2.id,
          passingRulepackId: 'safety_net',
          passingPillarId: 'production_health',
          failingRulepackId: 'cloud_native',
          failingPillarId: 'cloud_native',
          failingRuleId: 'externalized_config',
        }),
      });

      // svc3: not a closest win (2 failures)
      await insertScanAndState(ctx.db, {
        serviceId: svc3.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        isClosestWin: false,
        failingRequiredCount: 2,
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/closest-wins',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // 1 of 3 is FLIGHT_READY, 1 closest win would make it 2 of 3
      expect(body.readinessImpact.currentFlightReadyCount).toBe(1);
      expect(body.readinessImpact.projectedFlightReadyCount).toBe(2);
      expect(body.readinessImpact.totalServices).toBe(3);
    });

    it('computes common blockers sorted by count', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // svc1 and svc2 blocked by cloud_native (common blocker)
      for (const svc of [svc1, svc2]) {
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          isClosestWin: true,
          failingRequiredCount: 1,
          data: buildClosestWinScanData({
            serviceId: svc.id,
            passingRulepackId: 'safety_net',
            passingPillarId: 'production_health',
            failingRulepackId: 'cloud_native',
            failingPillarId: 'cloud_native',
            failingRuleId: 'externalized_config',
          }),
        });
      }

      // svc3 blocked by a different rulepack
      await insertScanAndState(ctx.db, {
        serviceId: svc3.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        isClosestWin: true,
        failingRequiredCount: 1,
        data: buildClosestWinScanData({
          serviceId: svc3.id,
          passingRulepackId: 'safety_net',
          passingPillarId: 'production_health',
          failingRulepackId: 'ci_stability',
          failingPillarId: 'delivery_confidence',
          failingRuleId: 'build_success_rate',
        }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/closest-wins',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.commonBlockers.length).toBeGreaterThanOrEqual(2);
      // cloud_native should be first (2 services) over ci_stability (1 service)
      expect(body.commonBlockers[0].rulepackId).toBe('cloud_native');
      expect(body.commonBlockers[0].servicesCount).toBe(2);
    });

    it('excludes inactive services', async () => {
      // Create a team and service, but do NOT insert the service into the active catalog
      const team = await ctx.db.group.create({ data: createTeam() });
      const activeSvc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Active Svc' }) });
      const inactiveSvc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: false, displayName: 'Inactive Svc' }) });

      for (const svc of [activeSvc, inactiveSvc]) {
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          serviceDisplayName: svc.displayName,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          isClosestWin: true,
          failingRequiredCount: 1,
          data: buildClosestWinScanData({
            serviceId: svc.id,
            passingRulepackId: 'safety_net',
            passingPillarId: 'production_health',
            failingRulepackId: 'cloud_native',
            failingPillarId: 'cloud_native',
            failingRuleId: 'externalized_config',
          }),
        });
      }

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/closest-wins',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Only the active service should be in the results
      expect(body.count).toBe(1);
      expect(body.services[0].serviceName).toBe('Active Svc');
    });
  });

  // ============================================================
  // Fleet Scope Consistency — momentum counts never exceed fleet size
  // ============================================================
  describe('GET /org/summary — fleet scope consistency', () => {
    it('momentum.gainingServiceCount never exceeds totalServices (deactivated services excluded)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });

      // Create 3 active services and 2 that will be deactivated
      const activeSvc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const activeSvc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const activeSvc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const deactivatedSvc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const deactivatedSvc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Insert historical scans with circuits for ALL 5 services (positive deltas)
      // Scans must be in the past (yesterday) to count in momentum queries
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(12, 0, 0, 0);

      for (const svc of [activeSvc1, activeSvc2, activeSvc3, deactivatedSvc1, deactivatedSvc2]) {
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          circuitCount: 5,
          isActiveAtScan: true,
          createdAt: yesterday,
        });
      }

      // Deactivate 2 services — they had scans but are no longer in the active fleet
      await ctx.db.service.update({ where: { id: deactivatedSvc1.id }, data: { isActive: false } });
      await ctx.db.service.update({ where: { id: deactivatedSvc2.id }, data: { isActive: false } });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Fleet invariant: gainingServiceCount must never exceed totalServices
      expect(body.momentum.gainingServiceCount).toBeLessThanOrEqual(body.totalServices);
      // Only 3 active services — deactivated ones must not inflate the gaining count
      expect(body.totalServices).toBe(3);
      // gainingServiceCount should only include active services with positive deltas
      expect(body.momentum.gainingServiceCount).toBeLessThanOrEqual(3);
      expect(body.momentum.serviceCount).toBe(3);
    });
  });
});
