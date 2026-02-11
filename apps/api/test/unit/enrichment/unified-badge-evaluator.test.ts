// apps/api/test/unit/enrichment/unified-badge-evaluator.test.ts
// Comprehensive tests for the Unified Badge Evaluation Model (4-step)
//
// The unified model follows 4 steps:
// 1. Collection - Can we get data? (BLOCKED/NEUTRAL/EVALUABLE)
// 2. Truth - What's the raw value? (observedValue)
// 3. Meaning - Per-rule evaluation (GATEKEEPER: PASS/FAIL, LADDER: GOLD/SILVER/BRONZE/FAIL)
// 4. Aggregation - Combine results (GATEKEEPER: AND, LADDER: MIN)

import { describe, it, expect } from 'vitest';
import {
  UnifiedGatekeeperEvaluator,
  UnifiedLadderEvaluator,
} from '../../../src/enrichment/badge-evaluators/unified-badge-evaluator.js';
import { createTruthCheckResult, createLadderRulepack, createGatekeeperRulepack, createRuleConfig } from '../../helpers/factories.js';
import type { TruthCheckResult } from '../../../src/domain/interfaces/snapshot.js';
import type { RulepackConfig } from '../../../src/domain/interfaces/rulepack.js';

// ============================================================
// Test Helpers
// ============================================================

/**
 * Derive tier from value using default ladder thresholds (gold=0, silver=2, bronze=5)
 * Mirrors the enricher's tier computation for test convenience
 */
function deriveTierFromValue(value: number): 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET' {
  if (value <= 0) return 'GOLD';
  if (value <= 2) return 'SILVER';
  if (value <= 5) return 'BRONZE';
  return 'NOT_MET';
}

function createLadderCheck(
  value: number,
  status: 'PASS' | 'NOT_MET' | 'ERROR' = 'PASS',
  overrides: Partial<TruthCheckResult> = {},
): TruthCheckResult {
  // Badge evaluator reads check.tier (set by enricher), not observedValue
  const tier = overrides.tier ?? (status === 'ERROR' ? undefined : deriveTierFromValue(value));
  return createTruthCheckResult({
    ruleId: 'test_ladder_rule',
    checkId: 'test_check',
    pillarId: 'test_pillar',
    rulepackId: 'test_rulepack',
    status,
    observedValue: { value, rawMetric: value },
    displayValue: `Value: ${value}`,
    blockingStatus: status === 'ERROR' ? 'BLOCKED' : 'EVALUABLE',
    tier,
    ...overrides,
  });
}

function createGatekeeperCheck(
  status: 'PASS' | 'NOT_MET' | 'ERROR',
  overrides: Partial<TruthCheckResult> = {},
): TruthCheckResult {
  return createTruthCheckResult({
    ruleId: 'test_gatekeeper_rule',
    checkId: 'test_check',
    pillarId: 'test_pillar',
    rulepackId: 'test_rulepack',
    status,
    observedValue: { passed: status === 'PASS' },
    displayValue: status === 'PASS' ? 'Passed' : 'Failed',
    blockingStatus: status === 'ERROR' ? 'BLOCKED' : 'EVALUABLE',
    ...overrides,
  });
}

// ============================================================
// Step 1: Collection Tests (Shared Logic)
// ============================================================

