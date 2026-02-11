// apps/api/test/unit/spotlight/spotlight-schemas.test.ts
// Unit tests for spotlight schema validation

import { describe, it, expect } from 'vitest';
import {
  SpotlightConfigSchema,
  SpotlightMatchAnySchema,
  SpotlightsFileSchema,
} from '../../../src/config/spotlight-schemas.js';

describe('SpotlightSchemas', () => {
  describe('SpotlightMatchAnySchema', () => {
    it('validates with pillarIds only', () => {
      const result = SpotlightMatchAnySchema.safeParse({
        pillarIds: ['production_health'],
      });
      expect(result.success).toBe(true);
    });

    it('validates with rulepackIds only', () => {
      const result = SpotlightMatchAnySchema.safeParse({
        rulepackIds: ['safety_net'],
      });
      expect(result.success).toBe(true);
    });

    it('validates with ruleIds only', () => {
      const result = SpotlightMatchAnySchema.safeParse({
        ruleIds: ['runtime_stability_24h'],
      });
      expect(result.success).toBe(true);
    });

    it('validates with tags only', () => {
      const result = SpotlightMatchAnySchema.safeParse({
        tags: ['stability'],
      });
      expect(result.success).toBe(true);
    });

    it('validates with multiple selectors', () => {
      const result = SpotlightMatchAnySchema.safeParse({
        pillarIds: ['production_health'],
        rulepackIds: ['safety_net'],
        tags: ['stability'],
      });
      expect(result.success).toBe(true);
    });

    it('rejects empty object (no selectors)', () => {
      const result = SpotlightMatchAnySchema.safeParse({});
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('at least one selector');
      }
    });

    it('rejects empty arrays as selectors', () => {
      const result = SpotlightMatchAnySchema.safeParse({
        pillarIds: [],
      });
      expect(result.success).toBe(false);
    });

    it('rejects empty strings in arrays', () => {
      const result = SpotlightMatchAnySchema.safeParse({
        pillarIds: [''],
      });
      expect(result.success).toBe(false);
    });

    describe('tag pattern validation', () => {
      it('accepts valid tags', () => {
        const validTags = [
          'stability',
          'ci-cd',
          'kubernetes_deploy',
          'a1b2c3',
          'x',
        ];
        
        for (const tag of validTags) {
          const result = SpotlightMatchAnySchema.safeParse({ tags: [tag] });
          expect(result.success, `Tag "${tag}" should be valid`).toBe(true);
        }
      });

      it('rejects invalid tags', () => {
        const invalidTags = [
          'Uppercase',      // uppercase
          '-starts-dash',   // starts with dash
          '_starts_under',  // starts with underscore
          'has space',      // contains space
          'has.dot',        // contains dot
          'has@special',    // contains special char
        ];
        
        for (const tag of invalidTags) {
          const result = SpotlightMatchAnySchema.safeParse({ tags: [tag] });
          expect(result.success, `Tag "${tag}" should be invalid`).toBe(false);
        }
      });
    });
  });

  describe('SpotlightConfigSchema', () => {
    const validSpotlight = {
      id: 'test-spotlight',
      title: 'Test Spotlight',
      description: 'Test description',
      enabled: false,
      multiplier: 1.5,
      matchAny: {
        pillarIds: ['production_health'],
      },
    };

    it('validates a complete spotlight config', () => {
      const result = SpotlightConfigSchema.safeParse(validSpotlight);
      expect(result.success).toBe(true);
    });

    it('validates with optional ui metadata', () => {
      const result = SpotlightConfigSchema.safeParse({
        ...validSpotlight,
        ui: {
          badgeText: 'Spotlight',
          badgeIcon: 'shield',
        },
      });
      expect(result.success).toBe(true);
    });

    describe('required fields', () => {
      it('rejects missing id', () => {
        const { id: _, ...noId } = validSpotlight;
        const result = SpotlightConfigSchema.safeParse(noId);
        expect(result.success).toBe(false);
      });

      it('rejects missing title', () => {
        const { title: _, ...noTitle } = validSpotlight;
        const result = SpotlightConfigSchema.safeParse(noTitle);
        expect(result.success).toBe(false);
      });

      it('rejects missing description (required for "why")', () => {
        const { description: _, ...noDesc } = validSpotlight;
        const result = SpotlightConfigSchema.safeParse(noDesc);
        expect(result.success).toBe(false);
      });

      it('rejects missing enabled (no default)', () => {
        const { enabled: _, ...noEnabled } = validSpotlight;
        const result = SpotlightConfigSchema.safeParse(noEnabled);
        expect(result.success).toBe(false);
      });

      it('rejects missing multiplier', () => {
        const { multiplier: _, ...noMult } = validSpotlight;
        const result = SpotlightConfigSchema.safeParse(noMult);
        expect(result.success).toBe(false);
      });

      it('rejects missing matchAny', () => {
        const { matchAny: _, ...noMatch } = validSpotlight;
        const result = SpotlightConfigSchema.safeParse(noMatch);
        expect(result.success).toBe(false);
      });
    });

    describe('multiplier bounds', () => {
      it('accepts multiplier at minimum (1.0)', () => {
        const result = SpotlightConfigSchema.safeParse({
          ...validSpotlight,
          multiplier: 1.0,
        });
        expect(result.success).toBe(true);
      });

      it('accepts multiplier at maximum (2.0)', () => {
        const result = SpotlightConfigSchema.safeParse({
          ...validSpotlight,
          multiplier: 2.0,
        });
        expect(result.success).toBe(true);
      });

      it('rejects multiplier below minimum', () => {
        const result = SpotlightConfigSchema.safeParse({
          ...validSpotlight,
          multiplier: 0.9,
        });
        expect(result.success).toBe(false);
      });

      it('rejects multiplier above maximum', () => {
        const result = SpotlightConfigSchema.safeParse({
          ...validSpotlight,
          multiplier: 2.1,
        });
        expect(result.success).toBe(false);
      });
    });
  });

  describe('SpotlightsFileSchema', () => {
    it('validates a complete spotlights file', () => {
      const result = SpotlightsFileSchema.safeParse({
        version: 1,
        spotlights: [
          {
            id: 'spotlight-1',
            title: 'Spotlight 1',
            description: 'Description 1',
            enabled: false,
            multiplier: 1.5,
            matchAny: { pillarIds: ['production_health'] },
          },
          {
            id: 'spotlight-2',
            title: 'Spotlight 2',
            description: 'Description 2',
            enabled: false,
            multiplier: 1.7,
            matchAny: { tags: ['stability'] },
          },
        ],
      });
      expect(result.success).toBe(true);
    });

    it('validates empty spotlights array', () => {
      const result = SpotlightsFileSchema.safeParse({
        version: 1,
        spotlights: [],
      });
      expect(result.success).toBe(true);
    });

    it('requires version 1', () => {
      const result = SpotlightsFileSchema.safeParse({
        version: 2,
        spotlights: [],
      });
      expect(result.success).toBe(false);
    });

    it('rejects missing version', () => {
      const result = SpotlightsFileSchema.safeParse({
        spotlights: [],
      });
      expect(result.success).toBe(false);
    });
  });
});
