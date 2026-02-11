// apps/web/src/lib/__tests__/recommendation-visuals.test.ts
// Configuration validation for recommendation type visuals.
// Ensures exhaustiveness, semantic CSS variable usage, and icon uniqueness.

import { describe, it, expect } from 'vitest';
import { RECOMMENDATION_TYPE_CONFIG, getRecommendationVisuals } from '../recommendation-visuals';
import type { UpgradeType } from '@ground-control/shared';

/** All UpgradeType values — adding a new type without updating the config should break this test */
const ALL_UPGRADE_TYPES: UpgradeType[] = [
  'PROTECT_VITALITY',
  'UNBLOCK_TELEMETRY',
  'REACH_BASELINE',
  'REDUCE_FRICTION',
  'OPTIMIZE',
];

describe('RECOMMENDATION_TYPE_CONFIG', () => {
  describe('Exhaustiveness', () => {
    it('has an entry for every UpgradeType', () => {
      for (const type of ALL_UPGRADE_TYPES) {
        expect(RECOMMENDATION_TYPE_CONFIG[type]).toBeDefined();
        expect(RECOMMENDATION_TYPE_CONFIG[type].icon).toBeDefined();
        expect(RECOMMENDATION_TYPE_CONFIG[type].textColor).toBeTruthy();
        expect(RECOMMENDATION_TYPE_CONFIG[type].bgColor).toBeTruthy();
        expect(RECOMMENDATION_TYPE_CONFIG[type].borderColor).toBeTruthy();
      }
    });

    it('has no extra entries beyond known UpgradeTypes', () => {
      const configKeys = Object.keys(RECOMMENDATION_TYPE_CONFIG);
      expect(configKeys).toHaveLength(ALL_UPGRADE_TYPES.length);
      for (const key of configKeys) {
        expect(ALL_UPGRADE_TYPES).toContain(key);
      }
    });
  });

  describe('Semantic CSS variables', () => {
    it('all textColor classes reference --gc-rec-* CSS variables', () => {
      for (const type of ALL_UPGRADE_TYPES) {
        const { textColor } = RECOMMENDATION_TYPE_CONFIG[type];
        expect(textColor).toMatch(/--gc-rec-/);
      }
    });

    it('all bgColor classes reference --gc-rec-* CSS variables', () => {
      for (const type of ALL_UPGRADE_TYPES) {
        const { bgColor } = RECOMMENDATION_TYPE_CONFIG[type];
        expect(bgColor).toMatch(/--gc-rec-/);
      }
    });

    it('all borderColor classes reference --gc-rec-* CSS variables', () => {
      for (const type of ALL_UPGRADE_TYPES) {
        const { borderColor } = RECOMMENDATION_TYPE_CONFIG[type];
        expect(borderColor).toMatch(/--gc-rec-/);
      }
    });

    it('no color classes use raw Tailwind colors (e.g., emerald-500, orange-500, blue-500)', () => {
      const rawTailwindPattern = /text-(emerald|orange|blue|purple|green|red|yellow)-\d{3}/;
      for (const type of ALL_UPGRADE_TYPES) {
        const config = RECOMMENDATION_TYPE_CONFIG[type];
        expect(config.textColor).not.toMatch(rawTailwindPattern);
        expect(config.bgColor).not.toMatch(rawTailwindPattern);
        expect(config.borderColor).not.toMatch(rawTailwindPattern);
      }
    });
  });

  describe('Icon uniqueness', () => {
    it('no two UpgradeTypes share the same icon component', () => {
      const icons = ALL_UPGRADE_TYPES.map(type => RECOMMENDATION_TYPE_CONFIG[type].icon);
      const uniqueIcons = new Set(icons);
      expect(uniqueIcons.size).toBe(ALL_UPGRADE_TYPES.length);
    });
  });
});

describe('getRecommendationVisuals', () => {
  it('returns the same config as direct property access', () => {
    for (const type of ALL_UPGRADE_TYPES) {
      expect(getRecommendationVisuals(type)).toBe(RECOMMENDATION_TYPE_CONFIG[type]);
    }
  });
});
