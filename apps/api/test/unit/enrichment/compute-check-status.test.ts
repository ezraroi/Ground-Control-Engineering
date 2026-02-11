// apps/api/test/unit/enrichment/compute-check-status.test.ts
// Tests for computeCheckStatus function
//
// Key behavior:
// - GATEKEEPER: Blocking rules MUST have threshold defined (fail-fast).
// - LADDER: Enricher applies rulepack tier thresholds. PASS = in any tier, FAIL = below all tiers.

import { describe, it, expect } from 'vitest';
import { computeCheckStatus } from '../../../src/enrichment/enricher.js';
import type { MeasurementResult } from '../../../src/domain/interfaces/check.js';
import type { RuleConfig, ThresholdConfig, LadderThresholds } from '../../../src/domain/interfaces/rulepack.js';

// ============================================================
// Test Helpers
// ============================================================

function createMeasurement(
  observedValue: unknown,
  error?: { kind: 'COLLECTOR_FAILED' | 'NOT_APPLICABLE'; message: string },
): MeasurementResult {
  return {
    observedValue,
    displayValue: String(observedValue),
    error,
  };
}

function createRuleConfig(
  ruleId: string,
  threshold?: ThresholdConfig,
): RuleConfig {
  return {
    ruleId,
    checkId: 'test-check',
    threshold,
  };
}

// ============================================================
// Tests
// ============================================================

