// apps/api/test/unit/enrichment/baseline-applicability.test.ts
// Tests for the structural fix: explicit baseline + rulepack applicability
//
// These tests verify the end-to-end enrichment flow:
// 1. Rulepack badge.baseline → baselineRequired on badge result
// 2. Rulepack applicability (APPLICABLE/NOT_APPLICABLE/BLOCKED) → stamped on result
// 3. baseline: NONE → baselineRequired is undefined (informational rulepack)
// 4. Flight readiness exclusion for NOT_APPLICABLE and baseline NONE rulepacks

import { describe, it, expect } from 'vitest';
import { Enricher } from '../../../src/enrichment/enricher.js';
import type { RulepackConfig } from '../../../src/domain/interfaces/rulepack.js';
import type { WindowType } from '../../../src/domain/interfaces/check.js';
import type { RawRuleResult } from '../../../src/enrichment/enricher.js';

// ============================================================
// Test Helpers
// ============================================================

function createRulepack(overrides: Partial<RulepackConfig> = {}): RulepackConfig {
  return {
    id: 'test-rulepack',
    name: 'Test Rulepack',
    pillarId: 'test-pillar',
    badge: { type: 'GATEKEEPER', baseline: 'PASS' },
    rules: [{ ruleId: 'test-rule', checkId: 'test-check', threshold: { field: 'exists', operator: 'equals', value: true } }],
    ...overrides,
  };
}

function createRawResult(overrides: Partial<RawRuleResult> = {}): RawRuleResult {
  return {
    ruleId: 'test-rule',
    checkId: 'test-check',
    rulepackId: 'test-rulepack',
    pillarId: 'test-pillar',
    measurement: {
      observedValue: { exists: true },
      displayValue: 'Passed',
    },
    windowType: 'STATIC' as WindowType,
    ruleConfig: { ruleId: 'test-rule', checkId: 'test-check', threshold: { field: 'exists', operator: 'equals', value: true } },
    ...overrides,
  };
}

function createNotApplicableResult(overrides: Partial<RawRuleResult> = {}): RawRuleResult {
  return {
    ruleId: 'test-rule',
    checkId: 'test-check',
    rulepackId: 'test-rulepack',
    pillarId: 'test-pillar',
    measurement: {
      observedValue: null,
      displayValue: 'N/A',
      error: {
        kind: 'NOT_APPLICABLE',
        message: 'Context not available',
        missingContextKey: 'datadog',
      },
    },
    windowType: 'STATIC' as WindowType,
    ruleConfig: { ruleId: 'test-rule', checkId: 'test-check' },
    ...overrides,
  };
}

function createBlockedResult(overrides: Partial<RawRuleResult> = {}): RawRuleResult {
  return {
    ruleId: 'test-rule',
    checkId: 'test-check',
    rulepackId: 'test-rulepack',
    pillarId: 'test-pillar',
    measurement: {
      observedValue: null,
      displayValue: 'N/A',
      error: {
        kind: 'COLLECTOR_FAILED',
        message: 'API timeout',
      },
    },
    windowType: 'STATIC' as WindowType,
    ruleConfig: { ruleId: 'test-rule', checkId: 'test-check' },
    ...overrides,
  };
}

// ============================================================
// Tests
// ============================================================

