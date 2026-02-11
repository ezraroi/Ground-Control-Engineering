// apps/api/test/unit/view-layer/flight-deck-upgrade-brief.test.ts
// Unit tests for FlightDeckAggregator.getUpgradeBrief() — service-scoped brief

import { describe, it, expect, beforeEach } from 'vitest';
import { FlightDeckAggregator } from '../../../src/view-layer/flight-deck-aggregator.js';
import { ConfigResolver } from '../../../src/config/config-resolver.js';
import { CheckRegistry } from '../../../src/engine/registries/check-registry.js';
import { MomentumQueryService } from '../../../src/db/queries/momentum-query-service.js';
import { CHECK_STATUS } from '../../../src/domain/schemas/enums.js';
import {
  createEvaluationSnapshot,
  createRulepackResult,
  createTruthCheckResult,
  createRulepackConfig,
  createRuleConfig,
  createGatekeeperRulepack,
} from '../../helpers/factories.js';
import type { RulepackConfig } from '../../../src/domain/interfaces/rulepack.js';

// ═══════════════════════════════════════════════════════════════════════════════
// TEST HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

const TEST_SERVICE = {
  id: 'svc-test',
  displayName: 'Test Service',
  ownerTeamId: 'team-alpha',
  ownerTeamDisplayName: 'Team Alpha',
};

const TEST_PILLAR = { id: 'delivery_confidence', name: 'Delivery Confidence', weight: 100 };

