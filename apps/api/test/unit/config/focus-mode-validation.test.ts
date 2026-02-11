// apps/api/test/unit/config/focus-mode-validation.test.ts
// Unit tests for focus-modes.yaml schema validation

import { describe, it, expect } from 'vitest';
import {
  FocusModeIdSchema,
  CategoryMultipliersSchema,
  FocusModeConfigSchema,
  FocusModesFileSchema,
  type FocusModeConfig,
} from '../../../src/config/focus-mode-schemas.js';

describe('Focus Mode Schema Validation', () => {
  describe('FocusModeIdSchema', () => {
    it('accepts valid focus mode IDs', () => {
      expect(FocusModeIdSchema.parse('BASELINE_READY')).toBe('BASELINE_READY');
      expect(FocusModeIdSchema.parse('BREAK_LESS')).toBe('BREAK_LESS');
      expect(FocusModeIdSchema.parse('SHIP_FASTER')).toBe('SHIP_FASTER');
      expect(FocusModeIdSchema.parse('REDUCE_FRICTION')).toBe('REDUCE_FRICTION');
    });

    it('rejects invalid focus mode IDs', () => {
      expect(() => FocusModeIdSchema.parse('INVALID')).toThrow();
      expect(() => FocusModeIdSchema.parse('baseline_ready')).toThrow();
      expect(() => FocusModeIdSchema.parse('')).toThrow();
    });
  });

  describe('CategoryMultipliersSchema', () => {
    it('accepts valid category multipliers', () => {
      const valid = {
        unblock_telemetry: 2.0,
        reach_baseline: 2.0,
        protect_vitality: 1.2,
        reduce_friction: 0.8,
        optimize: 0.8,
      };

      const result = CategoryMultipliersSchema.parse(valid);

      expect(result.unblock_telemetry).toBe(2.0);
      expect(result.reach_baseline).toBe(2.0);
      expect(result.protect_vitality).toBe(1.2);
      expect(result.reduce_friction).toBe(0.8);
      expect(result.optimize).toBe(0.8);
    });

    it('rejects multipliers below minimum (0.1)', () => {
      const invalid = {
        unblock_telemetry: 0.05, // Below 0.1
        reach_baseline: 1.0,
        protect_vitality: 1.0,
        reduce_friction: 1.0,
        optimize: 1.0,
      };

      expect(() => CategoryMultipliersSchema.parse(invalid)).toThrow();
    });

    it('rejects multipliers above maximum (10.0)', () => {
      const invalid = {
        unblock_telemetry: 15.0, // Above 10.0
        reach_baseline: 1.0,
        protect_vitality: 1.0,
        reduce_friction: 1.0,
        optimize: 1.0,
      };

      expect(() => CategoryMultipliersSchema.parse(invalid)).toThrow();
    });

    it('requires all category fields', () => {
      const incomplete = {
        unblock_telemetry: 2.0,
        reach_baseline: 2.0,
        // Missing protect_vitality, reduce_friction, optimize
      };

      expect(() => CategoryMultipliersSchema.parse(incomplete)).toThrow();
    });
  });

  describe('FocusModeConfigSchema', () => {
    const validFocusMode: FocusModeConfig = {
      id: 'BASELINE_READY',
      label: 'Get Baseline Ready',
      description: 'Prioritize mastery blockers',
      categoryMultipliers: {
        unblock_telemetry: 2.0,
        reach_baseline: 2.0,
        protect_vitality: 1.2,
        reduce_friction: 0.8,
        optimize: 0.8,
      },
      tagBoost: ['faster-recovery'],
      tagBoostMultiplier: 1.3,
    };

    it('accepts valid focus mode config', () => {
      const result = FocusModeConfigSchema.parse(validFocusMode);

      expect(result.id).toBe('BASELINE_READY');
      expect(result.label).toBe('Get Baseline Ready');
      expect(result.tagBoost).toEqual(['faster-recovery']);
      expect(result.tagBoostMultiplier).toBe(1.3);
    });

    it('accepts empty tagBoost array', () => {
      const withEmptyTags = { ...validFocusMode, tagBoost: [] };

      const result = FocusModeConfigSchema.parse(withEmptyTags);

      expect(result.tagBoost).toEqual([]);
    });

    it('rejects tagBoostMultiplier below 1.0', () => {
      const invalid = { ...validFocusMode, tagBoostMultiplier: 0.5 };

      expect(() => FocusModeConfigSchema.parse(invalid)).toThrow();
    });

    it('rejects tagBoostMultiplier above 2.0', () => {
      const invalid = { ...validFocusMode, tagBoostMultiplier: 2.5 };

      expect(() => FocusModeConfigSchema.parse(invalid)).toThrow();
    });

    it('rejects empty label', () => {
      const invalid = { ...validFocusMode, label: '' };

      expect(() => FocusModeConfigSchema.parse(invalid)).toThrow();
    });

    it('rejects empty description', () => {
      const invalid = { ...validFocusMode, description: '' };

      expect(() => FocusModeConfigSchema.parse(invalid)).toThrow();
    });

    it('validates tag format (lowercase alphanumeric with hyphens)', () => {
      const validTags = { ...validFocusMode, tagBoost: ['faster-recovery', 'safer-deploys'] };
      expect(() => FocusModeConfigSchema.parse(validTags)).not.toThrow();

      const invalidTags = { ...validFocusMode, tagBoost: ['UPPERCASE-TAG'] };
      expect(() => FocusModeConfigSchema.parse(invalidTags)).toThrow();
    });
  });

  describe('FocusModesFileSchema', () => {
    const createValidFocusMode = (id: string): FocusModeConfig => ({
      id: id as FocusModeConfig['id'],
      label: `${id} Label`,
      description: `${id} Description`,
      categoryMultipliers: {
        unblock_telemetry: 1.0,
        reach_baseline: 1.0,
        protect_vitality: 1.0,
        reduce_friction: 1.0,
        optimize: 1.0,
      },
      tagBoost: [],
      tagBoostMultiplier: 1.3,
    });

    it('accepts valid focus modes file with all 4 modes', () => {
      const valid = {
        version: 1,
        focusModes: [
          createValidFocusMode('BASELINE_READY'),
          createValidFocusMode('BREAK_LESS'),
          createValidFocusMode('SHIP_FASTER'),
          createValidFocusMode('REDUCE_FRICTION'),
        ],
      };

      const result = FocusModesFileSchema.parse(valid);

      expect(result.version).toBe(1);
      expect(result.focusModes).toHaveLength(4);
    });

    it('rejects version other than 1', () => {
      const invalid = {
        version: 2,
        focusModes: [
          createValidFocusMode('BASELINE_READY'),
          createValidFocusMode('BREAK_LESS'),
          createValidFocusMode('SHIP_FASTER'),
          createValidFocusMode('REDUCE_FRICTION'),
        ],
      };

      expect(() => FocusModesFileSchema.parse(invalid)).toThrow();
    });

    it('rejects fewer than 4 focus modes', () => {
      const invalid = {
        version: 1,
        focusModes: [
          createValidFocusMode('BASELINE_READY'),
          createValidFocusMode('BREAK_LESS'),
          // Missing SHIP_FASTER and REDUCE_FRICTION
        ],
      };

      expect(() => FocusModesFileSchema.parse(invalid)).toThrow();
    });

    it('rejects more than 4 focus modes', () => {
      const invalid = {
        version: 1,
        focusModes: [
          createValidFocusMode('BASELINE_READY'),
          createValidFocusMode('BREAK_LESS'),
          createValidFocusMode('SHIP_FASTER'),
          createValidFocusMode('REDUCE_FRICTION'),
          createValidFocusMode('BASELINE_READY'), // Duplicate
        ],
      };

      expect(() => FocusModesFileSchema.parse(invalid)).toThrow();
    });

    it('rejects missing required focus modes', () => {
      const invalid = {
        version: 1,
        focusModes: [
          createValidFocusMode('BASELINE_READY'),
          createValidFocusMode('BASELINE_READY'), // Duplicate, missing others
          createValidFocusMode('BASELINE_READY'),
          createValidFocusMode('BASELINE_READY'),
        ],
      };

      expect(() => FocusModesFileSchema.parse(invalid)).toThrow();
    });
  });
});