describe('computeCheckStatus', () => {
  describe('with valid threshold', () => {
    it('returns PASS when threshold is met (equals)', () => {
      const measurement = createMeasurement({ exists: true });
      const rule = createRuleConfig('test', {
        field: 'exists',
        operator: 'equals',
        value: true,
      });

      const status = computeCheckStatus(measurement, rule);

      expect(status).toBe('PASS');
    });

    it('returns FAIL when threshold is not met (equals)', () => {
      const measurement = createMeasurement({ exists: false });
      const rule = createRuleConfig('test', {
        field: 'exists',
        operator: 'equals',
        value: true,
      });

      const status = computeCheckStatus(measurement, rule);

      expect(status).toBe('NOT_MET');
    });

    it('returns PASS when threshold is met (gte)', () => {
      const measurement = createMeasurement({ matchCount: 2 });
      const rule = createRuleConfig('test', {
        field: 'matchCount',
        operator: 'gte',
        value: 1,
      });

      const status = computeCheckStatus(measurement, rule);

      expect(status).toBe('PASS');
    });

    it('returns FAIL when threshold is not met (gte)', () => {
      const measurement = createMeasurement({ matchCount: 0 });
      const rule = createRuleConfig('test', {
        field: 'matchCount',
        operator: 'gte',
        value: 1,
      });

      const status = computeCheckStatus(measurement, rule);

      expect(status).toBe('NOT_MET');
    });

    it('supports nested field access (dot notation)', () => {
      const measurement = createMeasurement({ files: ['a.txt', 'b.txt'] });
      const rule = createRuleConfig('test', {
        field: 'files.length',
        operator: 'gt',
        value: 0,
      });

      const status = computeCheckStatus(measurement, rule);

      expect(status).toBe('PASS');
    });
  });

  describe('with measurement error', () => {
    it('returns ERROR when measurement has COLLECTOR_FAILED error', () => {
      const measurement = createMeasurement(null, {
        kind: 'COLLECTOR_FAILED',
        message: 'Connection failed',
      });
      const rule = createRuleConfig('test', {
        field: 'exists',
        operator: 'equals',
        value: true,
      });

      const status = computeCheckStatus(measurement, rule);

      expect(status).toBe('ERROR');
    });

    it('returns ERROR when measurement has NOT_APPLICABLE error', () => {
      const measurement = createMeasurement(null, {
        kind: 'NOT_APPLICABLE',
        message: 'Context not available',
      });
      const rule = createRuleConfig('test', {
        field: 'exists',
        operator: 'equals',
        value: true,
      });

      const status = computeCheckStatus(measurement, rule);

      expect(status).toBe('ERROR');
    });
  });

  describe('GATEKEEPER missing threshold (fail-fast)', () => {
    it('throws error when threshold is undefined for GATEKEEPER', () => {
      const measurement = createMeasurement({ exists: true });
      const rule = createRuleConfig('missing-threshold-rule');

      expect(() => computeCheckStatus(measurement, rule, 'GATEKEEPER')).toThrow(
        'GATEKEEPER rule "missing-threshold-rule" missing threshold'
      );
    });

    it('throws with actionable error message mentioning config validation', () => {
      const measurement = createMeasurement({ exists: true });
      const rule = createRuleConfig('my-rule');

      expect(() => computeCheckStatus(measurement, rule, 'GATEKEEPER')).toThrow(
        'This is a config validation bug'
      );
      expect(() => computeCheckStatus(measurement, rule, 'GATEKEEPER')).toThrow(
        'validateGatekeeperRulepacks'
      );
    });

    it('throws even when observedValue could be inferred (no fallback)', () => {
      // Previously this would fallback to checking { exists: boolean }
      const measurement = createMeasurement({ exists: true });
      const rule = createRuleConfig('no-fallback-rule');

      expect(() => computeCheckStatus(measurement, rule, 'GATEKEEPER')).toThrow(
        'missing threshold'
      );
    });

    it('throws even when observedValue has matchedFiles (no fallback)', () => {
      // Previously this would fallback to checking matchedFiles.length > 0
      const measurement = createMeasurement({ matchedFiles: ['README.md'] });
      const rule = createRuleConfig('no-fallback-rule');

      expect(() => computeCheckStatus(measurement, rule, 'GATEKEEPER')).toThrow(
        'missing threshold'
      );
    });

    it('throws even when observedValue has hasXxx pattern (no fallback)', () => {
      // Previously this would fallback to checking hasXxx boolean
      const measurement = createMeasurement({ hasConfig: true });
      const rule = createRuleConfig('no-fallback-rule');

      expect(() => computeCheckStatus(measurement, rule, 'GATEKEEPER')).toThrow(
        'missing threshold'
      );
    });
  });

  describe('LADDER with tier thresholds', () => {
    // ci_performance-style thresholds (lower is better, in seconds)
    const thresholds: LadderThresholds = {
      gold: 480,     // ≤8 minutes
      silver: 900,   // ≤15 minutes
      bronze: 1500,  // ≤25 minutes
    };

    it('returns FAIL when value is below all tiers (below BRONZE)', () => {
      const measurement = createMeasurement({ value: 1555 }); // P90 = 25m 55s
      const rule = createRuleConfig('deployment_speed_p90');

      const status = computeCheckStatus(measurement, rule, 'LADDER', thresholds);

      expect(status).toBe('NOT_MET');
    });

    it('returns PASS when value meets BRONZE threshold', () => {
      const measurement = createMeasurement({ value: 1500 }); // exactly at bronze
      const rule = createRuleConfig('deployment_speed_p90');

      const status = computeCheckStatus(measurement, rule, 'LADDER', thresholds);

      expect(status).toBe('PASS');
    });

    it('returns PASS when value meets SILVER threshold', () => {
      const measurement = createMeasurement({ value: 700 });
      const rule = createRuleConfig('deployment_speed_p90');

      const status = computeCheckStatus(measurement, rule, 'LADDER', thresholds);

      expect(status).toBe('PASS');
    });

    it('returns PASS when value meets GOLD threshold', () => {
      const measurement = createMeasurement({ value: 300 });
      const rule = createRuleConfig('deployment_speed_p90');

      const status = computeCheckStatus(measurement, rule, 'LADDER', thresholds);

      expect(status).toBe('PASS');
    });

    it('returns ERROR when measurement has error regardless of thresholds', () => {
      const measurement = createMeasurement(null, {
        kind: 'COLLECTOR_FAILED',
        message: 'Connection failed',
      });
      const rule = createRuleConfig('deployment_speed_p90');

      const status = computeCheckStatus(measurement, rule, 'LADDER', thresholds);

      expect(status).toBe('ERROR');
    });

    it('returns PASS when value cannot be extracted as numeric', () => {
      // Non-numeric observedValue — enricher can't apply tier, defers to badge evaluator
      const measurement = createMeasurement({ someOtherField: true });
      const rule = createRuleConfig('deployment_speed_p90');

      const status = computeCheckStatus(measurement, rule, 'LADDER', thresholds);

      expect(status).toBe('PASS');
    });
  });

  describe('LADDER without tier thresholds (no badge thresholds provided)', () => {
    it('returns PASS when no ladder thresholds provided', () => {
      const measurement = createMeasurement({ value: 5 });
      const rule = createRuleConfig('ladder-rule');

      const status = computeCheckStatus(measurement, rule, 'LADDER');

      expect(status).toBe('PASS');
    });

    it('returns ERROR when LADDER rule has error', () => {
      const measurement = createMeasurement(null, {
        kind: 'COLLECTOR_FAILED',
        message: 'Connection failed',
      });
      const rule = createRuleConfig('ladder-rule');

      const status = computeCheckStatus(measurement, rule, 'LADDER');

      expect(status).toBe('ERROR');
    });

    it('applies rule-level threshold if defined for LADDER rule', () => {
      const measurement = createMeasurement({ value: 5 });
      const rule = createRuleConfig('ladder-rule', {
        field: 'value',
        operator: 'lte',
        value: 10,
      });

      const status = computeCheckStatus(measurement, rule, 'LADDER');

      expect(status).toBe('PASS');
    });
  });

  describe('default badge type', () => {
    it('defaults to GATEKEEPER when badge type not specified', () => {
      const measurement = createMeasurement({ exists: true });
      const rule = createRuleConfig('missing-threshold-rule');

      // Default should be GATEKEEPER which throws
      expect(() => computeCheckStatus(measurement, rule)).toThrow(
        'GATEKEEPER rule "missing-threshold-rule" missing threshold'
      );
    });
  });
});
