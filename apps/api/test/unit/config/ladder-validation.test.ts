// apps/api/test/unit/config/ladder-validation.test.ts
// Unit tests for LADDER rulepack semantic validation rules
//
// Schema-enforced constraints (BadgeConfigSchema discriminated union):
// - badge.thresholds must exist for LADDER (required field)
// - badge.thresholds.{gold,silver,bronze} must be numbers (z.number())
// - baseline must be NONE | BRONZE | SILVER | GOLD (not PASS)
//
// Remaining semantic constraint tested here:
// - LADDER rules must NOT have params.thresholds (badge-level only)

import { describe, it, expect } from 'vitest';
import { validateLadderRulepacks } from '../../../src/config/loader.js';
import type { RulepackConfig } from '../../../src/domain/interfaces/rulepack.js';

// Helper to create minimal valid LADDER rulepack
function createLadderRulepack(overrides: Partial<RulepackConfig> = {}): RulepackConfig {
  return {
    id: 'test-ladder',
    name: 'Test LADDER Rulepack',
    pillarId: 'test-pillar',
    badge: {
      type: 'LADDER',
      baseline: 'GOLD',
      thresholds: {
        gold: 3,
        silver: 5,
        bronze: 7,
      },
    },
    rules: [
      { ruleId: 'test-rule', checkId: 'test-check' },
    ],
    ...overrides,
  };
}

// Helper to create GATEKEEPER rulepack (for comparison)
function createGatekeeperRulepack(): RulepackConfig {
  return {
    id: 'test-gatekeeper',
    name: 'Test GATEKEEPER Rulepack',
    pillarId: 'test-pillar',
    badge: { type: 'GATEKEEPER', baseline: 'PASS' },
    rules: [
      { ruleId: 'test-rule', checkId: 'test-check' },
    ],
  };
}

describe('validateLadderRulepacks', () => {
  describe('multi-rule support (unified model)', () => {
    it('passes when LADDER rulepack has exactly one rule', () => {
      const rulepacks = [createLadderRulepack()];

      expect(() => validateLadderRulepacks(rulepacks)).not.toThrow();
    });

    it('passes when LADDER rulepack has multiple rules (MIN aggregation)', () => {
      // Unified model: LADDER supports multiple rules with MIN aggregation
      const rulepacks = [
        createLadderRulepack({
          id: 'multi-rule-ladder',
          rules: [
            { ruleId: 'rule-1', checkId: 'check-1' },
            { ruleId: 'rule-2', checkId: 'check-2' },
          ],
        }),
      ];

      expect(() => validateLadderRulepacks(rulepacks)).not.toThrow();
    });

    it('passes when LADDER rulepack has zero rules (edge case)', () => {
      // Zero rules is valid - evaluator handles empty checks
      const rulepacks = [
        createLadderRulepack({
          id: 'no-rule-ladder',
          rules: [],
        }),
      ];

      expect(() => validateLadderRulepacks(rulepacks)).not.toThrow();
    });
  });

  describe('params.thresholds prohibition', () => {
    it('passes when LADDER rule has no params.thresholds', () => {
      const rulepacks = [
        createLadderRulepack({
          rules: [
            { ruleId: 'test-rule', checkId: 'test-check', params: { windowHours: 24 } },
          ],
        }),
      ];

      expect(() => validateLadderRulepacks(rulepacks)).not.toThrow();
    });

    it('rejects when LADDER rule has params.thresholds', () => {
      const rulepacks = [
        createLadderRulepack({
          id: 'thresholds-in-params',
          rules: [
            {
              ruleId: 'bad-rule',
              checkId: 'test-check',
              params: {
                thresholds: { gold: 3, silver: 5, bronze: 7 },
              },
            },
          ],
        }),
      ];

      expect(() => validateLadderRulepacks(rulepacks)).toThrow(
        'LADDER rulepack "thresholds-in-params" rule "bad-rule" has params.thresholds'
      );
      expect(() => validateLadderRulepacks(rulepacks)).toThrow(
        'Thresholds must be defined at badge level only'
      );
    });
  });

  // Note: badge.thresholds existence and numeric type are now enforced by
  // BadgeConfigSchema (Zod discriminated union). See badge-schema.test.ts.

  describe('non-LADDER rulepacks are ignored', () => {
    it('passes for GATEKEEPER rulepacks with any rule count', () => {
      const rulepacks = [
        createGatekeeperRulepack(),
        {
          ...createGatekeeperRulepack(),
          id: 'multi-rule-gatekeeper',
          rules: [
            { ruleId: 'rule-1', checkId: 'check-1' },
            { ruleId: 'rule-2', checkId: 'check-2' },
          ],
        },
      ];

      expect(() => validateLadderRulepacks(rulepacks)).not.toThrow();
    });

  });

  describe('multiple rulepacks validation', () => {
    it('passes when all LADDER rulepacks are valid', () => {
      const rulepacks = [
        createLadderRulepack({ id: 'ladder-1' }),
        createLadderRulepack({ id: 'ladder-2' }),
        createGatekeeperRulepack(),
      ];

      expect(() => validateLadderRulepacks(rulepacks)).not.toThrow();
    });
  });

});
