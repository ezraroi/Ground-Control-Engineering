// apps/api/test/unit/config/baseline-validation.test.ts
// Unit tests for baseline-to-badge-type semantic compatibility validation
//
// Schema-enforced constraints (BadgeConfigSchema discriminated union):
// - GATEKEEPER baseline: PASS | NONE (invalid combos rejected at parse time)
// - LADDER baseline: NONE | BRONZE | SILVER | GOLD (PASS rejected at parse time)
//
// Remaining semantic constraint tested here:
// - GATEKEEPER with baseline != NONE must have at least one blocking rule (empty gate prevention)

import { describe, it, expect } from 'vitest';
import { validateBaselineCompatibility } from '../../../src/config/loader.js';
import type { RulepackConfig, ThresholdConfig } from '../../../src/domain/interfaces/rulepack.js';

const validThreshold: ThresholdConfig = {
  field: 'exists',
  operator: 'equals',
  value: true,
};

function createGatekeeperRulepack(overrides: Partial<RulepackConfig> = {}): RulepackConfig {
  return {
    id: 'test-gatekeeper',
    name: 'Test GATEKEEPER Rulepack',
    pillarId: 'test-pillar',
    badge: { type: 'GATEKEEPER', baseline: 'PASS' },
    rules: [
      { ruleId: 'test-rule', checkId: 'test-check', threshold: validThreshold },
    ],
    ...overrides,
  };
}

function createLadderRulepack(overrides: Partial<RulepackConfig> = {}): RulepackConfig {
  return {
    id: 'test-ladder',
    name: 'Test LADDER Rulepack',
    pillarId: 'test-pillar',
    badge: {
      type: 'LADDER',
      baseline: 'BRONZE',
      thresholds: { gold: 0, silver: 2, bronze: 5 },
    },
    rules: [
      { ruleId: 'ladder-rule', checkId: 'ladder-check' },
    ],
    ...overrides,
  };
}

describe('validateBaselineCompatibility', () => {
  // Note: GATEKEEPER baseline GOLD/BRONZE/SILVER and LADDER baseline PASS
  // are now structurally impossible — rejected at schema parse time.
  // See badge-schema.test.ts for parse-level validation tests.

  describe('valid baseline combinations (pass-through)', () => {
    it('accepts GATEKEEPER with baseline PASS', () => {
      const rulepacks = [createGatekeeperRulepack({ badge: { type: 'GATEKEEPER', baseline: 'PASS' } })];
      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });

    it('accepts GATEKEEPER with baseline NONE', () => {
      const rulepacks = [createGatekeeperRulepack({ badge: { type: 'GATEKEEPER', baseline: 'NONE' } })];
      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });

    it('accepts LADDER with baseline BRONZE', () => {
      const rulepacks = [createLadderRulepack({ badge: { type: 'LADDER', baseline: 'BRONZE', thresholds: { gold: 0, silver: 2, bronze: 5 } } })];
      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });

    it('accepts LADDER with baseline SILVER', () => {
      const rulepacks = [createLadderRulepack({ badge: { type: 'LADDER', baseline: 'SILVER', thresholds: { gold: 0, silver: 2, bronze: 5 } } })];
      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });

    it('accepts LADDER with baseline GOLD', () => {
      const rulepacks = [createLadderRulepack({ badge: { type: 'LADDER', baseline: 'GOLD', thresholds: { gold: 0, silver: 2, bronze: 5 } } })];
      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });

    it('accepts LADDER with baseline NONE', () => {
      const rulepacks = [createLadderRulepack({ badge: { type: 'LADDER', baseline: 'NONE', thresholds: { gold: 0, silver: 2, bronze: 5 } } })];
      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });
  });

  describe('empty gate prevention — GATEKEEPER with baseline must have blocking rules', () => {
    it('accepts GATEKEEPER with baseline PASS when at least one rule is blocking (default)', () => {
      const rulepacks = [createGatekeeperRulepack({
        badge: { type: 'GATEKEEPER', baseline: 'PASS' },
        rules: [
          { ruleId: 'blocking-rule', checkId: 'check', threshold: validThreshold },
        ],
      })];

      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });

    it('accepts GATEKEEPER with baseline PASS when at least one rule is explicitly blocking', () => {
      const rulepacks = [createGatekeeperRulepack({
        badge: { type: 'GATEKEEPER', baseline: 'PASS' },
        rules: [
          { ruleId: 'non-blocking', checkId: 'check', blocking: false, threshold: validThreshold },
          { ruleId: 'blocking', checkId: 'check', blocking: true, threshold: validThreshold },
        ],
      })];

      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });

    it('throws when GATEKEEPER with baseline PASS has all rules blocking: false', () => {
      const rulepacks = [createGatekeeperRulepack({
        id: 'empty-gate',
        badge: { type: 'GATEKEEPER', baseline: 'PASS' },
        rules: [
          { ruleId: 'rule-1', checkId: 'check', blocking: false, threshold: validThreshold },
          { ruleId: 'rule-2', checkId: 'check', blocking: false, threshold: validThreshold },
        ],
      })];

      expect(() => validateBaselineCompatibility(rulepacks)).toThrow(
        'GATEKEEPER rulepack "empty-gate" has baseline="PASS" but no blocking rules'
      );
      expect(() => validateBaselineCompatibility(rulepacks)).toThrow(
        'at least one rule that can fail the gate'
      );
    });

    it('skips empty gate check when GATEKEEPER has baseline NONE', () => {
      const rulepacks = [createGatekeeperRulepack({
        badge: { type: 'GATEKEEPER', baseline: 'NONE' },
        rules: [
          { ruleId: 'rule-1', checkId: 'check', blocking: false, threshold: validThreshold },
        ],
      })];

      // baseline NONE = informational, no gate needed
      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });
  });

  describe('multiple rulepacks', () => {
    it('validates all rulepacks in the list', () => {
      const rulepacks = [
        createGatekeeperRulepack({ id: 'valid-gk', badge: { type: 'GATEKEEPER', baseline: 'PASS' } }),
        createLadderRulepack({ id: 'valid-ladder' }),
      ];

      expect(() => validateBaselineCompatibility(rulepacks)).not.toThrow();
    });
  });
});