function createAggregator(rulepacks: RulepackConfig[]) {
  const configResolver = new ConfigResolver(rulepacks);
  return new FlightDeckAggregator(
    null as any, // db - not used by getUpgradeBrief
    [TEST_PILLAR],
    rulepacks,
    new CheckRegistry(),
    configResolver,
    null as any, // momentumQueryService - not used by getUpgradeBrief
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// parseServiceRecommendationKey (via getUpgradeBrief returning null for bad keys)
// ═══════════════════════════════════════════════════════════════════════════════

describe('FlightDeckAggregator.getUpgradeBrief', () => {
  describe('key parsing', () => {
    it('returns null for completely invalid key', () => {
      const agg = createAggregator([]);
      const snapshot = createEvaluationSnapshot('svc-test');
      expect(agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'garbage')).toBeNull();
    });

    it('returns null for empty key', () => {
      const agg = createAggregator([]);
      const snapshot = createEvaluationSnapshot('svc-test');
      expect(agg.getUpgradeBrief(snapshot, TEST_SERVICE, '')).toBeNull();
    });
  });

  // ═════════════════════════════════════════════════════════════════════════
  // UNBLOCK_TELEMETRY
  // ═════════════════════════════════════════════════════════════════════════

  describe('UNBLOCK_TELEMETRY', () => {
    it('returns brief for blocked check matching missingContextKey', () => {
      const rulepack = createGatekeeperRulepack({
        id: 'ci_stability',
        name: 'CI Stability',
        pillarId: 'delivery_confidence',
        rules: [
          createRuleConfig({
            ruleId: 'build_pass_rate',
            name: 'Build Pass Rate',
            missingSignalText: 'No CI pipeline data available',
            remediation: 'Configure CI pipeline integration',
          }),
        ],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            checks: [
              createTruthCheckResult({
                ruleId: 'build_pass_rate',
                rulepackId: 'ci_stability',
                pillarId: 'delivery_confidence',
                status: 'ERROR',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'gitlab_ci',
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'telemetry:gitlab_ci');

      expect(brief).not.toBeNull();
      expect(brief!.type).toBe('UNBLOCK_TELEMETRY');
      expect(brief!.recommendationKey).toBe('telemetry:gitlab_ci');
      expect(brief!.scope.servicesCount).toBe(1);
      expect(brief!.scope.teamsCount).toBe(1);
      expect(brief!.statusSummary.blocked).toBe(1);
      expect(brief!.topTeams[0].teamId).toBe('team-alpha');
    });

    it('returns null when no check matches missingContextKey', () => {
      const rulepack = createGatekeeperRulepack({
        id: 'ci_stability',
        pillarId: 'delivery_confidence',
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            checks: [
              createTruthCheckResult({
                ruleId: 'build_pass_rate',
                rulepackId: 'ci_stability',
                pillarId: 'delivery_confidence',
                status: 'PASS',
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      expect(agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'telemetry:nonexistent')).toBeNull();
    });

    it('collects all blocked rulepacks for same missingContextKey', () => {
      const rulepack1 = createGatekeeperRulepack({
        id: 'ci_stability',
        name: 'CI Stability',
        pillarId: 'delivery_confidence',
      });
      const rulepack2 = createGatekeeperRulepack({
        id: 'deployment_safety',
        name: 'Deployment Safety',
        pillarId: 'delivery_confidence',
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            checks: [
              createTruthCheckResult({
                ruleId: 'build_pass_rate',
                rulepackId: 'ci_stability',
                status: 'ERROR',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'gitlab_ci',
              }),
            ],
          }),
          createRulepackResult({
            rulepackId: 'deployment_safety',
            pillarId: 'delivery_confidence',
            checks: [
              createTruthCheckResult({
                ruleId: 'deploy_frequency',
                rulepackId: 'deployment_safety',
                status: 'ERROR',
                blockingStatus: 'BLOCKED',
                missingContextKey: 'gitlab_ci',
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack1, rulepack2]);
      const brief = agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'telemetry:gitlab_ci');

      expect(brief).not.toBeNull();
      expect(brief!.type).toBe('UNBLOCK_TELEMETRY');
    });
  });

  // ═════════════════════════════════════════════════════════════════════════
  // PROTECT_VITALITY
  // ═════════════════════════════════════════════════════════════════════════

  describe('PROTECT_VITALITY', () => {
    it('returns brief when circuit has unmet baseline', () => {
      const rulepack = createRulepackConfig({
        id: 'ci_stability',
        name: 'CI Stability',
        pillarId: 'delivery_confidence',
        rules: [
          createRuleConfig({
            ruleId: 'change_stability_rate',
            name: 'First-try pass rate',
            implication: 'Flaky builds reduce confidence',
            remediation: 'Fix flaky tests',
            impact: 'HIGH',
            effort: 'MODERATE',
          }),
        ],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            badge: {
              achievementType: 'CIRCUIT',
              baselineMet: false,
              baselineRequired: 'PASS',
            },
            checks: [
              createTruthCheckResult({
                ruleId: 'change_stability_rate',
                rulepackId: 'ci_stability',
                pillarId: 'delivery_confidence',
                status: CHECK_STATUS.NOT_MET,
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(
        snapshot,
        TEST_SERVICE,
        'protect_vitality:ci_stability',
      );

      expect(brief).not.toBeNull();
      expect(brief!.type).toBe('PROTECT_VITALITY');
      expect(brief!.title).toBe('CI Stability');
      expect(brief!.upgradeTitle).toBe('First-try pass rate');
      expect(brief!.impact).toBe('HIGH');
      expect(brief!.effort).toBe('MODERATE');
      expect(brief!.statusSummary.failing).toBe(1);
    });

    it('returns null when circuit baseline is met', () => {
      const rulepack = createRulepackConfig({
        id: 'ci_stability',
        pillarId: 'delivery_confidence',
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            badge: {
              achievementType: 'CIRCUIT',
              baselineMet: true,
            },
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      expect(
        agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'protect_vitality:ci_stability'),
      ).toBeNull();
    });

    it('returns null when rulepack not found', () => {
      const agg = createAggregator([]);
      const snapshot = createEvaluationSnapshot('svc-test');
      expect(
        agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'protect_vitality:nonexistent'),
      ).toBeNull();
    });
  });

  // ═════════════════════════════════════════════════════════════════════════
  // REACH_BASELINE
  // ═════════════════════════════════════════════════════════════════════════

  describe('REACH_BASELINE', () => {
    it('returns brief when baseline is required but not met', () => {
      const rulepack = createRulepackConfig({
        id: 'security_posture',
        name: 'Security Posture',
        pillarId: 'delivery_confidence',
        rules: [
          createRuleConfig({
            ruleId: 'secret_scanning',
            name: 'Secret Scanning',
            remediation: 'Enable secret scanning in CI pipeline',
          }),
        ],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'security_posture',
            pillarId: 'delivery_confidence',
            badge: {
              achievementType: 'CORE',
              baselineRequired: 'PASS',
              baselineMet: false,
            },
            checks: [
              createTruthCheckResult({
                ruleId: 'secret_scanning',
                rulepackId: 'security_posture',
                pillarId: 'delivery_confidence',
                status: CHECK_STATUS.NOT_MET,
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(
        snapshot,
        TEST_SERVICE,
        'reach_baseline:security_posture',
      );

      expect(brief).not.toBeNull();
      expect(brief!.type).toBe('REACH_BASELINE');
      expect(brief!.title).toBe('Security Posture');
      expect(brief!.nextStep).toBe('Enable secret scanning in CI pipeline');
    });

    it('returns null when baseline is already met', () => {
      const rulepack = createRulepackConfig({
        id: 'security_posture',
        pillarId: 'delivery_confidence',
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'security_posture',
            pillarId: 'delivery_confidence',
            badge: {
              achievementType: 'CORE',
              baselineRequired: 'PASS',
              baselineMet: true,
            },
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      expect(
        agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'reach_baseline:security_posture'),
      ).toBeNull();
    });
  });

  // ═════════════════════════════════════════════════════════════════════════
  // REDUCE_FRICTION
  // ═════════════════════════════════════════════════════════════════════════

  describe('REDUCE_FRICTION', () => {
    it('returns brief for a failing rule', () => {
      const rulepack = createRulepackConfig({
        id: 'dev_experience',
        name: 'Developer Experience',
        pillarId: 'delivery_confidence',
        rules: [
          createRuleConfig({
            ruleId: 'build_time',
            name: 'Build Time',
            implication: 'Slow builds reduce developer velocity',
            remediation: 'Optimize build configuration',
            impact: 'MEDIUM',
            effort: 'SMALL',
          }),
        ],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'dev_experience',
            pillarId: 'delivery_confidence',
            checks: [
              createTruthCheckResult({
                ruleId: 'build_time',
                rulepackId: 'dev_experience',
                pillarId: 'delivery_confidence',
                status: CHECK_STATUS.NOT_MET,
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(
        snapshot,
        TEST_SERVICE,
        'reduce_friction:dev_experience:build_time',
      );

      expect(brief).not.toBeNull();
      expect(brief!.type).toBe('REDUCE_FRICTION');
      expect(brief!.title).toBe('Developer Experience');
      expect(brief!.upgradeTitle).toBe('Build Time');
      expect(brief!.impact).toBe('MEDIUM');
      expect(brief!.effort).toBe('SMALL');
    });

    it('returns null when rule is passing', () => {
      const rulepack = createRulepackConfig({
        id: 'dev_experience',
        pillarId: 'delivery_confidence',
        rules: [
          createRuleConfig({ ruleId: 'build_time' }),
        ],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'dev_experience',
            pillarId: 'delivery_confidence',
            checks: [
              createTruthCheckResult({
                ruleId: 'build_time',
                rulepackId: 'dev_experience',
                status: 'PASS',
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      expect(
        agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'reduce_friction:dev_experience:build_time'),
      ).toBeNull();
    });
  });

  // ═════════════════════════════════════════════════════════════════════════
  // OPTIMIZE
  // ═════════════════════════════════════════════════════════════════════════

  describe('OPTIMIZE', () => {
    it('returns brief for a failing optimization rule', () => {
      const rulepack = createRulepackConfig({
        id: 'resource_efficiency',
        name: 'Resource Efficiency',
        pillarId: 'delivery_confidence',
        rules: [
          createRuleConfig({
            ruleId: 'cpu_utilization',
            name: 'CPU Utilization',
            remediation: 'Right-size resource requests',
          }),
        ],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'resource_efficiency',
            pillarId: 'delivery_confidence',
            checks: [
              createTruthCheckResult({
                ruleId: 'cpu_utilization',
                rulepackId: 'resource_efficiency',
                pillarId: 'delivery_confidence',
                status: CHECK_STATUS.NOT_MET,
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(
        snapshot,
        TEST_SERVICE,
        'optimize:resource_efficiency:cpu_utilization',
      );

      expect(brief).not.toBeNull();
      expect(brief!.type).toBe('OPTIMIZE');
      expect(brief!.title).toBe('Resource Efficiency');
      expect(brief!.upgradeTitle).toBe('CPU Utilization');
    });
  });

  // ═════════════════════════════════════════════════════════════════════════
  // New key format (pillarId:rulepackId:ruleId with type param)
  // ═════════════════════════════════════════════════════════════════════════

  describe('new key format (pillarId:rulepackId:ruleId)', () => {
    it('returns brief for new-format key with type param', () => {
      const rulepack = createRulepackConfig({
        id: 'ci_stability',
        name: 'CI Stability',
        pillarId: 'delivery_confidence',
        rules: [
          createRuleConfig({
            ruleId: 'change_stability_rate',
            name: 'First-try pass rate',
            remediation: 'Fix flaky tests',
          }),
        ],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            badge: {
              achievementType: 'CIRCUIT',
              baselineMet: false,
              baselineRequired: 'PASS',
            },
            checks: [
              createTruthCheckResult({
                ruleId: 'change_stability_rate',
                rulepackId: 'ci_stability',
                pillarId: 'delivery_confidence',
                status: CHECK_STATUS.NOT_MET,
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(
        snapshot,
        TEST_SERVICE,
        'delivery_confidence:ci_stability:change_stability_rate',
        'PROTECT_VITALITY',
      );

      expect(brief).not.toBeNull();
      expect(brief!.type).toBe('PROTECT_VITALITY');
      expect(brief!.title).toBe('CI Stability');
    });

    it('returns null for new-format key without type param', () => {
      const agg = createAggregator([]);
      const snapshot = createEvaluationSnapshot('svc-test');
      expect(
        agg.getUpgradeBrief(snapshot, TEST_SERVICE, 'delivery_confidence:ci_stability:change_stability_rate'),
      ).toBeNull();
    });
  });

  // ═════════════════════════════════════════════════════════════════════════
  // Service context in result
  // ═════════════════════════════════════════════════════════════════════════

  describe('service context in result', () => {
    it('populates topTeams from service owner info', () => {
      const rulepack = createRulepackConfig({
        id: 'ci_stability',
        pillarId: 'delivery_confidence',
        rules: [createRuleConfig({ ruleId: 'rule_a' })],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            badge: {
              achievementType: 'CIRCUIT',
              baselineMet: false,
            },
            checks: [
              createTruthCheckResult({
                ruleId: 'rule_a',
                rulepackId: 'ci_stability',
                status: CHECK_STATUS.NOT_MET,
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(
        snapshot,
        { id: 'svc-x', displayName: 'Service X', ownerTeamId: 'team-beta', ownerTeamDisplayName: 'Team Beta' },
        'protect_vitality:ci_stability',
      );

      expect(brief!.topTeams).toEqual([
        { teamId: 'team-beta', teamName: 'Team Beta', servicesCount: 1 },
      ]);
      expect(brief!.scope).toEqual({ servicesCount: 1, teamsCount: 1 });
    });

    it('falls back to teamId when displayName is missing', () => {
      const rulepack = createRulepackConfig({
        id: 'ci_stability',
        pillarId: 'delivery_confidence',
        rules: [createRuleConfig({ ruleId: 'rule_a' })],
      });

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            badge: { achievementType: 'CIRCUIT', baselineMet: false },
            checks: [
              createTruthCheckResult({
                ruleId: 'rule_a',
                rulepackId: 'ci_stability',
                status: CHECK_STATUS.NOT_MET,
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(
        snapshot,
        { id: 'svc-y', displayName: 'Service Y', ownerTeamId: 'team-gamma' },
        'protect_vitality:ci_stability',
      );

      expect(brief!.topTeams[0].teamName).toBe('team-gamma');
    });
  });

  // ═════════════════════════════════════════════════════════════════════════
  // Links merging
  // ═════════════════════════════════════════════════════════════════════════

  describe('links', () => {
    it('includes merged rule and rulepack links when available', () => {
      const rulepack = createRulepackConfig({
        id: 'ci_stability',
        pillarId: 'delivery_confidence',
        rules: [
          {
            ...createRuleConfig({
              ruleId: 'change_stability_rate',
              name: 'Stability Rate',
            }),
            links: [{ url: 'https://example.com/rule', title: 'Rule Doc' }],
          },
        ],
      });
      // Add rulepack-level links
      (rulepack as any).links = [{ url: 'https://example.com/rp', title: 'Rulepack Doc' }];

      const snapshot = createEvaluationSnapshot('svc-test', {
        rulepackResults: [
          createRulepackResult({
            rulepackId: 'ci_stability',
            pillarId: 'delivery_confidence',
            checks: [
              createTruthCheckResult({
                ruleId: 'change_stability_rate',
                rulepackId: 'ci_stability',
                status: CHECK_STATUS.NOT_MET,
              }),
            ],
          }),
        ],
      });

      const agg = createAggregator([rulepack]);
      const brief = agg.getUpgradeBrief(
        snapshot,
        TEST_SERVICE,
        'reduce_friction:ci_stability:change_stability_rate',
      );

      expect(brief).not.toBeNull();
      expect(brief!.links).toBeDefined();
      expect(brief!.links!.length).toBeGreaterThan(0);
    });
  });
});