describe('Explicit baseline on rulepack badge config', () => {
  const enricher = new Enricher();

  describe('baseline: PASS', () => {
    it('stamps baselineRequired as PASS on badge result', () => {
      const rulepack = createRulepack({ badge: { type: 'GATEKEEPER', baseline: 'PASS' } });
      const result = enricher.enrichRulepack(rulepack, [createRawResult()]);

      expect(result.badge.baselineRequired).toBe('PASS');
    });

    it('baselineMet is true when badge level meets baseline', () => {
      const rulepack = createRulepack({ badge: { type: 'GATEKEEPER', baseline: 'PASS' } });
      const result = enricher.enrichRulepack(rulepack, [createRawResult()]);

      expect(result.badge.baselineMet).toBe(true);
    });
  });

  describe('baseline: GOLD (LADDER)', () => {
    it('stamps baselineRequired as GOLD on badge result', () => {
      const rulepack = createRulepack({
        badge: {
          type: 'LADDER',
          baseline: 'GOLD',
          thresholds: { gold: 0, silver: 2, bronze: 5 },
        },
        rules: [{ ruleId: 'test-rule', checkId: 'test-check' }],
      });
      const rawResult = createRawResult({
        measurement: { observedValue: { value: 0 }, displayValue: '0' },
      });

      const result = enricher.enrichRulepack(rulepack, [rawResult]);

      expect(result.badge.baselineRequired).toBe('GOLD');
      expect(result.badge.baselineMet).toBe(true);
    });
  });

  describe('baseline: NONE (informational rulepack)', () => {
    it('stamps baselineRequired as undefined when baseline is NONE', () => {
      const rulepack = createRulepack({ badge: { type: 'GATEKEEPER', baseline: 'NONE' } });
      const result = enricher.enrichRulepack(rulepack, [createRawResult()]);

      expect(result.badge.baselineRequired).toBeUndefined();
    });

    it('baselineMet is true when baseline is NONE (informational never blocks)', () => {
      const rulepack = createRulepack({ badge: { type: 'GATEKEEPER', baseline: 'NONE' } });
      const result = enricher.enrichRulepack(rulepack, [createRawResult()]);

      expect(result.badge.baselineMet).toBe(true);
    });

    it('NOT_MET badge with NONE baseline: does not block readiness', () => {
      const rulepack = createRulepack({ badge: { type: 'GATEKEEPER', baseline: 'NONE' } });
      const rawResult = createRawResult({
        measurement: { observedValue: { exists: false }, displayValue: 'Not found' },
      });

      const result = enricher.enrichRulepack(rulepack, [rawResult]);

      // Badge is NOT_MET, baselineMet reflects badge status (false)
      // But baselineRequired is undefined — readiness consumers check
      // `baselineRequired !== undefined` to determine if rulepack blocks readiness
      expect(result.badge.badgeLevel).toBe('NOT_MET');
      expect(result.badge.baselineRequired).toBeUndefined();
      expect(result.badge.baselineMet).toBe(false);
      // KEY: readiness exclusion is driven by baselineRequired, NOT baselineMet
      expect(result.badge.baselineRequired !== undefined).toBe(false);
    });
  });
});

describe('Rulepack applicability stamped during enrichment', () => {
  const enricher = new Enricher();

  it('stamps APPLICABLE when checks are evaluable', () => {
    const rulepack = createRulepack();
    const result = enricher.enrichRulepack(rulepack, [createRawResult()]);

    expect(result.applicability).toBe('APPLICABLE');
  });

  it('stamps NOT_APPLICABLE when all checks are neutral', () => {
    const rulepack = createRulepack();
    const result = enricher.enrichRulepack(rulepack, [createNotApplicableResult()]);

    expect(result.applicability).toBe('NOT_APPLICABLE');
  });

  it('stamps BLOCKED when any check is blocked', () => {
    const rulepack = createRulepack();
    const result = enricher.enrichRulepack(rulepack, [createBlockedResult()]);

    expect(result.applicability).toBe('BLOCKED');
  });

  it('stamps APPLICABLE for mixed evaluable and neutral checks', () => {
    const rulepack = createRulepack({
      rules: [
        { ruleId: 'rule-1', checkId: 'check-1', threshold: { field: 'exists', operator: 'equals', value: true } },
        { ruleId: 'rule-2', checkId: 'check-2' },
      ],
    });
    const results = [
      createRawResult({ ruleId: 'rule-1' }),
      createNotApplicableResult({ ruleId: 'rule-2' }),
    ];

    const result = enricher.enrichRulepack(rulepack, results);

    expect(result.applicability).toBe('APPLICABLE');
  });
});

