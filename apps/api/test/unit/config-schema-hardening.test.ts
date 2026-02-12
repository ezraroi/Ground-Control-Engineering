// apps/api/test/unit/config-schema-hardening.test.ts
// Unit tests for required description/rationale fields — fail-fast at startup

import { describe, it, expect } from 'vitest';
import { RulepackConfigSchema, PillarConfigSchema } from '../../src/config/schemas.js';

describe('Config schema hardening (Flight Manual)', () => {
  describe('RulepackConfigSchema', () => {
    const validRulepack = {
      id: 'test',
      name: 'Test',
      description: 'A test rulepack',
      rationale: 'For testing purposes',
      pillarId: 'test_pillar',
      badge: { type: 'GATEKEEPER', baseline: 'PASS' },
      rules: [{
        ruleId: 'r1',
        checkId: 'file_existence',
        name: 'Test Rule',
        implication: 'Test implication',
        remediation: 'Test remediation',
        impact: 'HIGH',
        effort: 'SMALL',
        threshold: { field: 'value', operator: 'gt', value: 0 },
      }],
    };

    it('validates when description and rationale are present', () => {
      const result = RulepackConfigSchema.safeParse(validRulepack);
      expect(result.success).toBe(true);
    });

    it('fails when description is missing', () => {
      const { description, ...withoutDescription } = validRulepack;
      const result = RulepackConfigSchema.safeParse(withoutDescription);
      expect(result.success).toBe(false);
    });

    it('fails when description is empty string', () => {
      const result = RulepackConfigSchema.safeParse({ ...validRulepack, description: '' });
      expect(result.success).toBe(false);
      if (!result.success) {
        const descError = result.error.issues.find(i => i.path.includes('description'));
        expect(descError?.message).toContain('Flight Manual');
      }
    });

    it('fails when rationale is missing', () => {
      const { rationale, ...withoutRationale } = validRulepack;
      const result = RulepackConfigSchema.safeParse(withoutRationale);
      expect(result.success).toBe(false);
    });

    it('fails when rationale is empty string', () => {
      const result = RulepackConfigSchema.safeParse({ ...validRulepack, rationale: '' });
      expect(result.success).toBe(false);
      if (!result.success) {
        const ratError = result.error.issues.find(i => i.path.includes('rationale'));
        expect(ratError?.message).toContain('Flight Manual');
      }
    });
  });

  describe('PillarConfigSchema', () => {
    it('validates when description is present', () => {
      const result = PillarConfigSchema.safeParse({
        id: 'test',
        name: 'Test Pillar',
        description: 'A test pillar description',
      });
      expect(result.success).toBe(true);
    });

    it('fails when description is missing', () => {
      const result = PillarConfigSchema.safeParse({
        id: 'test',
        name: 'Test Pillar',
      });
      expect(result.success).toBe(false);
    });

    it('fails when description is empty string', () => {
      const result = PillarConfigSchema.safeParse({
        id: 'test',
        name: 'Test Pillar',
        description: '',
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        const descError = result.error.issues.find(i => i.path.includes('description'));
        expect(descError?.message).toContain('Flight Manual');
      }
    });
  });
});
