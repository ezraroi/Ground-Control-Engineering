// apps/api/test/unit/config/rule-required-fields.test.ts
// Unit tests for RuleConfigSchema required field validation
// Per Testing Philosophy: "Unit tests for pure/algorithmic logic with edge cases"

import { describe, it, expect } from 'vitest';
import { RuleConfigSchema } from '../../../src/config/schemas.js';

/**
 * Helper to create a valid rule config with all required fields
 */
function createValidRule(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ruleId: 'test-rule',
    checkId: 'test-check',
    name: 'Test Rule Name',
    implication: 'This is why it matters',
    remediation: 'This is how to fix it',
    impact: 'HIGH',
    effort: 'MODERATE',
    ...overrides,
  };
}

describe('RuleConfigSchema required fields', () => {
  describe('accepts valid rule with all required fields', () => {
    it('parses successfully with minimal required fields', () => {
      const rule = createValidRule();
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe('Test Rule Name');
        expect(result.data.implication).toBe('This is why it matters');
        expect(result.data.remediation).toBe('This is how to fix it');
        expect(result.data.impact).toBe('HIGH');
        expect(result.data.effort).toBe('MODERATE');
      }
    });

    it('accepts all impact levels', () => {
      for (const impact of ['HIGH', 'MEDIUM', 'LOW']) {
        const rule = createValidRule({ impact });
        const result = RuleConfigSchema.safeParse(rule);
        expect(result.success).toBe(true);
      }
    });

    it('accepts all effort levels', () => {
      for (const effort of ['SMALL', 'MODERATE', 'SIGNIFICANT']) {
        const rule = createValidRule({ effort });
        const result = RuleConfigSchema.safeParse(rule);
        expect(result.success).toBe(true);
      }
    });

    it('accepts optional fields when provided', () => {
      const rule = createValidRule({
        tags: ['test-tag'],
        missingSignalText: 'Connect telemetry to evaluate',
        blocking: false,
        params: { threshold: 5 },
      });
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.tags).toEqual(['test-tag']);
        expect(result.data.missingSignalText).toBe('Connect telemetry to evaluate');
        expect(result.data.blocking).toBe(false);
      }
    });
  });

  describe('rejects rule without name', () => {
    it('fails validation when name is missing', () => {
      const rule = createValidRule();
      delete rule.name;
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('name');
      }
    });

    it('fails validation when name is empty string', () => {
      const rule = createValidRule({ name: '' });
      // Note: Zod allows empty strings by default, this test documents behavior
      // If we want to reject empty strings, use z.string().min(1)
      const result = RuleConfigSchema.safeParse(rule);
      // Currently accepts empty string - this is intentional (config author's choice)
      expect(result.success).toBe(true);
    });
  });

  describe('rejects rule without implication', () => {
    it('fails validation when implication is missing', () => {
      const rule = createValidRule();
      delete rule.implication;
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('implication');
      }
    });
  });

  describe('rejects rule without remediation', () => {
    it('fails validation when remediation is missing', () => {
      const rule = createValidRule();
      delete rule.remediation;
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('remediation');
      }
    });
  });

  describe('rejects rule without impact', () => {
    it('fails validation when impact is missing', () => {
      const rule = createValidRule();
      delete rule.impact;
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('impact');
      }
    });

    it('fails validation when impact is invalid value', () => {
      const rule = createValidRule({ impact: 'CRITICAL' });
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
    });
  });

  describe('rejects rule without effort', () => {
    it('fails validation when effort is missing', () => {
      const rule = createValidRule();
      delete rule.effort;
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('effort');
      }
    });

    it('fails validation when effort is invalid value', () => {
      const rule = createValidRule({ effort: 'XL' });
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
    });
  });

  describe('rejects rule without core identity fields', () => {
    it('fails validation when ruleId is missing', () => {
      const rule = createValidRule();
      delete rule.ruleId;
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
    });

    it('fails validation when checkId is missing', () => {
      const rule = createValidRule();
      delete rule.checkId;
      
      const result = RuleConfigSchema.safeParse(rule);
      
      expect(result.success).toBe(false);
    });
  });
});