describe('Unified Badge Evaluation - Step 1: Collection (Blocking Status)', () => {
  const gatekeeperEvaluator = new UnifiedGatekeeperEvaluator();
  const ladderEvaluator = new UnifiedLadderEvaluator();

  describe('GATEKEEPER blocking handling', () => {
    it('returns NOT_EVALUATED when all checks are BLOCKED', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createGatekeeperCheck('ERROR', { blockingStatus: 'BLOCKED', errorKind: 'COLLECTOR_FAILED' }),
      ];

      const result = gatekeeperEvaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rationale).toContain('Telemetry Missing');
    });

    it('returns NOT_EVALUATED when all checks are NEUTRAL', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createGatekeeperCheck('ERROR', { blockingStatus: 'NEUTRAL', errorKind: 'NOT_APPLICABLE' }),
      ];

      const result = gatekeeperEvaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rationale).toContain('Not applicable');
    });

    it('returns NOT_EVALUATED when some checks are BLOCKED (mixed with evaluable)', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createGatekeeperCheck('PASS'),
        createGatekeeperCheck('ERROR', { blockingStatus: 'BLOCKED', errorKind: 'COLLECTOR_FAILED' }),
      ];

      const result = gatekeeperEvaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rationale).toContain('Telemetry Missing');
    });
  });

  describe('LADDER blocking handling', () => {
    it('returns NOT_EVALUATED when all checks are BLOCKED', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createLadderCheck(0, 'ERROR', { blockingStatus: 'BLOCKED', errorKind: 'COLLECTOR_FAILED' }),
      ];

      const result = ladderEvaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rationale).toContain('Telemetry Missing');
    });

    it('returns NOT_EVALUATED when all checks are NEUTRAL', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createLadderCheck(0, 'ERROR', { blockingStatus: 'NEUTRAL', errorKind: 'NOT_APPLICABLE' }),
      ];

      const result = ladderEvaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rationale).toContain('Not applicable');
    });

    it('returns NOT_EVALUATED when some checks are BLOCKED', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createLadderCheck(0),
        createLadderCheck(0, 'ERROR', { blockingStatus: 'BLOCKED', errorKind: 'COLLECTOR_FAILED' }),
      ];

      const result = ladderEvaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
    });
  });
});

// ============================================================
// Step 3 & 4: GATEKEEPER Tests (AND Aggregation)
// ============================================================

describe('Unified GATEKEEPER Badge Evaluation', () => {
  const evaluator = new UnifiedGatekeeperEvaluator();

  describe('Step 3: Meaning (per-rule PASS/FAIL)', () => {
    it('PASS when single rule passes', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [createGatekeeperCheck('PASS')];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });

    it('FAIL when single rule fails', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [createGatekeeperCheck('NOT_MET')];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });
  });

  describe('Step 4: Aggregation (AND - all must pass)', () => {
    it('PASS when all rules pass', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createGatekeeperCheck('PASS', { ruleId: 'rule_1' }),
        createGatekeeperCheck('PASS', { ruleId: 'rule_2' }),
        createGatekeeperCheck('PASS', { ruleId: 'rule_3' }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
      expect(result.rationale).toContain('All');
    });

    it('FAIL when any rule fails (AND semantics)', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createGatekeeperCheck('PASS', { ruleId: 'rule_1' }),
        createGatekeeperCheck('NOT_MET', { ruleId: 'rule_2' }),
        createGatekeeperCheck('PASS', { ruleId: 'rule_3' }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
      expect(result.rationale).toContain('need attention');
    });

    it('FAIL when multiple rules fail', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createGatekeeperCheck('NOT_MET', { ruleId: 'rule_1' }),
        createGatekeeperCheck('NOT_MET', { ruleId: 'rule_2' }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });
  });

  describe('non-blocking (advisory) rules handling', () => {
    it('PASS ignores advisory rule failures (blocking=false)', () => {
      const rulepack = createGatekeeperRulepack({
        rules: [
          createRuleConfig({ ruleId: 'blocking_rule', checkId: 'test_check', blocking: true }),
          createRuleConfig({ ruleId: 'non_blocking_rule', checkId: 'test_check', blocking: false }),
        ],
      });
      const checks = [
        createGatekeeperCheck('PASS', { ruleId: 'blocking_rule' }),
        createGatekeeperCheck('NOT_MET', { ruleId: 'non_blocking_rule' }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.badgeLevel).toBe('PASS');
      expect(result.rationale).toContain('All 1 blocking rules passed');
    });
  });

  describe('baseline evaluation', () => {
    it('baselineMet true when PASS meets PASS baseline', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [createGatekeeperCheck('PASS')];

      const result = evaluator.evaluate(rulepack, checks, 'PASS', 'CORE');

      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineRequired).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });

    it('baselineMet false when FAIL does not meet baseline', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [createGatekeeperCheck('NOT_MET')];

      const result = evaluator.evaluate(rulepack, checks, 'PASS', 'CORE');

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineRequired).toBe('PASS');
      expect(result.baselineMet).toBe(false);
    });
  });
});

// ============================================================
// Step 3 & 4: LADDER Tests (MIN Aggregation)
// ============================================================

