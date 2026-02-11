// apps/api/test/unit/enrichment/pillar-readiness.test.ts
// Tests for the new pillar readiness logic in ScoringPolicyV1
//
// KEY CHANGE: TELEMETRY_MISSING only when ALL required rulepacks are blocked.
// A single blocked rulepack among evaluable ones → PRE_FLIGHT, not TM.

import { describe, it, expect, beforeEach } from 'vitest';
import { ScoringPolicyV1 } from '../../../src/enrichment/scoring-policy.js';
import type { RulepackResult, TruthCheckResult, RulepackBadgeResult } from '../../../src/domain/interfaces/snapshot.js';
import type { PillarConfig } from '../../../src/domain/interfaces/pillar.js';

const testPillars: PillarConfig[] = [
  { id: 'p1', name: 'Pillar 1', description: 'Test' },
  { id: 'p2', name: 'Pillar 2', description: 'Test' },
];

function buildRulepack(overrides: {
  rulepackId: string;
  pillarId: string;
  badgeLevel: string;
  baselineRequired?: string;
  baselineMet: boolean;
  checks?: TruthCheckResult[];
}): RulepackResult {
  const { rulepackId, pillarId, badgeLevel, baselineRequired, baselineMet, checks = [] } = overrides;
  const badge: RulepackBadgeResult = {
    rulepackId,
    pillarId,
    badgeType: 'GATEKEEPER',
    badgeLevel: badgeLevel as RulepackBadgeResult['badgeLevel'],
    achievementType: 'CORE',
    ...(baselineRequired !== undefined && { baselineRequired: baselineRequired as RulepackBadgeResult['baselineRequired'] }),
    baselineMet,
  };
  return { rulepackId, pillarId, applicability: 'APPLICABLE', badge, checks };
}

function buildCheck(overrides: {
  blockingStatus: 'EVALUABLE' | 'BLOCKED' | 'NEUTRAL';
  status?: 'PASS' | 'NOT_MET' | 'ERROR';
  rulepackId?: string;
  pillarId?: string;
}): TruthCheckResult {
  return {
    ruleId: 'rule-1',
    checkId: 'check-1',
    pillarId: overrides.pillarId ?? 'p1',
    rulepackId: overrides.rulepackId ?? 'rp-1',
    status: overrides.status ?? 'PASS',
    observedValue: null,
    displayValue: 'test',
    blockingStatus: overrides.blockingStatus,
  };
}

