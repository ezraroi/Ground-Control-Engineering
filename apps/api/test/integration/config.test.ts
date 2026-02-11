// apps/api/test/integration/config.test.ts
// Config endpoints integration tests

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildTestApp, type TestAppContext } from '../helpers/test-app.js';

describe('Config API', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await buildTestApp();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  describe('GET /config/pillars', () => {
    it('returns pillar definitions', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/pillars',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.data).toBeInstanceOf(Array);
      expect(body.data.length).toBeGreaterThan(0);
      
      // Verify pillar shape
      const pillar = body.data[0];
      expect(pillar).toHaveProperty('id');
      expect(pillar).toHaveProperty('name');
      expect(pillar).toHaveProperty('description');
    });

    it('returns pillars in order', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/pillars',
      });

      const body = res.json();
      expect(body.data).toBeInstanceOf(Array);
      expect(body.data.length).toBe(4);
    });
  });

  describe('GET /config/rulepacks', () => {
    it('returns rulepack definitions', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/rulepacks',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.data).toBeInstanceOf(Array);
      expect(body.data.length).toBeGreaterThan(0);
      
      // Verify rulepack shape
      const rulepack = body.data[0];
      expect(rulepack).toHaveProperty('id');
      expect(rulepack).toHaveProperty('name');
      expect(rulepack).toHaveProperty('description');
      expect(rulepack).toHaveProperty('pillarId');
      expect(rulepack).toHaveProperty('badgeType');
      expect(rulepack).toHaveProperty('ruleCount');
    });

    it('rulepacks reference valid pillars', async () => {
      const [pillarsRes, rulepacksRes] = await Promise.all([
        ctx.app.inject({ method: 'GET', url: '/config/pillars' }),
        ctx.app.inject({ method: 'GET', url: '/config/rulepacks' }),
      ]);

      const pillarIds = new Set(
        pillarsRes.json().data.map((p: { id: string }) => p.id)
      );
      
      const rulepacks = rulepacksRes.json().data;
      for (const rp of rulepacks) {
        expect(pillarIds.has(rp.pillarId)).toBe(true);
      }
    });
  });

  describe('GET /config/focus-modes', () => {
    it('returns focus mode definitions with label and description', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/focus-modes',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.data).toBeInstanceOf(Array);
      expect(body.data.length).toBeGreaterThan(0);

      // Verify shape: each focus mode has id, label, description
      for (const fm of body.data) {
        expect(fm).toHaveProperty('id');
        expect(fm).toHaveProperty('label');
        expect(fm).toHaveProperty('description');
        expect(typeof fm.id).toBe('string');
        expect(typeof fm.label).toBe('string');
        expect(typeof fm.description).toBe('string');
        expect(fm.label.length).toBeGreaterThan(0);
      }
    });

    it('includes known focus mode IDs', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/focus-modes',
      });

      const ids = res.json().data.map((fm: { id: string }) => fm.id);
      expect(ids).toContain('BASELINE_READY');
    });
  });

  describe('GET /config/vocabulary', () => {
    it('returns all vocabulary categories', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/vocabulary',
      });

      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body).toHaveProperty('checkStatuses');
      expect(body).toHaveProperty('upgradeTypes');
      expect(body).toHaveProperty('readinessStates');
      expect(body).toHaveProperty('circuitStates');
      expect(body).toHaveProperty('coreStates');
      expect(body).toHaveProperty('protocolStates');
      expect(body).toHaveProperty('badgeTypes');
      expect(body).toHaveProperty('impactLevels');
      expect(body).toHaveProperty('effortLevels');
      expect(body).toHaveProperty('coachingTopics');
    });

    it('each entry has id, label, and description', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/vocabulary',
      });

      const body = res.json();
      const allEntries = [
        ...body.checkStatuses,
        ...body.upgradeTypes,
        ...body.readinessStates,
        ...body.circuitStates,
        ...body.coreStates,
        ...body.protocolStates,
        ...body.badgeTypes,
        ...body.impactLevels,
        ...body.effortLevels,
      ];

      for (const entry of allEntries) {
        expect(entry).toHaveProperty('id');
        expect(entry).toHaveProperty('label');
        expect(entry).toHaveProperty('description');
        expect(typeof entry.id).toBe('string');
        expect(typeof entry.label).toBe('string');
        expect(typeof entry.description).toBe('string');
      }
    });

    it('upgrade types cover all known types', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/vocabulary',
      });

      const ids = res.json().upgradeTypes.map((e: { id: string }) => e.id);
      expect(ids).toContain('UNBLOCK_TELEMETRY');
      expect(ids).toContain('REACH_BASELINE');
      expect(ids).toContain('PROTECT_VITALITY');
      expect(ids).toContain('REDUCE_FRICTION');
      expect(ids).toContain('OPTIMIZE');
    });

    it('readiness states cover all known states', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/vocabulary',
      });

      const ids = res.json().readinessStates.map((e: { id: string }) => e.id);
      expect(ids).toContain('flight_ready');
      expect(ids).toContain('preflight');
      expect(ids).toContain('telemetry_missing');
    });

    it('check statuses cover all known statuses', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/vocabulary',
      });

      const ids = res.json().checkStatuses.map((e: { id: string }) => e.id);
      expect(ids).toContain('PASS');
      expect(ids).toContain('NOT_MET');
      expect(ids).toContain('WARN');
      expect(ids).toContain('ERROR');
    });

    it('coaching topics cover all known topics', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/config/vocabulary',
      });

      const body = res.json();
      const ids = body.coachingTopics.map((e: { id: string }) => e.id);
      expect(ids).toContain('signalCoverage');
      expect(ids).toContain('evaluationCoverage');
      expect(ids).toContain('closestWins');
      expect(ids).toContain('nominalCircuits');

      for (const entry of body.coachingTopics) {
        expect(entry).toHaveProperty('id');
        expect(entry).toHaveProperty('label');
        expect(entry).toHaveProperty('description');
        expect(entry).toHaveProperty('shortDescription');
        expect(typeof entry.shortDescription).toBe('string');
        expect(entry.shortDescription.length).toBeGreaterThan(0);
      }
    });
  });

});