describe('Unified LADDER Badge Evaluation', () => {
  const evaluator = new UnifiedLadderEvaluator();

  describe('Step 3: Meaning (per-rule tier mapping)', () => {
    // Thresholds: gold=0, silver=2, bronze=5
    it('maps value 0 to GOLD tier', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(0)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('GOLD');
    });

    it('maps value 1 to SILVER tier (> gold, <= silver)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(1)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('SILVER');
    });

    it('maps value 2 to SILVER tier (exactly at silver)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(2)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('SILVER');
    });

    it('maps value 3 to BRONZE tier (> silver, <= bronze)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(3)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('BRONZE');
    });

    it('maps value 5 to BRONZE tier (exactly at bronze)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(5)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('BRONZE');
    });

    it('maps value > bronze to FAIL tier (distinct badge level)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(10)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      // FAIL is now a distinct badge level, not mapped to BRONZE
      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });
  });

  describe('Step 4: Aggregation (MIN - lowest tier wins)', () => {
    it('returns GOLD when all rules achieve GOLD', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createLadderCheck(0, 'PASS', { ruleId: 'rule_1' }),
        createLadderCheck(0, 'PASS', { ruleId: 'rule_2' }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('GOLD');
    });

    it('returns SILVER when one rule is SILVER (MIN aggregation)', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createLadderCheck(0, 'PASS', { ruleId: 'rule_1' }),  // GOLD
        createLadderCheck(1, 'PASS', { ruleId: 'rule_2' }),  // SILVER
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('SILVER');
    });

    it('returns BRONZE when lowest tier is BRONZE', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createLadderCheck(0, 'PASS', { ruleId: 'rule_1' }),  // GOLD
        createLadderCheck(1, 'PASS', { ruleId: 'rule_2' }),  // SILVER
        createLadderCheck(4, 'PASS', { ruleId: 'rule_3' }),  // BRONZE
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('BRONZE');
    });

    it('returns FAIL when any rule is FAIL tier', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createLadderCheck(0, 'PASS', { ruleId: 'rule_1' }),  // GOLD
        createLadderCheck(1, 'PASS', { ruleId: 'rule_2' }),  // SILVER
        createLadderCheck(10, 'NOT_MET', { ruleId: 'rule_3' }), // FAIL (> bronze threshold)
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });
  });

  describe('baseline evaluation', () => {
    it('baselineMet true when GOLD meets GOLD baseline', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(0)];

      const result = evaluator.evaluate(rulepack, checks, 'GOLD', 'CIRCUIT');

      expect(result.baselineMet).toBe(true);
      expect(result.baselineRequired).toBe('GOLD');
    });

    it('baselineMet false when SILVER does not meet GOLD baseline', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(1)];

      const result = evaluator.evaluate(rulepack, checks, 'GOLD', 'CIRCUIT');

      expect(result.badgeLevel).toBe('SILVER');
      expect(result.baselineMet).toBe(false);
    });

    it('baselineMet true when GOLD exceeds BRONZE baseline', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(0)];

      const result = evaluator.evaluate(rulepack, checks, 'BRONZE', 'CIRCUIT');

      expect(result.badgeLevel).toBe('GOLD');
      expect(result.baselineMet).toBe(true);
    });

    it('baselineMet false when FAIL does not meet any baseline', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(10)];

      const result = evaluator.evaluate(rulepack, checks, 'BRONZE', 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });
  });

  describe('error handling', () => {
    it('returns NOT_EVALUATED when no check has tier set', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createTruthCheckResult({
          observedValue: { someOtherField: true },
          blockingStatus: 'EVALUABLE',
          tier: undefined, // No tier set by enricher
        }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rationale).toContain('No tier data');
    });
  });

  describe('reads check.tier (not observedValue)', () => {
    it('uses check.tier even when observedValue has no numeric structure', () => {
      const rulepack = createLadderRulepack();
      const checks = [
        createTruthCheckResult({
          ruleId: 'test_ladder_rule',
          rulepackId: 'test_rulepack',
          observedValue: { text: 'non-numeric' }, // No numeric value
          displayValue: 'non-numeric',
          blockingStatus: 'EVALUABLE',
          tier: 'SILVER', // Set by enricher
        }),
      ];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.badgeLevel).toBe('SILVER');
      expect(result.baselineMet).toBe(true); // No baseline required
    });
  });

  describe('rationale messages', () => {
    it('includes "Gold achieved" for GOLD tier', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(0)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.rationale).toContain('Gold achieved');
      expect(result.rationale).toContain('0 ≤ 0');
    });

    it('includes "Below all tiers" for FAIL tier', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(10)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.rationale).toContain('Below all tiers');
      expect(result.rationale).toContain('10 > 5');
    });

    it('includes next tier info for SILVER tier', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(1)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.rationale).toContain('Silver achieved');
      expect(result.rationale).toContain('Next: Gold');
    });

    it('includes next tier info for BRONZE tier', () => {
      const rulepack = createLadderRulepack();
      const checks = [createLadderCheck(3)];

      const result = evaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

      expect(result.rationale).toContain('Bronze achieved');
      expect(result.rationale).toContain('Next: Silver');
    });

    it('GATEKEEPER pass rationale includes blocking count', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createGatekeeperCheck('PASS', { ruleId: 'rule_1' }),
        createGatekeeperCheck('PASS', { ruleId: 'rule_2' }),
      ];

      const result = new UnifiedGatekeeperEvaluator().evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.rationale).toBe('All 2 blocking rules passed');
    });

    it('GATEKEEPER fail rationale includes failure count', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createGatekeeperCheck('PASS', { ruleId: 'rule_1' }),
        createGatekeeperCheck('NOT_MET', { ruleId: 'rule_2' }),
        createGatekeeperCheck('NOT_MET', { ruleId: 'rule_3' }),
      ];

      const result = new UnifiedGatekeeperEvaluator().evaluate(rulepack, checks, undefined, 'CORE');

      expect(result.rationale).toBe('2 of 3 blocking rules need attention');
    });
  });
});

