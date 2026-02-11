// apps/api/test/unit/enrichment/gatekeeper-blocking.test.ts
// Tests for rule blocking behavior in GATEKEEPER badge evaluation
//
// Non-blocking rules (blocking: false) are evaluated and shown in UI
// but don't affect badge PASS/FAIL outcome.
// The evaluator derives blocking from rulepack.rules config.

import { describe, it, expect, beforeEach } from 'vitest';
import { UnifiedGatekeeperEvaluator } from '../../../src/enrichment/badge-evaluators/unified-badge-evaluator.js';
import type { RulepackConfig, AchievementType } from '../../../src/domain/interfaces/rulepack.js';
import type { TruthCheckResult } from '../../../src/domain/interfaces/snapshot.js';

// ============================================================
// Test Helpers
// ============================================================

function createGatekeeperRulepack(rules: Array<{
  ruleId: string;
  blocking?: boolean;
}>): RulepackConfig {
  return {
    id: 'test_rulepack',
    name: 'Test Rulepack',
    pillarId: 'test_pillar',
    badge: { type: 'GATEKEEPER', baseline: 'PASS' },
    rules: rules.map(r => ({
      ruleId: r.ruleId,
      checkId: 'test_check',
      blocking: r.blocking,
    })),
  };
}

function createTruthCheck(
  ruleId: string,
  status: 'PASS' | 'NOT_MET' | 'ERROR',
  overrides?: Partial<TruthCheckResult>,
): TruthCheckResult {
  const blockingStatus = status === 'ERROR' 
    ? (overrides?.errorKind === 'NOT_APPLICABLE' ? 'NEUTRAL' : 'BLOCKED')
    : 'EVALUABLE';
    
  return {
    ruleId,
    checkId: 'test_check',
    pillarId: 'test_pillar',
    rulepackId: 'test_rulepack',
    status,
    blockingStatus,
    observedValue: status === 'PASS' ? true : false,
    displayValue: status === 'PASS' ? 'Passed' : 'Failed',
    message: `Check ${status}`,
    ...overrides,
  };
}

// ============================================================
// Blocking Behavior Tests
// ============================================================

