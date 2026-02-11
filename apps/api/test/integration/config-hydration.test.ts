// apps/api/test/integration/config-hydration.test.ts
// Integration tests for Truth vs. Configuration separation
// Verifies that API returns hydrated config fields even though snapshots store truth only

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { buildTestApp, type TestAppContext } from '../helpers/test-app.js';
import { resetDatabase, insertScanAndState } from '../helpers/db.js';
import { createTeam, createService } from '../helpers/factories.js';
import type { EvaluationSnapshot } from '../../src/domain/interfaces/snapshot.js';

// URL-encode IDs that contain special characters (colons, slashes)
const encodeId = (id: string) => encodeURIComponent(id);

describe('Config Hydration - Truth vs. Configuration', () => {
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

  describe('Protocol Detail API (GET /services/:id/protocols/:protocolId)', () => {
    it('returns rules with hydrated config fields from YAML', async () => {
      // Arrange: Create service with scan containing truth-only check results
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'test-svc' }),
      });

      // Create snapshot with truth-only check results (no config fields)
      // Uses a real rulepack ID that exists in the YAML config
      const snapshotData: EvaluationSnapshot = {
        serviceId: service.id,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 1,
          totalRuleCount: 1,
          blockedRuleCount: 0,
          notApplicableRuleCount: 0,
        },
        pillarScores: { production_health: 100 },
        pillarReadiness: { production_health: 'FLIGHT_READY' },
        rulepackResults: [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
          checks: [{
            // Truth only - no config fields (implication, remediation, etc.)
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            status: 'PASS',
            observedValue: { value: 0, totalCrashes: 0, podsAffectedPct: 0 },
            displayValue: 'Zero crashes in 24h',
            blockingStatus: 'EVALUABLE',
            collector: 'datadog',
            // NOTE: No implication, remediation, impact, effort, tags, name
          }],
        }],
        contextErrors: {},
        coreCount: 0,
        circuitCount: 1,
        riskLevel: 'NOMINAL',
        riskDrivers: [],
        isClosestWin: false,
        failingRequiredCount: 0,
        signalCoveragePct: 100,
        blockedRulepackIds: [],
      };

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        data: snapshotData,
      });

      // Act: Get protocol detail
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/protocols/safety_net`,
      });

      // Assert: API returns response with hydrated config fields
      expect(res.statusCode).toBe(200);

      const body = res.json();
      expect(body.protocolId).toBe('safety_net');
      expect(body.rules).toHaveLength(1);

      const rule = body.rules[0];
      // Truth fields should be present
      expect(rule.ruleId).toBe('runtime_stability_24h');
      expect(rule.state).toBe('pass');
      expect(rule.displayValue).toBe('Zero crashes in 24h');

      // Config fields should be hydrated from YAML (not stored in snapshot)
      // These values come from apps/api/src/config/rulepacks/safety_net.yaml
      expect(rule.title).toBeDefined(); // name from YAML
      expect(typeof rule.title).toBe('string');
      expect(rule.implication).toBeDefined();
      expect(rule.remediation).toBeDefined();
      expect(rule.impact).toBeDefined();
      expect(['LOW', 'MEDIUM', 'HIGH']).toContain(rule.impact);
      expect(rule.effort).toBeDefined();
      expect(['SMALL', 'MODERATE', 'SIGNIFICANT']).toContain(rule.effort);
      expect(Array.isArray(rule.tags)).toBe(true);
      
      // V2: isBaselineCritical field (Flag 4)
      expect(rule.isBaselineCritical).toBe(false); // baselineMet: true, so not critical
    });

    it('includes isBaselineCritical=true for failing rules when baseline not met', async () => {
      // Arrange: Create service with failing check and baseline not met
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'test-svc-failing' }),
      });

      const snapshotData: EvaluationSnapshot = {
        serviceId: service.id,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 1,
          totalRuleCount: 1,
          blockedRuleCount: 0,
          notApplicableRuleCount: 0,
        },
        pillarScores: { production_health: 50 },
        pillarReadiness: { production_health: 'PRE_FLIGHT' },
        rulepackResults: [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badgeType: 'LADDER',
            badgeLevel: 'BRONZE',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false, // Baseline NOT met
            rationale: 'Below baseline',
          },
          checks: [{
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            status: 'NOT_MET', // Check is failing
            observedValue: { value: 5, totalCrashes: 5 },
            displayValue: '5 crashes in 24h',
            blockingStatus: 'EVALUABLE',
            collector: 'datadog',
          }],
        }],
        contextErrors: {},
        coreCount: 0,
        circuitCount: 0,
        riskLevel: 'WATCHLIST',
        riskDrivers: ['High crash rate'],
        isClosestWin: false,
        failingRequiredCount: 1,
        signalCoveragePct: 100,
        blockedRulepackIds: [],
      };

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        data: snapshotData,
      });

      // Act
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/protocols/safety_net`,
      });

      // Assert
      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      const rule = body.rules[0];
      
      // V2: isBaselineCritical should be true (failing + baseline not met)
      expect(rule.isBaselineCritical).toBe(true);
    });

    it('includes achievementType in protocol detail response', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'test-svc-achievement' }),
      });

      const snapshotData: EvaluationSnapshot = {
        serviceId: service.id,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 1,
          totalRuleCount: 1,
          blockedRuleCount: 0,
          notApplicableRuleCount: 0,
        },
        pillarScores: { production_health: 100 },
        pillarReadiness: { production_health: 'FLIGHT_READY' },
        rulepackResults: [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
          checks: [{
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            status: 'PASS',
            observedValue: { value: 0 },
            displayValue: 'Zero crashes',
            blockingStatus: 'EVALUABLE',
            collector: 'datadog',
          }],
        }],
        contextErrors: {},
        coreCount: 0,
        circuitCount: 1,
        riskLevel: 'NOMINAL',
        riskDrivers: [],
        isClosestWin: false,
        failingRequiredCount: 0,
        signalCoveragePct: 100,
        blockedRulepackIds: [],
      };

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        data: snapshotData,
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/protocols/safety_net`,
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      // V2: achievementType should be present (from rulepack config)
      expect(body.achievementType).toBeDefined();
      expect(['CORE', 'CIRCUIT']).toContain(body.achievementType);
    });
  });

  describe('Protocol Evidence API (GET /services/:id/evidence?targetType=protocol)', () => {
    it('includes rulesSummary with affectsBadge for protocol evidence', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'test-svc-evidence' }),
      });

      // Create snapshot with failing checks to generate blocking rules
      const snapshotData: EvaluationSnapshot = {
        serviceId: service.id,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 1,
          totalRuleCount: 1,
          blockedRuleCount: 0,
          notApplicableRuleCount: 0,
        },
        pillarScores: { production_health: 50 },
        pillarReadiness: { production_health: 'PRE_FLIGHT' },
        rulepackResults: [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badgeType: 'LADDER',
            badgeLevel: 'BRONZE',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,
            rationale: 'Below baseline',
          },
          checks: [{
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            status: 'NOT_MET',
            observedValue: { value: 5, totalCrashes: 5 },
            displayValue: '5 crashes in 24h',
            blockingStatus: 'EVALUABLE',
            collector: 'datadog',
          }],
        }],
        contextErrors: {},
        coreCount: 0,
        circuitCount: 0,
        riskLevel: 'WATCHLIST',
        riskDrivers: ['High crash rate'],
        isClosestWin: false,
        failingRequiredCount: 1,
        signalCoveragePct: 100,
        blockedRulepackIds: [],
      };

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        data: snapshotData,
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/evidence?targetType=protocol&targetId=safety_net`,
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      
      // rulesSummary should be present for protocol evidence
      expect(body.rulesSummary).toBeDefined();
      expect(Array.isArray(body.rulesSummary)).toBe(true);
      expect(body.rulesSummary.length).toBeGreaterThan(0);
      
      // Verify structure of rule summary including affectsBadge
      const firstRule = body.rulesSummary[0];
      expect(firstRule.ruleId).toBeDefined();
      expect(firstRule.title).toBeDefined();
      expect(firstRule.state).toBeDefined();
      expect(typeof firstRule.affectsBadge).toBe('boolean');
      
      // State must be lowercase RuleState (not uppercase CheckStatus)
      const validStates = ['pass', 'not_met', 'warn', 'missing_signal'];
      expect(validStates).toContain(firstRule.state);
    });

    it('includes all applicable rules in rulesSummary with lowercase state', async () => {
      // rulesSummary includes passing, failing, and blocked rules
      // (NOT_APPLICABLE / NEUTRAL rules are excluded)
      
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'test-svc-all-rules' }),
      });

      const snapshotData: EvaluationSnapshot = {
        serviceId: service.id,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 1,
          totalRuleCount: 1,
          blockedRuleCount: 0,
          notApplicableRuleCount: 0,
        },
        pillarScores: { production_health: 50 },
        pillarReadiness: { production_health: 'PRE_FLIGHT' },
        rulepackResults: [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badgeType: 'LADDER',
            badgeLevel: 'BRONZE',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
          checks: [{
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            status: 'NOT_MET',
            observedValue: { value: 5 },
            displayValue: '5 crashes',
            blockingStatus: 'EVALUABLE',
            collector: 'datadog',
          }],
        }],
        contextErrors: {},
        coreCount: 0,
        circuitCount: 0,
        riskLevel: 'WATCHLIST',
        riskDrivers: [],
        isClosestWin: false,
        failingRequiredCount: 1,
        signalCoveragePct: 100,
        blockedRulepackIds: [],
      };

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        data: snapshotData,
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/evidence?targetType=protocol&targetId=safety_net`,
      });

      expect(res.statusCode).toBe(200);
      
      const body = res.json();
      
      // All rules use lowercase RuleState values
      const validStates = ['pass', 'not_met', 'warn', 'missing_signal'];
      for (const rule of body.rulesSummary) {
        expect(validStates).toContain(rule.state);
      }
    });
  });

  describe('Evidence Uniformity — blocked checks produce SignalEvidence with raw', () => {
    it('includes blocked check as SignalEvidence with collector error in raw (rule-level)', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'test-svc-blocked-rule' }),
      });

      const snapshotData: EvaluationSnapshot = {
        serviceId: service.id,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 0,
          totalRuleCount: 1,
          blockedRuleCount: 1,
          notApplicableRuleCount: 0,
        },
        pillarScores: { ai_development_readiness: 0 },
        pillarReadiness: { ai_development_readiness: 'TELEMETRY_MISSING' },
        rulepackResults: [{
          rulepackId: 'ai_development_readiness',
          pillarId: 'ai_development_readiness',
          badge: {
            rulepackId: 'ai_development_readiness',
            pillarId: 'ai_development_readiness',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
          checks: [{
            ruleId: 'readme_exists',
            checkId: 'file_existence',
            pillarId: 'ai_development_readiness',
            rulepackId: 'ai_development_readiness',
            status: 'ERROR',
            observedValue: undefined,
            displayValue: '',
            blockingStatus: 'BLOCKED',
            errorKind: 'COLLECTOR_FAILED',
            missingContextKey: 'git',
            collector: 'git',
          }],
        }],
        contextErrors: {
          git: { kind: 'COLLECTOR_FAILED', message: 'Repository access denied — check deploy keys' },
        },
        coreCount: 0,
        circuitCount: 0,
        riskLevel: 'NOMINAL',
        riskDrivers: [],
        isClosestWin: false,
        failingRequiredCount: 0,
        signalCoveragePct: 0,
        blockedRulepackIds: ['ai_development_readiness'],
      };

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        readinessStatus: 'TELEMETRY_MISSING',
        pillarReadiness: { ai_development_readiness: 'TELEMETRY_MISSING' },
        data: snapshotData,
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/evidence?targetType=rule&targetId=readme_exists`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Blocked check must produce a SignalEvidence entry
      expect(body.signals).toBeDefined();
      expect(body.signals.length).toBe(1);

      const signal = body.signals[0];
      expect(signal.key).toBe('file_existence');
      expect(signal.collector).toBe('git');
      expect(signal.sample).toBeDefined();
      expect(signal.sample[0].value).toContain('Collector Failed');

      // raw carries collector error context
      expect(signal.raw).toBeDefined();
      expect(signal.raw.errorKind).toBe('COLLECTOR_FAILED');
      expect(signal.raw.message).toBe('Repository access denied — check deploy keys');
      expect(signal.raw.missingContextKey).toBe('git');
      expect(signal.raw.blockingStatus).toBe('BLOCKED');

      // telemetryMissing should also include the reason
      expect(body.telemetryMissing).toBeDefined();
      expect(body.telemetryMissing.reason).toBe('Repository access denied — check deploy keys');
    });

    it('includes blocked checks as SignalEvidence in protocol-level evidence', async () => {
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id, displayName: 'test-svc-blocked-protocol' }),
      });

      const snapshotData: EvaluationSnapshot = {
        serviceId: service.id,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 0,
          totalRuleCount: 2,
          blockedRuleCount: 2,
          notApplicableRuleCount: 0,
        },
        pillarScores: { ai_development_readiness: 0 },
        pillarReadiness: { ai_development_readiness: 'TELEMETRY_MISSING' },
        rulepackResults: [{
          rulepackId: 'ai_development_readiness',
          pillarId: 'ai_development_readiness',
          badge: {
            rulepackId: 'ai_development_readiness',
            pillarId: 'ai_development_readiness',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
          checks: [
            {
              ruleId: 'readme_exists',
              checkId: 'file_existence',
              pillarId: 'ai_development_readiness',
              rulepackId: 'ai_development_readiness',
              status: 'ERROR',
              observedValue: undefined,
              displayValue: '',
              blockingStatus: 'BLOCKED',
              errorKind: 'COLLECTOR_FAILED',
              missingContextKey: 'git',
              collector: 'git',
            },
            {
              ruleId: 'ci_pipeline_exists',
              checkId: 'ci_detection',
              pillarId: 'ai_development_readiness',
              rulepackId: 'ai_development_readiness',
              status: 'ERROR',
              observedValue: undefined,
              displayValue: '',
              blockingStatus: 'BLOCKED',
              errorKind: 'COLLECTOR_FAILED',
              missingContextKey: 'ci:gitlab',
              collector: 'ci',
            },
          ],
        }],
        contextErrors: {
          git: { kind: 'COLLECTOR_FAILED', message: 'Repository access denied' },
          'ci:gitlab': { kind: 'COLLECTOR_FAILED', message: 'Pipeline API returned 403' },
        },
        coreCount: 0,
        circuitCount: 0,
        riskLevel: 'NOMINAL',
        riskDrivers: [],
        isClosestWin: false,
        failingRequiredCount: 0,
        signalCoveragePct: 0,
        blockedRulepackIds: ['ai_development_readiness'],
      };

      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        readinessStatus: 'TELEMETRY_MISSING',
        pillarReadiness: { ai_development_readiness: 'TELEMETRY_MISSING' },
        data: snapshotData,
      });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/services/${encodeId(service.id)}/evidence?targetType=protocol&targetId=ai_development_readiness`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Both blocked checks should produce SignalEvidence entries
      expect(body.signals.length).toBe(2);

      const gitSignal = body.signals.find((s: { collector: string }) => s.collector === 'git');
      const ciSignal = body.signals.find((s: { collector: string }) => s.collector === 'ci');

      expect(gitSignal).toBeDefined();
      expect(gitSignal.raw).toBeDefined();
      expect(gitSignal.raw.message).toBe('Repository access denied');

      expect(ciSignal).toBeDefined();
      expect(ciSignal.raw).toBeDefined();
      expect(ciSignal.raw.message).toBe('Pipeline API returned 403');

      // telemetryMissing should also have reason from first blocked check
      expect(body.telemetryMissing).toBeDefined();
      expect(body.telemetryMissing.reason).toBe('Repository access denied');
    });
  });

  describe('Snapshot storage verification', () => {
    it('verifies snapshot in DB does NOT contain config fields', async () => {
      // This test verifies the implementation correctness:
      // The snapshot stored in DB should contain TruthCheckResult (no config fields)
      
      const team = await ctx.db.group.create({ data: createTeam() });
      const service = await ctx.db.service.create({
        data: createService({ ownerTeamId: team.id }),
      });

      // Create a scan with explicit truth-only data
      const truthOnlySnapshot: EvaluationSnapshot = {
        serviceId: service.id,
        timestamp: new Date().toISOString(),
        scoringPolicyVersion: 'v1',
        telemetryCoverage: {
          evaluatedRuleCount: 1,
          totalRuleCount: 1,
          blockedRuleCount: 0,
          notApplicableRuleCount: 0,
        },
        pillarScores: { production_health: 100 },
        pillarReadiness: { production_health: 'FLIGHT_READY' },
        rulepackResults: [{
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
          checks: [{
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            status: 'PASS',
            observedValue: { value: 0 },
            displayValue: 'Zero crashes',
            blockingStatus: 'EVALUABLE',
            // Explicitly NO config fields
          }],
        }],
        contextErrors: {},
        coreCount: 0,
        circuitCount: 1,
        riskLevel: 'NOMINAL',
        riskDrivers: [],
        isClosestWin: false,
        failingRequiredCount: 0,
        signalCoveragePct: 100,
        blockedRulepackIds: [],
      };

      const scan = await insertScanAndState(ctx.db, {
        serviceId: service.id,
        teamIdAtScan: team.id,
        data: truthOnlySnapshot,
      });

      // Verify stored data
      const storedScan = await ctx.db.scan.findUnique({
        where: { id: scan.id },
      });

      expect(storedScan).not.toBeNull();
      const storedData = storedScan!.data as unknown as EvaluationSnapshot;
      const storedCheck = storedData.rulepackResults[0].checks[0] as unknown as Record<string, unknown>;

      // Truth fields should be present
      expect(storedCheck.ruleId).toBe('runtime_stability_24h');
      expect(storedCheck.status).toBe('PASS');
      expect(storedCheck.displayValue).toBe('Zero crashes');
      expect(storedCheck.blockingStatus).toBe('EVALUABLE');

      // Config fields should NOT be stored (Minimal Truth Snapshots principle)
      expect(storedCheck.implication).toBeUndefined();
      expect(storedCheck.remediation).toBeUndefined();
      expect(storedCheck.impact).toBeUndefined();
      expect(storedCheck.effort).toBeUndefined();
      expect(storedCheck.blocking).toBeUndefined();
      expect(storedCheck.tags).toBeUndefined();
      expect(storedCheck.name).toBeUndefined();
      expect(storedCheck.missingSignalText).toBeUndefined();
    });
  });
});