describe('ScoringPolicyV1 pillar readiness', () => {
  let policy: ScoringPolicyV1;

  beforeEach(() => {
    policy = new ScoringPolicyV1(testPillars);
  });

  it('all required rulepacks evaluable and passing → FLIGHT_READY', () => {
    const rp1 = buildRulepack({
      rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
      checks: [buildCheck({ blockingStatus: 'EVALUABLE' })],
    });
    const rp2 = buildRulepack({
      rulepackId: 'rp-2', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
      checks: [buildCheck({ blockingStatus: 'EVALUABLE', rulepackId: 'rp-2' })],
    });

    const output = policy.apply([rp1, rp2]);

    expect(output.pillarReadiness['p1']).toBe('FLIGHT_READY');
    expect(output.pillarReadinessReasons['p1']).toContain('All baselines met');
  });

  it('some required rulepacks failing → PRE_FLIGHT', () => {
    const rp1 = buildRulepack({
      rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
      checks: [buildCheck({ blockingStatus: 'EVALUABLE' })],
    });
    const rp2 = buildRulepack({
      rulepackId: 'rp-2', pillarId: 'p1', badgeLevel: 'NOT_MET', baselineRequired: 'PASS', baselineMet: false,
      checks: [buildCheck({ blockingStatus: 'EVALUABLE', status: 'NOT_MET', rulepackId: 'rp-2' })],
    });

    const output = policy.apply([rp1, rp2]);

    expect(output.pillarReadiness['p1']).toBe('PRE_FLIGHT');
    expect(output.pillarReadinessReasons['p1']).toBe('Some baselines not met');
  });

  it('1 of 5 required rulepacks blocked → PRE_FLIGHT (not TM)', () => {
    const evaluable = Array.from({ length: 4 }, (_, i) =>
      buildRulepack({
        rulepackId: `rp-${i}`, pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
        checks: [buildCheck({ blockingStatus: 'EVALUABLE', rulepackId: `rp-${i}` })],
      })
    );
    const blocked = buildRulepack({
      rulepackId: 'rp-blocked', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED', baselineRequired: 'PASS', baselineMet: false,
      checks: [buildCheck({ blockingStatus: 'BLOCKED', rulepackId: 'rp-blocked' })],
    });

    const output = policy.apply([...evaluable, blocked]);

    // KEY ASSERTION: partial blocking does NOT make it TM
    expect(output.pillarReadiness['p1']).toBe('FLIGHT_READY');
    expect(output.pillarReadinessReasons['p1']).toContain('blocked, score-neutral');
  });

  it('ALL required rulepacks blocked → TELEMETRY_MISSING', () => {
    const blocked1 = buildRulepack({
      rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED', baselineRequired: 'PASS', baselineMet: false,
      checks: [buildCheck({ blockingStatus: 'BLOCKED' })],
    });
    const blocked2 = buildRulepack({
      rulepackId: 'rp-2', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED', baselineRequired: 'PASS', baselineMet: false,
      checks: [buildCheck({ blockingStatus: 'BLOCKED', rulepackId: 'rp-2' })],
    });

    const output = policy.apply([blocked1, blocked2]);

    expect(output.pillarReadiness['p1']).toBe('TELEMETRY_MISSING');
    expect(output.pillarReadinessReasons['p1']).toContain('All');
    expect(output.pillarReadinessReasons['p1']).toContain('blocked');
  });

  it('all checks NEUTRAL → PRE_FLIGHT (not applicable)', () => {
    const rp = buildRulepack({
      rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED', baselineRequired: 'PASS', baselineMet: false,
      checks: [buildCheck({ blockingStatus: 'NEUTRAL' })],
    });

    const output = policy.apply([rp]);

    expect(output.pillarReadiness['p1']).toBe('PRE_FLIGHT');
    expect(output.pillarReadinessReasons['p1']).toContain('not applicable');
  });

  it('mixed: some blocked, some evaluable passing → FLIGHT_READY', () => {
    const evaluable = buildRulepack({
      rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
      checks: [buildCheck({ blockingStatus: 'EVALUABLE' })],
    });
    const blocked = buildRulepack({
      rulepackId: 'rp-2', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED', baselineRequired: 'PASS', baselineMet: false,
      checks: [buildCheck({ blockingStatus: 'BLOCKED', rulepackId: 'rp-2' })],
    });
    const neutral = buildRulepack({
      rulepackId: 'rp-3', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED',  baselineMet: false,
      checks: [buildCheck({ blockingStatus: 'NEUTRAL', rulepackId: 'rp-3' })],
    });

    const output = policy.apply([evaluable, blocked, neutral]);

    // Only 1 required evaluable and it passes → FLIGHT_READY (blocked is score-neutral)
    expect(output.pillarReadiness['p1']).toBe('FLIGHT_READY');
  });

  describe('signalCoveragePct', () => {
    it('computes correctly with all evaluable', () => {
      const rp1 = buildRulepack({
        rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
        checks: [buildCheck({ blockingStatus: 'EVALUABLE' })],
      });

      const output = policy.apply([rp1]);

      expect(output.signalCoveragePct).toBe(100);
    });

    it('computes correctly with partial blocking', () => {
      const evaluable = buildRulepack({
        rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
        checks: [buildCheck({ blockingStatus: 'EVALUABLE' })],
      });
      const blocked = buildRulepack({
        rulepackId: 'rp-2', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED', baselineRequired: 'PASS', baselineMet: false,
        checks: [buildCheck({ blockingStatus: 'BLOCKED', rulepackId: 'rp-2' })],
      });

      const output = policy.apply([evaluable, blocked]);

      expect(output.signalCoveragePct).toBe(50);
    });

    it('is 100 when no required rulepacks exist', () => {
      const optional = buildRulepack({
        rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'PASS',  baselineMet: true,
        checks: [buildCheck({ blockingStatus: 'EVALUABLE' })],
      });

      const output = policy.apply([optional]);

      expect(output.signalCoveragePct).toBe(100);
    });
  });

  describe('blockedRulepackIds', () => {
    it('lists blocked required rulepacks', () => {
      const evaluable = buildRulepack({
        rulepackId: 'rp-ok', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
        checks: [buildCheck({ blockingStatus: 'EVALUABLE', rulepackId: 'rp-ok' })],
      });
      const blocked = buildRulepack({
        rulepackId: 'rp-blocked', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED', baselineRequired: 'PASS', baselineMet: false,
        checks: [buildCheck({ blockingStatus: 'BLOCKED', rulepackId: 'rp-blocked' })],
      });

      const output = policy.apply([evaluable, blocked]);

      expect(output.blockedRulepackIds).toEqual(['rp-blocked']);
    });

    it('is empty when all required rulepacks evaluable', () => {
      const rp = buildRulepack({
        rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
        checks: [buildCheck({ blockingStatus: 'EVALUABLE' })],
      });

      const output = policy.apply([rp]);

      expect(output.blockedRulepackIds).toEqual([]);
    });

    it('does not include optional blocked rulepacks', () => {
      const optionalBlocked = buildRulepack({
        rulepackId: 'rp-opt', pillarId: 'p1', badgeLevel: 'NOT_EVALUATED',  baselineMet: false,
        checks: [buildCheck({ blockingStatus: 'BLOCKED', rulepackId: 'rp-opt' })],
      });

      const output = policy.apply([optionalBlocked]);

      expect(output.blockedRulepackIds).toEqual([]);
    });
  });

  describe('no rulepacks for pillar → TELEMETRY_MISSING', () => {
    it('marks empty pillar as TELEMETRY_MISSING', () => {
      // p1 has rulepacks, p2 does not
      const rp = buildRulepack({
        rulepackId: 'rp-1', pillarId: 'p1', badgeLevel: 'PASS', baselineRequired: 'PASS', baselineMet: true,
        checks: [buildCheck({ blockingStatus: 'EVALUABLE' })],
      });

      const output = policy.apply([rp]);

      expect(output.pillarReadiness['p1']).toBe('FLIGHT_READY');
      expect(output.pillarReadiness['p2']).toBe('TELEMETRY_MISSING');
    });
  });
});
