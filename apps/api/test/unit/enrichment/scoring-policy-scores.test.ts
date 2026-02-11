// apps/api/test/unit/enrichment/scoring-policy-scores.test.ts
// Tests for ScoringPolicyV1 rulepack score calculation
// MOVED FROM ENRICHER: Score computation is now owned by ScoringPolicyV1

import { describe, it, expect, beforeEach } from 'vitest';
import { ScoringPolicyV1 } from '../../../src/enrichment/scoring-policy.js';
import type { RulepackResult, TruthCheckResult, RulepackBadgeResult } from '../../../src/domain/interfaces/snapshot.js';
import type { PillarConfig } from '../../../src/domain/interfaces/pillar.js';

// ============================================================
// Test Helpers
// ============================================================

const testPillars: PillarConfig[] = [
  { id: 'production_health', name: 'Production Health', description: 'Test' },
  { id: 'cloud_native', name: 'Cloud Native', description: 'Test' },
  { id: 'delivery_confidence', name: 'Delivery Confidence', description: 'Test' },
];

function createRulepackResult(
  badgeLevel: string,
  badgeType: 'GATEKEEPER' | 'LADDER',
  checks: TruthCheckResult[],
  overrides?: Partial<RulepackResult>,
): RulepackResult {
  const badge: RulepackBadgeResult = {
    rulepackId: overrides?.rulepackId ?? 'test_rulepack',
    pillarId: overrides?.pillarId ?? 'production_health',
    badgeType,
    badgeLevel: badgeLevel as RulepackBadgeResult['badgeLevel'],
    achievementType: overrides?.badge?.achievementType ?? 'CORE',
    baselineRequired: 'PASS',
    baselineMet: badgeLevel === 'GOLD' || badgeLevel === 'PASS',
    rationale: 'Test rationale',
  };

  return {
    rulepackId: overrides?.rulepackId ?? 'test_rulepack',
    pillarId: overrides?.pillarId ?? 'production_health',
    badge,
    checks,
    ...overrides,
  };
}

function createEnrichedCheck(
  tier: string,
  rulepackId: string = 'test_rulepack',
): TruthCheckResult {
  return {
    ruleId: 'test_rule',
    checkId: 'test_check',
    pillarId: 'production_health',
    rulepackId,
    status: tier === 'GOLD' ? 'PASS' : 'NOT_MET',
    observedValue: { tier },
    displayValue: `Tier: ${tier}`,
    blockingStatus: 'EVALUABLE' as const,
  };
}

function createGatekeeperCheck(
  passed: boolean,
  rulepackId: string = 'cloud_native',
): TruthCheckResult {
  return {
    ruleId: 'config_exists',
    checkId: 'file_existence',
    pillarId: 'cloud_native',
    rulepackId,
    status: passed ? 'PASS' : 'NOT_MET',
    observedValue: passed,
    displayValue: passed ? 'Config exists' : 'Config missing',
    blockingStatus: 'EVALUABLE' as const,
  };
}

// ============================================================
// LADDER Tier-Based Scoring Tests
// ============================================================

describe('ScoringPolicyV1 rulepack score calculation', () => {
  let policy: ScoringPolicyV1;

  beforeEach(() => {
    policy = new ScoringPolicyV1(testPillars);
  });

  describe('LADDER tier-based scoring', () => {
    it('scores GOLD tier as 100', () => {
      const checks = [createEnrichedCheck('GOLD')];
      const result = createRulepackResult('GOLD', 'LADDER', checks);

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(100);
    });

    it('scores SILVER tier as 80', () => {
      const checks = [createEnrichedCheck('SILVER')];
      const result = createRulepackResult('SILVER', 'LADDER', checks);

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(80);
    });

    it('scores BRONZE tier as 60', () => {
      const checks = [createEnrichedCheck('BRONZE')];
      const result = createRulepackResult('BRONZE', 'LADDER', checks);

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(60);
    });

    it('scores FAIL badge level as 0', () => {
      const checks = [createEnrichedCheck('NOT_MET')];
      const result = createRulepackResult('NOT_MET', 'LADDER', checks); // FAIL is now a distinct badge level

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(0);
    });

    it('scores NOT_EVALUATED as 0 (score-neutral)', () => {
      const checks: TruthCheckResult[] = [{
        ruleId: 'test_rule',
        checkId: 'test_check',
        pillarId: 'production_health',
        rulepackId: 'test_rulepack',
        status: 'ERROR',
        observedValue: null,
        displayValue: 'N/A',
        errorKind: 'COLLECTOR_FAILED',
        missingContextKey: 'datadog',
        blockingStatus: 'EVALUABLE' as const,
      }];
      const result = createRulepackResult('NOT_EVALUATED', 'LADDER', checks);

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(0);
    });

    it('uses lowest tier when multiple checks have tiers (GOLD + SILVER = 80)', () => {
      const checks = [
        createEnrichedCheck('GOLD'),
        createEnrichedCheck('SILVER'),
      ];
      const result = createRulepackResult('SILVER', 'LADDER', checks);

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(80);
    });

    it('uses lowest tier when multiple checks have tiers (GOLD + BRONZE = 60)', () => {
      const checks = [
        createEnrichedCheck('GOLD'),
        createEnrichedCheck('BRONZE'),
      ];
      const result = createRulepackResult('BRONZE', 'LADDER', checks);

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(60);
    });
  });

  describe('GATEKEEPER scoring', () => {
    it('scores 100 when baseline met (all checks pass)', () => {
      const checks = [createGatekeeperCheck(true)];
      const result = createRulepackResult('PASS', 'GATEKEEPER', checks, {
        rulepackId: 'cloud_native',
        pillarId: 'cloud_native',
      });
      result.badge.baselineMet = true;

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(100);
    });

    it('scores 0 when baseline not met (some checks fail)', () => {
      const checks = [createGatekeeperCheck(false)];
      const result = createRulepackResult('PASS', 'GATEKEEPER', checks, {
        rulepackId: 'cloud_native',
        pillarId: 'cloud_native',
      });
      result.badge.baselineMet = false;

      const output = policy.apply([result]);

      expect(output.rulepackScores[result.rulepackId]).toBe(0);
    });
  });

  describe('pillar score aggregation', () => {
    it('computes pillar score as average of rulepack scores', () => {
      const goldResult = createRulepackResult('GOLD', 'LADDER', [createEnrichedCheck('GOLD')], {
        rulepackId: 'safety_net',
        pillarId: 'production_health',
      });
      const silverResult = createRulepackResult('SILVER', 'LADDER', [createEnrichedCheck('SILVER')], {
        rulepackId: 'resource_efficiency',
        pillarId: 'production_health',
      });

      const output = policy.apply([goldResult, silverResult]);

      // (100 + 80) / 2 = 90
      expect(output.pillarScores['production_health']).toBe(90);
    });
  });
});
