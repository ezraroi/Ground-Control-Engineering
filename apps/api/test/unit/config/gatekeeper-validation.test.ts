// apps/api/test/unit/config/gatekeeper-validation.test.ts
// Unit tests for GATEKEEPER rulepack validation rules
//
// Key validation rules:
// 1. The `blocking` property is only valid for GATEKEEPER badge type.
// 2. Blocking GATEKEEPER rules MUST have a threshold defined (fail-fast).
// Using blocking on LADDER rulepacks is a configuration error.

import { describe, it, expect } from 'vitest';
import { validateGatekeeperRulepacks } from '../../../src/config/loader.js';
import type { RulepackConfig, ThresholdConfig } from '../../../src/domain/interfaces/rulepack.js';

// Valid threshold for testing
const validThreshold: ThresholdConfig = {
  field: 'exists',
  operator: 'equals',
  value: true,
};

// Helper to create minimal valid GATEKEEPER rulepack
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

// Helper to create minimal valid LADDER rulepack
function createLadderRulepack(overrides: Partial<RulepackConfig> = {}): RulepackConfig {
  return {
    id: 'test-ladder',
    name: 'Test LADDER Rulepack',
    pillarId: 'test-pillar',
    badge: {
      type: 'LADDER',
      thresholds: { gold: 0, silver: 2, bronze: 5 },
    },
    rules: [
      { ruleId: 'ladder-rule', checkId: 'ladder-check' },
    ],
    ...overrides,
  };
}