// ============================================================
// Result Structure Tests
// ============================================================

describe('Unified Badge Evaluator Result Structure', () => {
  const gatekeeperEvaluator = new UnifiedGatekeeperEvaluator();
  const ladderEvaluator = new UnifiedLadderEvaluator();

  it('GATEKEEPER includes correct badgeType', () => {
    const rulepack = createGatekeeperRulepack();
    const checks = [createGatekeeperCheck('PASS')];

    const result = gatekeeperEvaluator.evaluate(rulepack, checks, undefined, 'CORE');

    expect(result.badgeType).toBe('GATEKEEPER');
  });

  it('LADDER includes correct badgeType', () => {
    const rulepack = createLadderRulepack();
    const checks = [createLadderCheck(0)];

    const result = ladderEvaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

    expect(result.badgeType).toBe('LADDER');
  });

  it('includes rulepackId and pillarId from rulepack', () => {
    const rulepack = createGatekeeperRulepack({ id: 'my_rulepack', pillarId: 'my_pillar' });
    const checks = [createGatekeeperCheck('PASS')];

    const result = gatekeeperEvaluator.evaluate(rulepack, checks, undefined, 'CORE');

    expect(result.rulepackId).toBe('my_rulepack');
    expect(result.pillarId).toBe('my_pillar');
  });

  it('includes achievementType from parameter', () => {
    const rulepack = createLadderRulepack();
    const checks = [createLadderCheck(0)];

    const result = ladderEvaluator.evaluate(rulepack, checks, undefined, 'CIRCUIT');

    expect(result.achievementType).toBe('CIRCUIT');
  });

  it('baselineRequired is set when provided', () => {
    const rulepack = createGatekeeperRulepack();
    const checks = [createGatekeeperCheck('PASS')];

    const result = gatekeeperEvaluator.evaluate(rulepack, checks, 'PASS', 'CORE');

    expect(result.baselineRequired).toBe('PASS');
  });

  it('baselineRequired is undefined when not provided', () => {
    const rulepack = createGatekeeperRulepack();
    const checks = [createGatekeeperCheck('PASS')];

    const result = gatekeeperEvaluator.evaluate(rulepack, checks, undefined, 'CORE');

    expect(result.baselineRequired).toBeUndefined();
  });
});
