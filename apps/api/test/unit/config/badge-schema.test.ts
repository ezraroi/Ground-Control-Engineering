// apps/api/test/unit/config/badge-schema.test.ts
// Unit tests for BadgeConfigSchema discriminated union
//
// These tests verify that invalid badge configurations are rejected at parse time,
// making invalid states structurally unrepresentable.

import { describe, it, expect } from 'vitest';
import { BadgeConfigSchema } from '../../../src/config/schemas.js';

describe('BadgeConfigSchema (discriminated union)', () => {
  describe('GATEKEEPER', () => {
    it('accepts GATEKEEPER with baseline PASS', () => {
      const result = BadgeConfigSchema.safeParse({ type: 'GATEKEEPER', baseline: 'PASS' });
      expect(result.success).toBe(true);
    });

    it('accepts GATEKEEPER with baseline NONE', () => {
      const result = BadgeConfigSchema.safeParse({ type: 'GATEKEEPER', baseline: 'NONE' });
      expect(result.success).toBe(true);
    });

    it('rejects GATEKEEPER with baseline GOLD', () => {
      const result = BadgeConfigSchema.safeParse({ type: 'GATEKEEPER', baseline: 'GOLD' });
      expect(result.success).toBe(false);
    });

    it('rejects GATEKEEPER with baseline SILVER', () => {
      const result = BadgeConfigSchema.safeParse({ type: 'GATEKEEPER', baseline: 'SILVER' });
      expect(result.success).toBe(false);
    });

    it('rejects GATEKEEPER with baseline BRONZE', () => {
      const result = BadgeConfigSchema.safeParse({ type: 'GATEKEEPER', baseline: 'BRONZE' });
      expect(result.success).toBe(false);
    });

    it('rejects GATEKEEPER with thresholds (thresholds are per-rule, not badge-level)', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'GATEKEEPER',
        baseline: 'PASS',
        thresholds: { gold: 0, silver: 2, bronze: 5 },
      });
      // Zod strict mode: extra keys on the GATEKEEPER discriminant should be stripped or cause error
      // In default mode, extra keys are stripped. Ensure thresholds is NOT in the output.
      if (result.success) {
        expect(result.data).not.toHaveProperty('thresholds');
      }
    });
  });

  describe('LADDER', () => {
    it('accepts LADDER with baseline GOLD and valid thresholds', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'GOLD',
        thresholds: { gold: 0, silver: 2, bronze: 5 },
      });
      expect(result.success).toBe(true);
    });

    it('accepts LADDER with baseline SILVER and valid thresholds', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'SILVER',
        thresholds: { gold: 0, silver: 2, bronze: 5 },
      });
      expect(result.success).toBe(true);
    });

    it('accepts LADDER with baseline BRONZE and valid thresholds', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'BRONZE',
        thresholds: { gold: 0, silver: 2, bronze: 5 },
      });
      expect(result.success).toBe(true);
    });

    it('accepts LADDER with baseline NONE and valid thresholds', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'NONE',
        thresholds: { gold: 0, silver: 2, bronze: 5 },
      });
      expect(result.success).toBe(true);
    });

    it('rejects LADDER with baseline PASS', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'PASS',
        thresholds: { gold: 0, silver: 2, bronze: 5 },
      });
      expect(result.success).toBe(false);
    });

    it('rejects LADDER without thresholds', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'GOLD',
      });
      expect(result.success).toBe(false);
    });

    it('rejects LADDER with incomplete thresholds (missing gold)', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'GOLD',
        thresholds: { silver: 2, bronze: 5 },
      });
      expect(result.success).toBe(false);
    });

    it('rejects LADDER with non-numeric thresholds', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'GOLD',
        thresholds: { gold: '0', silver: '2', bronze: '5' },
      });
      expect(result.success).toBe(false);
    });

    it('rejects LADDER with object thresholds', () => {
      const result = BadgeConfigSchema.safeParse({
        type: 'LADDER',
        baseline: 'GOLD',
        thresholds: { gold: { maxScore: 0 }, silver: { maxScore: 2 }, bronze: { maxScore: 5 } },
      });
      expect(result.success).toBe(false);
    });
  });

  describe('invalid badge type', () => {
    it('rejects unknown badge type', () => {
      const result = BadgeConfigSchema.safeParse({ type: 'STREAK', baseline: 'PASS' });
      expect(result.success).toBe(false);
    });

    it('rejects missing type', () => {
      const result = BadgeConfigSchema.safeParse({ baseline: 'PASS' });
      expect(result.success).toBe(false);
    });
  });
});