describe('validateGatekeeperRulepacks', () => {
  describe('blocking property on GATEKEEPER (allowed)', () => {
    it('passes when GATEKEEPER rule has blocking: true with threshold', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          rules: [
            { ruleId: 'blocking-rule', checkId: 'test-check', blocking: true, threshold: validThreshold },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).not.toThrow();
    });

    it('passes when GATEKEEPER rule has blocking: false WITH threshold', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          rules: [
            { ruleId: 'non-blocking-rule', checkId: 'test-check', blocking: false, threshold: validThreshold },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).not.toThrow();
    });

    it('passes when GATEKEEPER rule has no blocking property but has threshold (default blocking)', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          rules: [
            { ruleId: 'default-rule', checkId: 'test-check', threshold: validThreshold },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).not.toThrow();
    });

    it('passes when GATEKEEPER has mixed blocking and non-blocking rules (all with threshold)', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          rules: [
            { ruleId: 'rule-1', checkId: 'check-1', blocking: true, threshold: validThreshold },
            { ruleId: 'rule-2', checkId: 'check-2', blocking: false, threshold: validThreshold }, // non-blocking still needs threshold
            { ruleId: 'rule-3', checkId: 'check-3', threshold: validThreshold }, // default blocking
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).not.toThrow();
    });
  });

  describe('threshold requirement for ALL GATEKEEPER rules', () => {
    it('rejects GATEKEEPER blocking rule without threshold', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          id: 'missing-threshold-pack',
          rules: [
            { ruleId: 'no-threshold-rule', checkId: 'test-check', blocking: true },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'GATEKEEPER rule "no-threshold-rule" in rulepack "missing-threshold-pack" missing threshold'
      );
    });

    it('rejects GATEKEEPER default-blocking rule without threshold', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          id: 'default-blocking-pack',
          rules: [
            { ruleId: 'default-rule', checkId: 'test-check' }, // no blocking set = default true
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'GATEKEEPER rule "default-rule" in rulepack "default-blocking-pack" missing threshold'
      );
    });

    it('rejects GATEKEEPER non-blocking rule without threshold', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          id: 'non-blocking-pack',
          rules: [
            { ruleId: 'optional-rule', checkId: 'test-check', blocking: false },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'GATEKEEPER rule "optional-rule" in rulepack "non-blocking-pack" missing threshold'
      );
    });

    it('provides actionable error message for missing threshold', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          id: 'my-rulepack',
          rules: [
            { ruleId: 'my-rule', checkId: 'my-check', blocking: true },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'All GATEKEEPER rules must define a threshold to compute PASS/FAIL status'
      );
    });
  });

  describe('blocking property on LADDER (forbidden)', () => {
    it('rejects when LADDER rule has blocking: true', () => {
      const rulepacks = [
        createLadderRulepack({
          id: 'invalid-ladder',
          rules: [
            { ruleId: 'bad-rule', checkId: 'ladder-check', blocking: true },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'Rule "bad-rule" in rulepack "invalid-ladder" has blocking=true'
      );
      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'but blocking is only valid for GATEKEEPER badge type'
      );
      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'badge.type="LADDER"'
      );
    });

    it('rejects when LADDER rule has blocking: false', () => {
      const rulepacks = [
        createLadderRulepack({
          id: 'invalid-ladder-2',
          rules: [
            { ruleId: 'bad-rule-2', checkId: 'ladder-check', blocking: false },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'Rule "bad-rule-2" in rulepack "invalid-ladder-2" has blocking=false'
      );
    });

    it('passes when LADDER rule has no blocking property', () => {
      const rulepacks = [
        createLadderRulepack({
          rules: [
            { ruleId: 'valid-ladder-rule', checkId: 'ladder-check' },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).not.toThrow();
    });
  });

  describe('multiple rulepacks validation', () => {
    it('passes when all rulepacks have valid threshold configuration', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          id: 'gk-1',
          rules: [{ ruleId: 'gk-rule-1', checkId: 'check', blocking: false, threshold: validThreshold }],
        }),
        createGatekeeperRulepack({
          id: 'gk-2',
          rules: [{ ruleId: 'gk-rule-2', checkId: 'check', blocking: true, threshold: validThreshold }],
        }),
        createLadderRulepack({ id: 'ladder-1' }),
        createLadderRulepack({ id: 'ladder-2' }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).not.toThrow();
    });

    it('fails fast on first invalid rulepack (blocking on LADDER)', () => {
      const rulepacks = [
        createGatekeeperRulepack({ id: 'valid-gk' }),
        createLadderRulepack({
          id: 'invalid-ladder',
          rules: [{ ruleId: 'bad-rule', checkId: 'check', blocking: true }],
        }),
        createGatekeeperRulepack({ id: 'another-valid-gk' }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'Rule "bad-rule" in rulepack "invalid-ladder"'
      );
    });

    it('fails fast on first invalid rulepack (missing threshold)', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          id: 'gk-1',
          rules: [{ ruleId: 'valid-rule', checkId: 'check', threshold: validThreshold }],
        }),
        createGatekeeperRulepack({
          id: 'gk-missing-threshold',
          rules: [{ ruleId: 'missing-threshold', checkId: 'check', blocking: true }],
        }),
        createLadderRulepack({ id: 'ladder-1' }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'GATEKEEPER rule "missing-threshold" in rulepack "gk-missing-threshold" missing threshold'
      );
    });
  });

  describe('error message clarity', () => {
    it('provides clear error message for blocking on LADDER with rulepack and rule IDs', () => {
      const rulepacks = [
        createLadderRulepack({
          id: 'my-ladder-rulepack',
          rules: [
            { ruleId: 'my-specific-rule', checkId: 'check', blocking: false },
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'Rule "my-specific-rule" in rulepack "my-ladder-rulepack" has blocking=false, ' +
        'but blocking is only valid for GATEKEEPER badge type. ' +
        'Rulepack has badge.type="LADDER".'
      );
    });

    it('provides clear error message for missing threshold with guidance', () => {
      const rulepacks = [
        createGatekeeperRulepack({
          id: 'my-gk-rulepack',
          rules: [
            { ruleId: 'my-blocking-rule', checkId: 'check' }, // default blocking=true, no threshold
          ],
        }),
      ];

      expect(() => validateGatekeeperRulepacks(rulepacks)).toThrow(
        'GATEKEEPER rule "my-blocking-rule" in rulepack "my-gk-rulepack" missing threshold. ' +
        'All GATEKEEPER rules must define a threshold to compute PASS/FAIL status.'
      );
    });
  });

});