describe('GatekeeperEvaluator Blocking Behavior', () => {
  let evaluator: UnifiedGatekeeperEvaluator;
  const achievementType: AchievementType = 'CORE';

  beforeEach(() => {
    evaluator = new UnifiedGatekeeperEvaluator();
  });

  describe('default blocking behavior (blocking: true)', () => {
    it('treats rules without blocking property as blocking=true (default)', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'rule_1' }, // No blocking property = blocking: true
        { ruleId: 'rule_2' }, // No blocking property = blocking: true
      ]);
      const checks = [
        createTruthCheck('rule_1', 'PASS'),
        createTruthCheck('rule_2', 'NOT_MET'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      // Rule 2 fails and blocks badge (default behavior)
      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });

    it('returns PASS when all rules pass (default blocking)', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'rule_1' },
        { ruleId: 'rule_2' },
      ]);
      const checks = [
        createTruthCheck('rule_1', 'PASS'),
        createTruthCheck('rule_2', 'PASS'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });
  });

  describe('non-blocking rules (blocking: false)', () => {
    it('returns PASS when all blocking rules pass even if non-blocking fails', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'blocking_rule', blocking: true },
        { ruleId: 'non_blocking_rule', blocking: false },
      ]);
      const checks = [
        createTruthCheck('blocking_rule', 'PASS'),
        createTruthCheck('non_blocking_rule', 'NOT_MET'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
      expect(result.rationale).toContain('All 1 blocking rules passed');
    });

    it('returns FAIL when blocking rule fails (even if non-blocking passes)', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'blocking_rule', blocking: true },
        { ruleId: 'non_blocking_rule', blocking: false },
      ]);
      const checks = [
        createTruthCheck('blocking_rule', 'NOT_MET'),
        createTruthCheck('non_blocking_rule', 'PASS'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });

    it('returns PASS when only non-blocking rules exist and some fail', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'non_blocking_1', blocking: false },
        { ruleId: 'non_blocking_2', blocking: false },
      ]);
      const checks = [
        createTruthCheck('non_blocking_1', 'PASS'),
        createTruthCheck('non_blocking_2', 'NOT_MET'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      // No blocking rules = badge passes by default
      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
      expect(result.rationale).toContain('All 0 blocking rules passed');
    });
  });

  describe('mixed blocking scenarios', () => {
    it('handles multiple blocking and non-blocking rules correctly', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'blocking_1', blocking: true },
        { ruleId: 'blocking_2', blocking: true },
        { ruleId: 'non_blocking_1', blocking: false },
        { ruleId: 'non_blocking_2', blocking: false },
      ]);
      const checks = [
        createTruthCheck('blocking_1', 'PASS'),
        createTruthCheck('blocking_2', 'PASS'),
        createTruthCheck('non_blocking_1', 'NOT_MET'),
        createTruthCheck('non_blocking_2', 'NOT_MET'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      // Both badge-affecting rules pass, so badge passes
      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });

    it('fails when any badge-affecting rule fails (ignoring non-blocking)', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'blocking_1', blocking: true },
        { ruleId: 'blocking_2', blocking: true },
        { ruleId: 'non_blocking', blocking: false },
      ]);
      const checks = [
        createTruthCheck('blocking_1', 'PASS'),
        createTruthCheck('blocking_2', 'NOT_MET'),
        createTruthCheck('non_blocking', 'PASS'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });
  });

  describe('blocking with NOT_APPLICABLE (neutral)', () => {
    it('handles blocking rules with NOT_APPLICABLE correctly', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'blocking_rule', blocking: true },
        { ruleId: 'non_blocking_rule', blocking: false },
      ]);
      const checks = [
        createTruthCheck('blocking_rule', 'ERROR', {
          errorKind: 'NOT_APPLICABLE',
          blockingStatus: 'NEUTRAL',
        }),
        createTruthCheck('non_blocking_rule', 'NOT_MET'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      // All blocking rules are neutral → NOT_EVALUATED
      expect(result.badgeLevel).toBe('NOT_EVALUATED');
    });

    it('passes when blocking rule is PASS and non-blocking is NOT_APPLICABLE', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'blocking_rule', blocking: true },
        { ruleId: 'non_blocking_rule', blocking: false },
      ]);
      const checks = [
        createTruthCheck('blocking_rule', 'PASS'),
        createTruthCheck('non_blocking_rule', 'ERROR', {
          errorKind: 'NOT_APPLICABLE',
          blockingStatus: 'NEUTRAL',
        }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });
  });

  describe('blocking with COLLECTOR_FAILED (blocked)', () => {
    it('returns NOT_EVALUATED when badge-affecting rule has COLLECTOR_FAILED', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'blocking_rule', blocking: true },
        { ruleId: 'non_blocking_rule', blocking: false },
      ]);
      const checks = [
        createTruthCheck('blocking_rule', 'ERROR', {
          errorKind: 'COLLECTOR_FAILED',
          blockingStatus: 'BLOCKED',
        }),
        createTruthCheck('non_blocking_rule', 'PASS'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rationale).toContain('Telemetry Missing');
    });

    it('ignores COLLECTOR_FAILED on non-blocking rules for badge determination', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'blocking_rule', blocking: true },
        { ruleId: 'non_blocking_rule', blocking: false },
      ]);
      const checks = [
        createTruthCheck('blocking_rule', 'PASS'),
        createTruthCheck('non_blocking_rule', 'ERROR', {
          errorKind: 'COLLECTOR_FAILED',
          blockingStatus: 'BLOCKED',
        }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      // Badge-affecting rule passes, non-blocking collector failure is ignored
      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });
  });

  describe('edge cases', () => {
    it('handles empty rules array', () => {
      const rulepack = createGatekeeperRulepack([]);
      const checks: TruthCheckResult[] = [];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      // No rules = passes by default
      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });

    it('handles all rules being non-blocking and all passing', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'rule_1', blocking: false },
        { ruleId: 'rule_2', blocking: false },
      ]);
      const checks = [
        createTruthCheck('rule_1', 'PASS'),
        createTruthCheck('rule_2', 'PASS'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });

    it('handles explicit blocking: true', () => {
      const rulepack = createGatekeeperRulepack([
        { ruleId: 'rule_1', blocking: true },
      ]);
      const checks = [
        createTruthCheck('rule_1', 'NOT_MET'),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, achievementType);

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });
  });
});