describe('Baseline NONE + NOT_APPLICABLE interaction', () => {
  const enricher = new Enricher();

  it('informational rulepack (baseline: NONE) that is NOT_APPLICABLE: both flags set', () => {
    const rulepack = createRulepack({
      id: 'service_coupling',
      badge: { type: 'LADDER', baseline: 'NONE', thresholds: { gold: 3, silver: 5, bronze: 7 } },
      rules: [{ ruleId: 'dep-count', checkId: 'datadog_deps' }],
    });
    const result = enricher.enrichRulepack(rulepack, [createNotApplicableResult({ ruleId: 'dep-count' })]);

    // Both mechanisms flag this rulepack as non-blocking:
    // 1. applicability = NOT_APPLICABLE (no telemetry)
    // 2. baselineRequired = undefined (NONE baseline)
    expect(result.applicability).toBe('NOT_APPLICABLE');
    expect(result.badge.baselineRequired).toBeUndefined();
  });

  it('informational rulepack (baseline: NONE) that IS applicable: still informational', () => {
    const rulepack = createRulepack({
      id: 'service_coupling',
      badge: { type: 'LADDER', baseline: 'NONE', thresholds: { gold: 3, silver: 5, bronze: 7 } },
      rules: [{ ruleId: 'dep-count', checkId: 'datadog_deps' }],
    });
    const rawResult = createRawResult({
      ruleId: 'dep-count',
      measurement: { observedValue: { value: 4 }, displayValue: '4 dependencies' },
    });

    const result = enricher.enrichRulepack(rulepack, [rawResult]);

    // Rulepack is APPLICABLE and evaluated, but doesn't block readiness
    expect(result.applicability).toBe('APPLICABLE');
    expect(result.badge.badgeLevel).toBe('SILVER');
    expect(result.badge.baselineRequired).toBeUndefined();
    expect(result.badge.baselineMet).toBe(true); // NONE baseline is always met
  });

  it('required rulepack (baseline: GOLD) that is NOT_APPLICABLE: excluded from readiness', () => {
    const rulepack = createRulepack({
      id: 'safety_net',
      badge: { type: 'LADDER', baseline: 'GOLD', thresholds: { gold: 0, silver: 2, bronze: 5 } },
      rules: [{ ruleId: 'stability', checkId: 'runtime' }],
    });
    const result = enricher.enrichRulepack(rulepack, [createNotApplicableResult({ ruleId: 'stability' })]);

    // Has a baseline requirement but telemetry is not applicable
    expect(result.applicability).toBe('NOT_APPLICABLE');
    expect(result.badge.baselineRequired).toBe('GOLD');
  });
});

describe('Config-driven baseline (no pillar lookup)', () => {
  const enricher = new Enricher();

  it('enrichRulepack reads baseline from rulepack.badge.baseline, not from external parameter', () => {
    const rulepack = createRulepack({ badge: { type: 'GATEKEEPER', baseline: 'PASS' } });
    const result = enricher.enrichRulepack(rulepack, [createRawResult()]);

    // enrichRulepack signature has no baselineRequired parameter
    // baseline is read from rulepack.badge.baseline
    expect(result.badge.baselineRequired).toBe('PASS');
  });

  it('different rulepacks can declare different baselines independently', () => {
    const rp1 = createRulepack({
      id: 'rp-gold',
      badge: { type: 'LADDER', baseline: 'GOLD', thresholds: { gold: 0, silver: 2, bronze: 5 } },
      rules: [{ ruleId: 'r1', checkId: 'c1' }],
    });
    const rp2 = createRulepack({
      id: 'rp-none',
      badge: { type: 'GATEKEEPER', baseline: 'NONE' },
      rules: [{ ruleId: 'r2', checkId: 'c2', threshold: { field: 'exists', operator: 'equals', value: true } }],
    });

    const result1 = enricher.enrichRulepack(rp1, [
      createRawResult({ ruleId: 'r1', rulepackId: 'rp-gold', measurement: { observedValue: { value: 0 }, displayValue: '0' } }),
    ]);
    const result2 = enricher.enrichRulepack(rp2, [
      createRawResult({ ruleId: 'r2', rulepackId: 'rp-none' }),
    ]);

    expect(result1.badge.baselineRequired).toBe('GOLD');
    expect(result2.badge.baselineRequired).toBeUndefined();
  });
});
