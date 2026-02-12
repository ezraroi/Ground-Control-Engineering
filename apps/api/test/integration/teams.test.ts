// apps/api/test/integration/teams.test.ts
// Teams API integration tests

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { buildTestApp, type TestAppContext } from '../helpers/test-app.js';
import { resetDatabase, insertScanAndState } from '../helpers/db.js';
import { createTeam, createGroup, createService } from '../helpers/factories.js';

// URL-encode IDs that contain special characters (colons, slashes)
const encodeId = (id: string) => encodeURIComponent(id);

describe('Teams API', () => {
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
  // GET /teams
  // ============================================================
  describe('GET /teams', () => {
    it('returns empty list when no teams exist', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/teams',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual([]);
    });

    it('returns only teams (not groups)', async () => {
      // Create both teams and groups
      await ctx.db.group.create({ data: createTeam({ id: 'my-team', displayName: 'My Team' }) });
      await ctx.db.group.create({ data: createGroup({ id: 'my-group', displayName: 'My Group' }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/teams',
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      expect(body.data).toHaveLength(1);
      expect(body.data[0].displayName).toBe('My Team');
    });

    it('excludes inactive teams', async () => {
      await ctx.db.group.create({ data: createTeam({ isActive: true }) });
      await ctx.db.group.create({ data: createTeam({ isActive: false }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/teams',
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toHaveLength(1);
    });

    it('returns teams sorted by displayName', async () => {
      await ctx.db.group.create({ data: createTeam({ displayName: 'Zebra Team' }) });
      await ctx.db.group.create({ data: createTeam({ displayName: 'Alpha Team' }) });
      await ctx.db.group.create({ data: createTeam({ displayName: 'Beta Team' }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/teams',
      });

      const displayNames = res.json().data.map((t: { displayName: string }) => t.displayName);
      expect(displayNames).toEqual(['Alpha Team', 'Beta Team', 'Zebra Team']);
    });

    it('returns team with correct shape', async () => {
      await ctx.db.group.create({
        data: createTeam({
          id: 'platform-team',
          displayName: 'Platform Team',
        }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/teams',
      });

      const team = res.json().data[0];
      expect(team).toHaveProperty('id', 'platform-team');
      expect(team).toHaveProperty('displayName', 'Platform Team');
    });
  });

  // ============================================================
  // GET /teams/:id
  // ============================================================
  describe('GET /teams/:id', () => {
    it('returns 404 for non-existent team', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId('does-not-exist')}`,
      });

      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ error: 'Not found' });
    });

    it('returns 404 for inactive team', async () => {
      const team = await ctx.db.group.create({
        data: createTeam({ isActive: false }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns 404 for group (not team)', async () => {
      const group = await ctx.db.group.create({ data: createGroup() });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(group.id)}`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns team details', async () => {
      const team = await ctx.db.group.create({
        data: createTeam({
          id: 'platform-team',
          displayName: 'Platform Team',
        }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}`,
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        id: 'platform-team',
        displayName: 'Platform Team',
      });
    });
  });

  // ============================================================
  // GET /teams/:id/services
  // ============================================================
  describe('GET /teams/:id/services', () => {
    it('returns 404 for non-existent team', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId('does-not-exist')}/services`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns empty list when team has no services', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services`,
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual([]);
    });

    it('returns only services owned by the team', async () => {
      const team1 = await ctx.db.group.create({ data: createTeam() });
      const team2 = await ctx.db.group.create({ data: createTeam() });

      await ctx.db.service.create({
        data: createService({ ownerTeamId: team1.id, id: 'team1-svc', displayName: 'Team 1 Service' }),
      });
      await ctx.db.service.create({
        data: createService({ ownerTeamId: team2.id, id: 'team2-svc', displayName: 'Team 2 Service' }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team1.id)}/services`,
      });

      expect(res.statusCode).toBe(200);
      
      const services = res.json().data;
      expect(services).toHaveLength(1);
      expect(services[0].displayName).toBe('Team 1 Service');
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
        url: `/teams/${encodeId(team.id)}/services`,
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toHaveLength(1);
    });

    it('returns services with correct shape', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      await ctx.db.service.create({
        data: createService({
          ownerTeamId: team.id,
          id: 'my-service',
          displayName: 'My Service',
          repoRef: 'repository:default/my-repo',
          lifecycle: 'production',
          language: 'Go',
        }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services`,
      });

      expect(res.statusCode).toBe(200);
      const service = res.json().data[0];
      expect(service).toMatchObject({
        id: 'my-service',
        displayName: 'My Service',
        ownerTeamId: team.id,
        repoRef: 'repository:default/my-repo',
        lifecycle: 'production',
        language: 'Go',
      });
    });
  });

  // ============================================================
  // GET /teams/:id/recommendations
  // ============================================================
  describe('GET /teams/:id/recommendations', () => {
    it('returns 404 for non-existent team', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId('does-not-exist')}/recommendations`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns empty recommendations when team has no scans', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/recommendations`,
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().recommendations).toEqual([]);
    });

    it('returns recommendations with recommendationKey field for UNBLOCK_TELEMETRY', async () => {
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
              status: 'ERROR',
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
        url: `/teams/${encodeId(team.id)}/recommendations`,
      });

      // Assert
      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.recommendations).toBeDefined();
      expect(body.recommendations.length).toBeGreaterThan(0);

      // Verify recommendationKey format for UNBLOCK_TELEMETRY (format: telemetry:<missingContextKey>)
      const telemetryRec = body.recommendations.find(
        (r: { type: string }) => r.type === 'UNBLOCK_TELEMETRY'
      );
      expect(telemetryRec).toBeDefined();
      expect(telemetryRec).toHaveProperty('recommendationKey');
      // Key format: telemetry:<missingContextKey> (e.g., telemetry:ci:gitlab)
      expect(telemetryRec.recommendationKey).toBe('telemetry:ci:gitlab');
    });

    it('UNBLOCK_TELEMETRY recommendationKey can fetch upgrade brief (e2e flow)', async () => {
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
              status: 'ERROR',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'ci:gitlab',
              missingSignalText: 'Connect GitLab CI',
            }],
          }],
        },
      });

      // Act 1: Get recommendations from team upgrades
      const upgradesRes = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/recommendations`,
      });

      expect(upgradesRes.statusCode).toBe(200);
      const upgradesBody = upgradesRes.json();
      const telemetryRec = upgradesBody.recommendations.find(
        (r: { type: string }) => r.type === 'UNBLOCK_TELEMETRY'
      );
      expect(telemetryRec).toBeDefined();

      // Act 2: Use the recommendationKey to fetch the upgrade brief
      const briefRes = await ctx.app.inject({
        method: 'GET',
        url: `/org/upgrades/${encodeURIComponent(telemetryRec.recommendationKey)}/brief?teamId=${encodeId(team.id)}&type=UNBLOCK_TELEMETRY`,
      });

      // Assert: Brief should return successfully (not 404)
      expect(briefRes.statusCode).toBe(200);
      const briefBody = briefRes.json();
      expect(briefBody).toHaveProperty('recommendationKey', telemetryRec.recommendationKey);
      expect(briefBody).toHaveProperty('type', 'UNBLOCK_TELEMETRY');
      expect(briefBody.scope.servicesCount).toBeGreaterThan(0);
    });

    it('returns recommendations with recommendationKey field for REACH_BASELINE', async () => {
      // Arrange: Create team, service, scan with FAIL check
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badge: {
              rulepackId: 'safety_net',
              pillarId: 'production_health',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_MET',
              baselineRequired: 'PASS',
              baselineMet: false,
            },
            checks: [{
              ruleId: 'probes_configured',
              status: 'NOT_MET',
              blockingStatus: 'EVALUABLE',
              displayValue: 'No probes configured',
              implication: 'Pods may be killed incorrectly',
              remediation: 'Add readiness and liveness probes',
              impact: 'HIGH',
              effort: 'SMALL',
            }],
          }],
        },
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/recommendations`,
      });

      // Assert
      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.recommendations).toBeDefined();
      expect(body.recommendations.length).toBeGreaterThan(0);

      // Verify recommendationKey format for REACH_BASELINE (format: reach_baseline:<rulepackId>)
      const baselineRec = body.recommendations.find(
        (r: { type: string }) => r.type === 'REACH_BASELINE'
      );
      expect(baselineRec).toBeDefined();
      expect(baselineRec).toHaveProperty('recommendationKey');
      // Key format: reach_baseline:<rulepackId> (e.g., reach_baseline:safety_net)
      expect(baselineRec.recommendationKey).toBe('reach_baseline:safety_net');
    });

    it('does not return duplicate recommendations for the same failing rule', async () => {
      // Arrange: Create a scan where a rule:
      // 1. Blocks baseline (baselineMet=false)
      // 2. Is high-impact/low-effort (would qualify for REDUCE_FRICTION)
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
            checks: [{
              ruleId: 'readme_has_structure',
              status: 'NOT_MET',
              blockingStatus: 'EVALUABLE',
              displayValue: 'README missing structure',
              implication: 'AI tools cannot understand the service',
              remediation: 'Add a what-it-does section',
              impact: 'HIGH',
              effort: 'SMALL', // High-impact, low-effort = would qualify for REDUCE_FRICTION
            }],
          }],
        },
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/recommendations`,
      });

      // Assert: The rule should appear only ONCE (as REACH_BASELINE, not also as REDUCE_FRICTION)
      expect(res.statusCode).toBe(200);
      const body = res.json();
      
      const ruleRecommendations = body.recommendations.filter(
        (r: { ruleId?: string }) => r.ruleId === 'readme_has_structure'
      );

      expect(ruleRecommendations).toHaveLength(1);
      expect(ruleRecommendations[0].type).toBe('REACH_BASELINE');
    });

    it('deduplicates UNBLOCK_TELEMETRY when same signal blocks multiple rulepacks', async () => {
      // Arrange: Create a scan where the SAME missingContextKey ('ci') blocks TWO different rulepacks
      // This tests that aggregation key uses missingContextKey only, not rulepackId:missingContextKey
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'TELEMETRY_MISSING',
        data: {
          rulepackResults: [
            {
              // First rulepack blocked by 'ci'
              rulepackId: 'ci_performance',
              pillarId: 'delivery_confidence',
              badge: {
                rulepackId: 'ci_performance',
                pillarId: 'delivery_confidence',
                badgeType: 'LADDER',
                badgeLevel: 'BLOCKED',
              },
              checks: [{
                ruleId: 'deployment_speed_p90',
                status: 'ERROR',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'ci',
                missingSignalText: 'Connect CI telemetry',
              }],
            },
            {
              // Second rulepack ALSO blocked by 'ci' (same missingContextKey)
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badge: {
                rulepackId: 'ci_stability',
                pillarId: 'delivery_confidence',
                badgeType: 'GATEKEEPER',
                badgeLevel: 'NOT_EVALUATED',
              },
              checks: [{
                ruleId: 'change_stability_rate',
                status: 'ERROR',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'ci',
                missingSignalText: 'Connect CI telemetry',
              }],
            },
            {
              // Third rulepack with baseline gap (should appear as REACH_BASELINE)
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
              checks: [{
                ruleId: 'readme_exists',
                status: 'NOT_MET',
                blockingStatus: 'EVALUABLE',
                displayValue: 'README missing',
              }],
            },
          ],
        },
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/recommendations?max=5`,
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Should have exactly ONE UNBLOCK_TELEMETRY for 'ci' (not two)
      const telemetryRecs = body.recommendations.filter(
        (r: { type: string }) => r.type === 'UNBLOCK_TELEMETRY'
      );
      expect(telemetryRecs).toHaveLength(1);
      expect(telemetryRecs[0].recommendationKey).toBe('telemetry:ci');

      // Should also have REACH_BASELINE (not crowded out by duplicate telemetry)
      const baselineRecs = body.recommendations.filter(
        (r: { type: string }) => r.type === 'REACH_BASELINE'
      );
      expect(baselineRecs.length).toBeGreaterThanOrEqual(1);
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
        url: `/teams/${encodeId(team.id)}/recommendations?max=10`,
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();

      // The CIRCUIT rulepack must appear as PROTECT_VITALITY only
      const vitalityRecs = body.recommendations.filter(
        (r: { rulepackId: string; type: string }) => r.rulepackId === 'ci_stability' && r.type === 'PROTECT_VITALITY'
      );
      expect(vitalityRecs).toHaveLength(1);

      // Must NOT appear as REACH_BASELINE
      const baselineRecs = body.recommendations.filter(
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
        url: `/teams/${encodeId(team.id)}/recommendations`,
      });

      // Assert: Rulepack should appear as REACH_BASELINE only.
      // Neither rule from this rulepack should appear as REDUCE_FRICTION.
      expect(res.statusCode).toBe(200);
      const body = res.json();

      const baselineRecs = body.recommendations.filter(
        (r: { rulepackId: string; type: string }) =>
          r.rulepackId === 'ai_development_readiness' && r.type === 'REACH_BASELINE'
      );
      expect(baselineRecs).toHaveLength(1);

      const frictionRecs = body.recommendations.filter(
        (r: { rulepackId: string; type: string }) =>
          r.rulepackId === 'ai_development_readiness' && r.type === 'REDUCE_FRICTION'
      );
      expect(frictionRecs).toHaveLength(0);
    });

    it('does not duplicate serviceIds in affectedServiceIds when same signal blocks multiple rulepacks', async () => {
      // Arrange: one service with two rulepacks, both blocked by same missingContextKey
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Need 3+ services to pass the volume threshold (TEAM_TELEMETRY_MIN_ABSOLUTE = 3)
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      const blockedScanData = {
        rulepackResults: [
          {
            rulepackId: 'ci_performance',
            pillarId: 'delivery_confidence',
            badge: {
              rulepackId: 'ci_performance',
              pillarId: 'delivery_confidence',
              badgeType: 'LADDER',
              badgeLevel: 'BLOCKED',
            },
            checks: [{
              ruleId: 'deployment_speed_p90',
              status: 'ERROR',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
              missingSignalText: 'Connect git telemetry',
            }],
          },
          {
            rulepackId: 'ai_development_readiness',
            pillarId: 'ai_development_readiness',
            badge: {
              rulepackId: 'ai_development_readiness',
              pillarId: 'ai_development_readiness',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'BLOCKED',
            },
            checks: [{
              ruleId: 'readme_exists',
              status: 'ERROR',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
              missingSignalText: 'Connect git telemetry',
            }],
          },
        ],
      };

      // Insert same scan data for all 3 services
      for (const s of [svc, svc2, svc3]) {
        await insertScanAndState(ctx.db, {
          serviceId: s.id,
          teamIdAtScan: team.id,
          readinessStatus: 'TELEMETRY_MISSING',
          data: blockedScanData,
        });
      }

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/recommendations?max=5`,
      });

      // Assert
      expect(res.statusCode).toBe(200);
      const body = res.json();

      const telemetryRec = body.recommendations.find(
        (r: { type: string }) => r.type === 'UNBLOCK_TELEMETRY'
      );
      expect(telemetryRec).toBeDefined();

      // Each service should appear exactly once, not duplicated per blocked rulepack
      expect(telemetryRec.affectedServicesCount).toBe(3);
      const uniqueIds = new Set(telemetryRec.affectedServiceIds);
      expect(uniqueIds.size).toBe(telemetryRec.affectedServiceIds.length);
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

      // Act: Get team upgrades
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/recommendations`,
      });

      // Assert: Response should have config fields from YAML, not fallbacks
      expect(res.statusCode).toBe(200);
      const body = res.json();
      
      const cloudNativeRec = body.recommendations.find(
        (rec: { type: string; rulepackId: string }) => 
          rec.type === 'REACH_BASELINE' && rec.rulepackId === 'cloud_native',
      );
      
      expect(cloudNativeRec).toBeDefined();
      // Implication should come from YAML (config hydration)
      expect(cloudNativeRec.implication).toBeDefined();
      // Impact and effort should come from YAML config for this rule
      expect(cloudNativeRec.impact).toBe('HIGH'); // externalized_config has impact: HIGH
      expect(cloudNativeRec.effort).toBe('MODERATE'); // externalized_config has effort: MODERATE
    });
  });

  // ============================================================
  // GET /teams/:id/huddle
  // ============================================================
  describe('GET /teams/:id/huddle', () => {
    it('returns 404 for non-existent team', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId('does-not-exist')}/huddle`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns huddle with correct structure', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/huddle`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toHaveProperty('teamId');
      expect(body).toHaveProperty('teamName');
      expect(body).toHaveProperty('readinessDistribution');
      expect(body).toHaveProperty('momentum');
      // Display labels (backend-computed, altitude-aware)
      expect(body.momentum).toHaveProperty('headlineLabel');
      expect(body.momentum).toHaveProperty('subtextLabel');
      expect(body.momentum).toHaveProperty('tooltipText');
      expect(body.momentum).toHaveProperty('directionLabel');
      expect(typeof body.momentum.headlineLabel).toBe('string');
      expect(typeof body.momentum.subtextLabel).toBe('string');
      expect(['gaining', 'steady', 'easing']).toContain(body.momentum.directionLabel);
    });

    it('totalServices uses honest denominator (includes services without scans)', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Honest Team' }) });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      // svc2 and svc3 registered but have no scans
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/huddle`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      // Honest: 3 registered services, not just "1 scanned"
      expect(body.totalServices).toBe(3);
      // Coverage: 1 with telemetry out of 3 total = 33%
      expect(body.coveragePct).toBe(33);
    });

    describe('timeWindow parameter', () => {
      it('returns momentum.timeframe matching requested timeWindow (7d)', async () => {
        const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

        const res = await ctx.app.inject({
          method: 'GET',
          url: `/teams/${encodeId(team.id)}/huddle?timeWindow=7d`,
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.momentum.timeframe).toBe('7d');
        expect(body.momentum.series).toHaveLength(7);
      });

      it('returns momentum.timeframe matching requested timeWindow (30d)', async () => {
        const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

        const res = await ctx.app.inject({
          method: 'GET',
          url: `/teams/${encodeId(team.id)}/huddle?timeWindow=30d`,
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.momentum.timeframe).toBe('30d');
        expect(body.momentum.series).toHaveLength(30);
      });

      it('returns momentum.timeframe matching requested timeWindow (90d)', async () => {
        const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

        const res = await ctx.app.inject({
          method: 'GET',
          url: `/teams/${encodeId(team.id)}/huddle?timeWindow=90d`,
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.momentum.timeframe).toBe('90d');
        // 90d uses weekly aggregation = 12 data points
        expect(body.momentum.series).toHaveLength(12);
      });

      it('defaults to 7d when timeWindow not specified', async () => {
        const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
        await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

        const res = await ctx.app.inject({
          method: 'GET',
          url: `/teams/${encodeId(team.id)}/huddle`,
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.momentum.timeframe).toBe('7d');
        expect(body.momentum.series).toHaveLength(7);
      });
    });

    it('topBlocker title matches brief API title for UNBLOCK_TELEMETRY', async () => {
      // Arrange: Create team, service, scan with BLOCKED check (telemetry missing)
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'TELEMETRY_MISSING',
        data: {
          rulepackResults: [{
            rulepackId: 'ai_development_readiness',
            pillarId: 'ai_development_readiness',
            badge: {
              rulepackId: 'ai_development_readiness',
              pillarId: 'ai_development_readiness',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_EVALUATED',
              baselineRequired: 'PASS',
              baselineMet: false,
            },
            checks: [{
              ruleId: 'readme_exists',
              checkId: 'readme_exists',
              status: 'ERROR',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
              errorKind: 'COLLECTOR_FAILED',
            }],
          }],
          pillarScores: { ai_development_readiness: 0 },
          pillarReadiness: { ai_development_readiness: 'TELEMETRY_MISSING' },
        },
      });

      // Act: Get huddle
      const huddleRes = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/huddle`,
      });

      // Assert: Huddle returns correctly
      expect(huddleRes.statusCode).toBe(200);
      const huddle = huddleRes.json();
      
      // Verify topBlocker exists and is UNBLOCK_TELEMETRY
      expect(huddle.topBlocker).toBeDefined();
      expect(huddle.topBlocker.type).toBe('UNBLOCK_TELEMETRY');
      
      // Verify title uses signal-centric format (matches brief API)
      expect(huddle.topBlocker.title).toBe('Connect telemetry: git');
      expect(huddle.topBlocker.recommendationKey).toBe('telemetry:git');
      
      // Act: Get brief for the same recommendation
      const briefRes = await ctx.app.inject({
        method: 'GET',
        url: `/org/upgrades/${encodeURIComponent(huddle.topBlocker.recommendationKey)}/brief?type=UNBLOCK_TELEMETRY`,
      });

      // Assert: Brief returns and titles match
      expect(briefRes.statusCode).toBe(200);
      const brief = briefRes.json();
      expect(huddle.topBlocker.title).toBe(brief.title);
    });

    // ─── V3: Pillar readiness distributions ──────────────────────

    it('returns pillarReadiness with correct per-pillar distributions', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Fleet Team' }) });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Service 1: all pillars FLIGHT_READY
      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
        pillarScores: { production_health: 100, delivery_confidence: 100, cloud_native: 100, ai_development_readiness: 100 },
        pillarReadiness: {
          production_health: 'FLIGHT_READY',
          delivery_confidence: 'FLIGHT_READY',
          cloud_native: 'FLIGHT_READY',
          ai_development_readiness: 'FLIGHT_READY',
        },
      });

      // Service 2: mixed states
      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        pillarScores: { production_health: 80, delivery_confidence: 50, cloud_native: 0, ai_development_readiness: 70 },
        pillarReadiness: {
          production_health: 'FLIGHT_READY',
          delivery_confidence: 'PRE_FLIGHT',
          cloud_native: 'TELEMETRY_MISSING',
          ai_development_readiness: 'PRE_FLIGHT',
        },
      });

      // Service 3: mostly TELEMETRY_MISSING
      await insertScanAndState(ctx.db, {
        serviceId: svc3.id,
        teamIdAtScan: team.id,
        readinessStatus: 'TELEMETRY_MISSING',
        pillarScores: { production_health: 0, delivery_confidence: 0, cloud_native: 0, ai_development_readiness: 0 },
        pillarReadiness: {
          production_health: 'PRE_FLIGHT',
          delivery_confidence: 'TELEMETRY_MISSING',
          cloud_native: 'TELEMETRY_MISSING',
          ai_development_readiness: 'TELEMETRY_MISSING',
        },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/huddle`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // pillarReadiness field exists with correct structure
      expect(body).toHaveProperty('pillarReadiness');
      expect(body.pillarReadiness).toHaveProperty('distributions');
      expect(body.pillarReadiness).toHaveProperty('pillarOrder');
      expect(body.pillarReadiness).toHaveProperty('pillarNames');
      expect(body.pillarReadiness).toHaveProperty('pillarDescriptions');
      expect(body.pillarReadiness).toHaveProperty('totalServices');

      // 3 services evaluated
      expect(body.pillarReadiness.totalServices).toBe(3);

      // Pillar order matches config
      expect(body.pillarReadiness.pillarOrder).toEqual([
        'production_health',
        'delivery_confidence',
        'cloud_native',
        'ai_development_readiness',
      ]);

      // Pillar names from config
      expect(body.pillarReadiness.pillarNames.production_health).toBe('Production Health');
      expect(body.pillarReadiness.pillarNames.delivery_confidence).toBe('Delivery Confidence');

      // Verify per-pillar distributions
      const dists = body.pillarReadiness.distributions;

      // production_health: 2 FLIGHT_READY + 1 PRE_FLIGHT
      expect(dists.production_health).toEqual({ flightReady: 2, preFlight: 1, telemetryMissing: 0 });
      // delivery_confidence: 1 FLIGHT_READY + 1 PRE_FLIGHT + 1 TELEMETRY_MISSING
      expect(dists.delivery_confidence).toEqual({ flightReady: 1, preFlight: 1, telemetryMissing: 1 });
      // cloud_native: 1 FLIGHT_READY + 2 TELEMETRY_MISSING
      expect(dists.cloud_native).toEqual({ flightReady: 1, preFlight: 0, telemetryMissing: 2 });
      // ai_development_readiness: 1 FLIGHT_READY + 1 PRE_FLIGHT + 1 TELEMETRY_MISSING
      expect(dists.ai_development_readiness).toEqual({ flightReady: 1, preFlight: 1, telemetryMissing: 1 });
    });

    it('returns empty pillarReadiness distributions when team has no scans', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Empty Team' }) });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/huddle`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.pillarReadiness).toHaveProperty('distributions');
      expect(body.pillarReadiness.distributions).toEqual({});
      expect(body.pillarReadiness.totalServices).toBe(0);
      // Pillar order and names should still be populated from config
      expect(body.pillarReadiness.pillarOrder.length).toBeGreaterThan(0);
      expect(Object.keys(body.pillarReadiness.pillarNames).length).toBeGreaterThan(0);
    });

    // ─── Active services filter: inactive services excluded from huddle metrics ──

    it('excludes inactive services from readiness distribution and coverage', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Mixed Team' }) });

      // 2 active services
      const activeSvc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: true }) });
      const activeSvc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: true }) });
      // 1 inactive service (deactivated after catalog sync)
      const inactiveSvc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, isActive: false }) });

      // Insert scans for all 3 (inactive service still has a fresh scan in ServiceState)
      await insertScanAndState(ctx.db, { serviceId: activeSvc1.id, teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      await insertScanAndState(ctx.db, { serviceId: activeSvc2.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      await insertScanAndState(ctx.db, { serviceId: inactiveSvc.id, teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/huddle`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // totalServices comes from ServiceDirectory (active only) = 2
      expect(body.totalServices).toBe(2);

      // readinessDistribution should only count active services (2, not 3)
      const dist = body.readinessDistribution;
      expect(dist.flightReady + dist.preFlight + dist.telemetryMissing).toBe(2);
      expect(dist.flightReady).toBe(1);
      expect(dist.preFlight).toBe(1);

      // coveragePct: 2 with telemetry out of 2 active = 100% (not 150% or >100%)
      expect(body.coveragePct).toBe(100);
      expect(body.coveragePct).toBeLessThanOrEqual(100);

      // pillarReadiness.totalServices = evaluated-and-active count
      expect(body.pillarReadiness.totalServices).toBe(2);
    });

    it('deactivated services do not inflate team momentum counts (fleet scope consistency)', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Fleet Scope Team' }) });

      // Create 2 active + 1 to-be-deactivated service
      const activeSvc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const activeSvc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const deactivatedSvc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Insert historical scans with circuits for ALL 3 services (positive deltas)
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(12, 0, 0, 0);

      for (const svc of [activeSvc1, activeSvc2, deactivatedSvc]) {
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          circuitCount: 5,
          isActiveAtScan: true,
          createdAt: yesterday,
        });
      }

      // Deactivate one service — its historical scans should not affect momentum
      await ctx.db.service.update({ where: { id: deactivatedSvc.id }, data: { isActive: false } });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/huddle`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Fleet scope: only 2 active services should be counted
      expect(body.totalServices).toBe(2);
      // Momentum should only reflect active services
      expect(body.momentum.serviceCount).toBe(2);
    });
  });

  // ============================================================
  // GET /teams/:id/vitality (V3)
  // ============================================================
  describe('GET /teams/:id/vitality', () => {
    it('returns 404 for non-existent team', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId('does-not-exist')}/vitality`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns V3 vitality with correct API contract shape', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/vitality`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // V3 API contract shape
      expect(body).toHaveProperty('servicesFullyNominalCount');
      expect(body).toHaveProperty('totalServicesWithCircuits');
      expect(body).toHaveProperty('degradingCount');
      expect(body).toHaveProperty('downCount');
      expect(body).toHaveProperty('degradingCircuits');
      expect(body).toHaveProperty('allNominal');

      // Type checks
      expect(typeof body.servicesFullyNominalCount).toBe('number');
      expect(typeof body.totalServicesWithCircuits).toBe('number');
      expect(typeof body.degradingCount).toBe('number');
      expect(typeof body.downCount).toBe('number');
      expect(Array.isArray(body.degradingCircuits)).toBe(true);
      expect(typeof body.allNominal).toBe('boolean');
    });

    it('returns earned_celebration when all circuits nominal and all services flight ready', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, id: 'healthy-service', displayName: 'Healthy Service' }),
      });

      // Create a scan with a NOMINAL Circuit + FLIGHT_READY readiness → earned_celebration
      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
        data: {
          rulepackResults: [{
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badge: {
              achievementType: 'CIRCUIT',
              badgeLevel: 'PASS',
              baselineMet: true,
              lastPassedAt: new Date().toISOString(),
            },
          }],
        },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/vitality`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.allNominal).toBe(true);
      expect(body.celebration).toBeDefined();
      expect(body.celebration.tier).toBe('earned_celebration');
      expect(typeof body.celebration.text).toBe('string');
      expect(typeof body.celebration.subtitle).toBe('string');
    });

    it('returns crew_encouragement when all circuits nominal but not flight ready', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, id: 'preflight-service', displayName: 'Pre-flight Service' }),
      });

      // Create a scan with a NOMINAL Circuit + PRE_FLIGHT readiness → crew_encouragement
      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badge: {
              achievementType: 'CIRCUIT',
              badgeLevel: 'PASS',
              baselineMet: true,
              lastPassedAt: new Date().toISOString(),
            },
          }],
        },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/vitality`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.allNominal).toBe(true);
      expect(body.celebration).toBeDefined();
      expect(body.celebration.tier).toBe('crew_encouragement');
      expect(typeof body.celebration.text).toBe('string');
      expect(typeof body.celebration.subtitle).toBe('string');
    });

    it('returns allNominal=false when any circuit is degrading', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, id: 'degrading-service', displayName: 'Degrading Service' }),
      });

      // Create a scan with a DEGRADING Circuit (baselineMet=false, lastPassedAt within window)
      // Uses actual config thresholds - lastPassedAt 30h ago is DEGRADING for safety_net (24h/72h)
      const lastPassedAt = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badge: {
              achievementType: 'CIRCUIT',
              badgeLevel: 'NOT_MET',
              baselineMet: false,
              lastPassedAt,
            },
          }],
        },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/vitality`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.allNominal).toBe(false);
      expect(body.celebration).toBeUndefined();
      expect(body.degradingCount).toBeGreaterThan(0);
    });

    it('includes serviceName in degrading circuits', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, id: 'my-service', displayName: 'My Service' }),
      });

      // DEGRADING: lastPassedAt 30h ago for safety_net (24h/72h thresholds)
      const lastPassedAt = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        serviceDisplayName: 'My Service', // Must match service displayName for test
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        data: {
          rulepackResults: [{
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badge: {
              achievementType: 'CIRCUIT',
              badgeLevel: 'NOT_MET',
              baselineMet: false,
              lastPassedAt,
            },
          }],
        },
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/vitality`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.degradingCircuits.length).toBeGreaterThan(0);
      const circuit = body.degradingCircuits[0];
      expect(circuit).toHaveProperty('serviceName');
      expect(circuit).toHaveProperty('serviceId');
      expect(circuit.serviceName).toBe('My Service');
    });

    it('limits degradingCircuits to max 3', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });

      // Create 5 services each with a degrading circuit
      const lastPassedAt = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();

      for (let i = 0; i < 5; i++) {
        const svc = await ctx.db.service.create({
          data: createService({ ownerTeamId: team.id, id: `service-${i}`, displayName: `Service ${i}` }),
        });

        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          teamIdAtScan: team.id,
          readinessStatus: 'PRE_FLIGHT',
          data: {
            rulepackResults: [{
              rulepackId: 'safety_net',
              pillarId: 'production_health',
              badge: {
                achievementType: 'CIRCUIT',
                badgeLevel: 'NOT_MET',
                baselineMet: false,
                lastPassedAt,
              },
            }],
          },
        });
      }

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/vitality`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // degradingCircuits should be sliced to max 3
      expect(body.degradingCircuits.length).toBeLessThanOrEqual(3);
      // degradingCount should reflect the total count
      expect(body.degradingCount).toBe(5);
    });
  });

  // ============================================================
  // GET /teams/:id/services-table
  // ============================================================
  describe('GET /teams/:id/services-table', () => {
    it('returns 404 for non-existent team', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId('does-not-exist')}/services-table`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns services with correct shape', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Platform Team' }) });
      const svc = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'API Gateway' }),
      });
      await insertScanAndState(ctx.db, {
        serviceId: svc.id,
        serviceDisplayName: 'API Gateway',
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toHaveProperty('services');
      expect(body.services).toHaveLength(1);
      
      const service = body.services[0];
      expect(service).toHaveProperty('serviceId');
      expect(service).toHaveProperty('serviceName', 'API Gateway');
      expect(service).toHaveProperty('readinessStatus');
      expect(service).toHaveProperty('nextStep');
      expect(service).toHaveProperty('coreCount');
      expect(service).toHaveProperty('circuitCount');
      expect(service).toHaveProperty('momentum');

      // Anti-surveillance: closestWin and topUpgrade merged into nextStep
      expect(service).not.toHaveProperty('closestWin');
      expect(service).not.toHaveProperty('closestWinsCount');
      expect(service).not.toHaveProperty('topUpgrade');
    });

    it('filters by segment=flight_ready', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      // Create services with different readiness states
      const svc1 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Flight Ready Service' }),
      });
      const svc2 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Pre-flight Service' }),
      });

      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        serviceDisplayName: 'Flight Ready Service',
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
      });
      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
        serviceDisplayName: 'Pre-flight Service',
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?segment=flight_ready`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.services).toHaveLength(1);
      expect(body.services[0].serviceName).toBe('Flight Ready Service');
      expect(body.services[0].readinessStatus).toBe('FLIGHT_READY');
    });

    it('filters by segment=preflight', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      const svc1 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Flight Ready Service' }),
      });
      const svc2 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Pre-flight Service' }),
      });

      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        serviceDisplayName: 'Flight Ready Service',
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
      });
      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
        serviceDisplayName: 'Pre-flight Service',
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?segment=preflight`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.services).toHaveLength(1);
      expect(body.services[0].serviceName).toBe('Pre-flight Service');
      expect(body.services[0].readinessStatus).toBe('PRE_FLIGHT');
    });

    it('filters by segment=telemetry_missing', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      const svc1 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Normal Service' }),
      });
      const svc2 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Missing Telemetry Service' }),
      });

      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        serviceDisplayName: 'Normal Service',
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
      });
      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
        serviceDisplayName: 'Missing Telemetry Service',
        teamIdAtScan: team.id,
        readinessStatus: 'TELEMETRY_MISSING',
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?segment=telemetry_missing`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.services).toHaveLength(1);
      expect(body.services[0].serviceName).toBe('Missing Telemetry Service');
      expect(body.services[0].readinessStatus).toBe('TELEMETRY_MISSING');
    });

    it('filters by search query', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      const svc1 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'API Gateway' }),
      });
      const svc2 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Payment Service' }),
      });
      const svc3 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'User API' }),
      });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, serviceDisplayName: 'API Gateway', teamIdAtScan: team.id });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, serviceDisplayName: 'Payment Service', teamIdAtScan: team.id });
      await insertScanAndState(ctx.db, { serviceId: svc3.id, serviceDisplayName: 'User API', teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?search=API`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.services).toHaveLength(2);
      
      const serviceNames = body.services.map((s: { serviceName: string }) => s.serviceName);
      expect(serviceNames).toContain('API Gateway');
      expect(serviceNames).toContain('User API');
      expect(serviceNames).not.toContain('Payment Service');
    });

    it('filters by search query (case insensitive)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      const svc = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Payment Gateway' }),
      });
      await insertScanAndState(ctx.db, { serviceId: svc.id, serviceDisplayName: 'Payment Gateway', teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?search=payment`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.services).toHaveLength(1);
      expect(body.services[0].serviceName).toBe('Payment Gateway');
    });

    it('combines segment and search filters', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      // Create 4 services with different combinations
      const svc1 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'API Gateway' }),
      });
      const svc2 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'API Proxy' }),
      });
      const svc3 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Payment Service' }),
      });
      const svc4 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'API Service' }),
      });

      // svc1: FLIGHT_READY + matches "API"
      await insertScanAndState(ctx.db, { serviceId: svc1.id, serviceDisplayName: 'API Gateway', teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      // svc2: PRE_FLIGHT + matches "API"
      await insertScanAndState(ctx.db, { serviceId: svc2.id, serviceDisplayName: 'API Proxy', teamIdAtScan: team.id, readinessStatus: 'PRE_FLIGHT' });
      // svc3: FLIGHT_READY + doesn't match "API"
      await insertScanAndState(ctx.db, { serviceId: svc3.id, serviceDisplayName: 'Payment Service', teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });
      // svc4: FLIGHT_READY + matches "API"
      await insertScanAndState(ctx.db, { serviceId: svc4.id, serviceDisplayName: 'API Service', teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?segment=flight_ready&search=API`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.services).toHaveLength(2);
      
      const serviceNames = body.services.map((s: { serviceName: string }) => s.serviceName);
      expect(serviceNames).toContain('API Gateway');
      expect(serviceNames).toContain('API Service');
      expect(serviceNames).not.toContain('API Proxy'); // PRE_FLIGHT
      expect(serviceNames).not.toContain('Payment Service'); // Doesn't match search
    });

    it('sorts by name ascending (default)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      const svc1 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Zebra Service' }),
      });
      const svc2 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Alpha Service' }),
      });
      const svc3 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Beta Service' }),
      });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, serviceDisplayName: 'Zebra Service', teamIdAtScan: team.id });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, serviceDisplayName: 'Alpha Service', teamIdAtScan: team.id });
      await insertScanAndState(ctx.db, { serviceId: svc3.id, serviceDisplayName: 'Beta Service', teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      const serviceNames = body.services.map((s: { serviceName: string }) => s.serviceName);
      expect(serviceNames).toEqual(['Alpha Service', 'Beta Service', 'Zebra Service']);
    });

    it('sorts by name descending', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      const svc1 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Zebra Service' }),
      });
      const svc2 = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'Alpha Service' }),
      });

      await insertScanAndState(ctx.db, { serviceId: svc1.id, serviceDisplayName: 'Zebra Service', teamIdAtScan: team.id });
      await insertScanAndState(ctx.db, { serviceId: svc2.id, serviceDisplayName: 'Alpha Service', teamIdAtScan: team.id });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?sortDir=desc`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      const serviceNames = body.services.map((s: { serviceName: string }) => s.serviceName);
      expect(serviceNames).toEqual(['Zebra Service', 'Alpha Service']);
    });

    it('returns empty services array when no services match filters', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      
      const svc = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'My Service' }),
      });
      await insertScanAndState(ctx.db, { serviceId: svc.id, serviceDisplayName: 'My Service', teamIdAtScan: team.id, readinessStatus: 'FLIGHT_READY' });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?search=nonexistent`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.services).toEqual([]);
    });

    it('sortBy only accepts name and nextStep (anti-surveillance contract)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      await insertScanAndState(ctx.db, { serviceId: svc.id, teamIdAtScan: team.id });

      // Valid sort options
      const nameRes = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?sortBy=name`,
      });
      expect(nameRes.statusCode).toBe(200);

      const nextStepRes = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/services-table?sortBy=nextStep`,
      });
      expect(nextStepRes.statusCode).toBe(200);

      // Rejected sort options (anti-surveillance)
      for (const invalid of ['coverage', 'cores', 'circuits', 'closestWins', 'score']) {
        const res = await ctx.app.inject({
          method: 'GET',
          url: `/teams/${encodeId(team.id)}/services-table?sortBy=${invalid}`,
        });
        expect(res.statusCode).toBe(400);
      }
    });
  });

  // ============================================================
  // GET /teams/:id/closest-wins
  // ============================================================
  describe('GET /teams/:id/closest-wins', () => {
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

    it('returns 200 with enriched closest wins structure', async () => {
      const team = await ctx.db.group.create({ data: createTeam({ displayName: 'Alpha Team' }) });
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
        url: `/teams/${encodeId(team.id)}/closest-wins`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Top-level enriched structure
      expect(body).toHaveProperty('count', 1);
      expect(body).toHaveProperty('coaching');
      expect(body.coaching).toHaveProperty('headline');
      expect(body.coaching).toHaveProperty('guidance');
      expect(body).toHaveProperty('readinessImpact');
      expect(body.readinessImpact).toHaveProperty('currentFlightReadyCount');
      expect(body.readinessImpact).toHaveProperty('currentFlightReadyPct');
      expect(body.readinessImpact).toHaveProperty('projectedFlightReadyCount');
      expect(body.readinessImpact).toHaveProperty('projectedFlightReadyPct');
      expect(body.readinessImpact).toHaveProperty('totalServices');
      expect(body).toHaveProperty('commonBlockers');
      expect(body).toHaveProperty('lastEvaluatedAt');
      expect(body).toHaveProperty('pagination');
    });

    it('returns progress context per service', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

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

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/closest-wins`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      const service = body.services[0];

      // Progress: 1 of 2 required baselines met (safety_net met, cloud_native not met)
      expect(service).toHaveProperty('progress');
      expect(service.progress.baselinesMetCount).toBe(1);
      expect(service.progress.baselinesRequiredCount).toBe(2);
    });

    it('returns blocking item with coaching fields', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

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

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/closest-wins`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      const blockingItem = body.services[0].blockingItem;

      expect(blockingItem).toHaveProperty('rulepackId', 'cloud_native');
      expect(blockingItem).toHaveProperty('pillarId', 'cloud_native');
      expect(blockingItem).toHaveProperty('pillarName');
      expect(typeof blockingItem.pillarName).toBe('string');
      // Impact/effort come from config hydration — may or may not be present depending on config
      expect(blockingItem).toHaveProperty('rulepackName');
    });

    it('computes common blockers correctly', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // Both services blocked by the same rulepack (cloud_native)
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

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/closest-wins`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.commonBlockers).toHaveLength(1);
      expect(body.commonBlockers[0].rulepackId).toBe('cloud_native');
      expect(body.commonBlockers[0].servicesCount).toBe(2);
    });

    it('computes readiness impact projection', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });
      const svc3 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id }) });

      // svc1: Flight Ready (not a closest win)
      await insertScanAndState(ctx.db, {
        serviceId: svc1.id,
        teamIdAtScan: team.id,
        readinessStatus: 'FLIGHT_READY',
        isClosestWin: false,
        failingRequiredCount: 0,
      });

      // svc2: Pre-flight, closest win
      await insertScanAndState(ctx.db, {
        serviceId: svc2.id,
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

      // svc3: Pre-flight, NOT a closest win (2 failing)
      await insertScanAndState(ctx.db, {
        serviceId: svc3.id,
        teamIdAtScan: team.id,
        readinessStatus: 'PRE_FLIGHT',
        isClosestWin: false,
        failingRequiredCount: 2,
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId(team.id)}/closest-wins`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // 1 of 3 Flight Ready → 33%, projected 2 of 3 → 67%
      expect(body.readinessImpact.currentFlightReadyCount).toBe(1);
      expect(body.readinessImpact.projectedFlightReadyCount).toBe(2);
      expect(body.readinessImpact.totalServices).toBe(3);
      expect(body.readinessImpact.currentFlightReadyPct).toBe(33);
      expect(body.readinessImpact.projectedFlightReadyPct).toBe(67);
    });

    it('returns 404 for non-existent team', async () => {
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/teams/${encodeId('non-existent-team')}/closest-wins`,
      });

      expect(res.statusCode).toBe(404);
    });

    it('supports search filter via q param', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const svc1 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Alpha Service' }) });
      const svc2 = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: 'Beta Service' }) });

      // serviceDisplayName must be set on the Scan (denormalized for query convenience)
      const serviceNames: Record<string, string> = {
        [svc1.id]: 'Alpha Service',
        [svc2.id]: 'Beta Service',
      };

      for (const svc of [svc1, svc2]) {
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          serviceDisplayName: serviceNames[svc.id],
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
        url: `/teams/${encodeId(team.id)}/closest-wins?q=alpha`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.count).toBe(1);
      expect(body.services).toHaveLength(1);
      expect(body.services[0].serviceName).toBe('Alpha Service');
    });

    it('supports pagination via limit/offset', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });

      // Create 3 closest-win services
      for (let i = 0; i < 3; i++) {
        const name = `Svc ${i}`;
        const svc = await ctx.db.service.create({ data: createService({ ownerTeamId: team.id, displayName: name }) });
        await insertScanAndState(ctx.db, {
          serviceId: svc.id,
          serviceDisplayName: name,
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
        url: `/teams/${encodeId(team.id)}/closest-wins?limit=2&offset=0`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.count).toBe(3); // Total count unaffected by pagination
      expect(body.services).toHaveLength(2); // Limited to 2
      expect(body.pagination.total).toBe(3);
      expect(body.pagination.offset).toBe(0);
      expect(body.pagination.limit).toBe(2);
    });
  });
});
