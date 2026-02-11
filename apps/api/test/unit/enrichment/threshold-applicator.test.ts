// apps/api/test/unit/enrichment/threshold-applicator.test.ts
// Unit tests for ThresholdApplicator - the MEANING layer

import { describe, it, expect } from 'vitest';
import {
  getField,
  compare,
  applyBinaryThreshold,
  applyTieredThreshold,
  extractNumericValue,
  applyLadderThresholds,
} from '../../../src/enrichment/threshold-applicator.js';
import type { ThresholdConfig, LadderThresholds } from '../../../src/domain/interfaces/rulepack.js';

describe('getField', () => {
  it('extracts top-level field', () => {
    expect(getField({ name: 'test' }, 'name')).toBe('test');
  });

  it('extracts nested field', () => {
    expect(getField({ user: { profile: { age: 30 } } }, 'user.profile.age')).toBe(30);
  });

  it('extracts array length', () => {
    expect(getField({ items: [1, 2, 3] }, 'items.length')).toBe(3);
  });

  it('extracts nested array length', () => {
    expect(getField({ files: { matched: ['a', 'b'] } }, 'files.matched.length')).toBe(2);
  });

  it('returns undefined for missing field', () => {
    expect(getField({ a: 1 }, 'b')).toBeUndefined();
  });

  it('returns undefined for missing nested field', () => {
    expect(getField({ a: { b: 1 } }, 'a.c')).toBeUndefined();
  });

  it('returns undefined for null input', () => {
    expect(getField(null, 'any')).toBeUndefined();
  });

  it('returns undefined for undefined input', () => {
    expect(getField(undefined, 'any')).toBeUndefined();
  });

  it('handles numeric field access on arrays', () => {
    expect(getField({ items: ['a', 'b', 'c'] }, 'items.1')).toBe('b');
  });

  it('handles boolean values', () => {
    expect(getField({ enabled: true }, 'enabled')).toBe(true);
    expect(getField({ enabled: false }, 'enabled')).toBe(false);
  });
});

describe('compare', () => {
  describe('numeric comparison', () => {
    it('equals: returns true when equal', () => {
      expect(compare(5, 'equals', 5)).toBe(true);
    });

    it('equals: returns false when not equal', () => {
      expect(compare(5, 'equals', 6)).toBe(false);
    });

    it('gt: returns true when greater', () => {
      expect(compare(5, 'gt', 3)).toBe(true);
    });

    it('gt: returns false when equal', () => {
      expect(compare(5, 'gt', 5)).toBe(false);
    });

    it('gt: returns false when less', () => {
      expect(compare(5, 'gt', 7)).toBe(false);
    });

    it('gte: returns true when greater', () => {
      expect(compare(5, 'gte', 3)).toBe(true);
    });

    it('gte: returns true when equal', () => {
      expect(compare(5, 'gte', 5)).toBe(true);
    });

    it('gte: returns false when less', () => {
      expect(compare(5, 'gte', 7)).toBe(false);
    });

    it('lt: returns true when less', () => {
      expect(compare(3, 'lt', 5)).toBe(true);
    });

    it('lt: returns false when equal', () => {
      expect(compare(5, 'lt', 5)).toBe(false);
    });

    it('lt: returns false when greater', () => {
      expect(compare(7, 'lt', 5)).toBe(false);
    });

    it('lte: returns true when less', () => {
      expect(compare(3, 'lte', 5)).toBe(true);
    });

    it('lte: returns true when equal', () => {
      expect(compare(5, 'lte', 5)).toBe(true);
    });

    it('lte: returns false when greater', () => {
      expect(compare(7, 'lte', 5)).toBe(false);
    });

    it('handles decimal numbers', () => {
      expect(compare(0.9, 'gte', 0.8)).toBe(true);
      expect(compare(0.7, 'gte', 0.8)).toBe(false);
    });

    it('handles zero', () => {
      expect(compare(0, 'equals', 0)).toBe(true);
      expect(compare(0, 'gt', -1)).toBe(true);
      expect(compare(0, 'lt', 1)).toBe(true);
    });

    it('handles negative numbers', () => {
      expect(compare(-5, 'lt', -3)).toBe(true);
      expect(compare(-5, 'gt', -7)).toBe(true);
    });
  });

  describe('boolean comparison', () => {
    it('equals: returns true for matching booleans', () => {
      expect(compare(true, 'equals', true)).toBe(true);
      expect(compare(false, 'equals', false)).toBe(true);
    });

    it('equals: returns false for non-matching booleans', () => {
      expect(compare(true, 'equals', false)).toBe(false);
      expect(compare(false, 'equals', true)).toBe(false);
    });

    it('other operators return false for booleans', () => {
      expect(compare(true, 'gt', false)).toBe(false);
      expect(compare(true, 'gte', false)).toBe(false);
    });
  });

  describe('string comparison', () => {
    it('equals: returns true for matching strings', () => {
      expect(compare('test', 'equals', 'test')).toBe(true);
    });

    it('equals: returns false for non-matching strings', () => {
      expect(compare('test', 'equals', 'other')).toBe(false);
    });

    it('gt: lexicographic comparison', () => {
      expect(compare('b', 'gt', 'a')).toBe(true);
      expect(compare('a', 'gt', 'b')).toBe(false);
    });
  });

  describe('null/undefined handling', () => {
    it('returns false for null value', () => {
      expect(compare(null, 'equals', null)).toBe(false);
    });

    it('returns false for undefined value', () => {
      expect(compare(undefined, 'equals', undefined)).toBe(false);
    });
  });

  describe('type mismatch', () => {
    it('returns false for mixed types with non-equals operators', () => {
      expect(compare('5', 'gt', 3)).toBe(false);
      expect(compare(5, 'gt', '3')).toBe(false);
    });

    it('returns false for mixed types with equals', () => {
      expect(compare('5', 'equals', 5)).toBe(false);
    });
  });
});

describe('applyBinaryThreshold', () => {
  const makeThreshold = (
    field: string,
    operator: ThresholdConfig['operator'],
    value: unknown
  ): ThresholdConfig => ({ field, operator, value });

  it('returns PASS when threshold is met', () => {
    const threshold = makeThreshold('count', 'gt', 0);
    expect(applyBinaryThreshold({ count: 5 }, threshold)).toBe('PASS');
  });

  it('returns FAIL when threshold is not met', () => {
    const threshold = makeThreshold('count', 'gt', 10);
    expect(applyBinaryThreshold({ count: 5 }, threshold)).toBe('NOT_MET');
  });

  it('handles nested fields', () => {
    const threshold = makeThreshold('files.matched.length', 'gt', 0);
    const observed = { files: { matched: ['README.md'] } };
    expect(applyBinaryThreshold(observed, threshold)).toBe('PASS');
  });

  it('handles empty arrays', () => {
    const threshold = makeThreshold('files.length', 'gt', 0);
    expect(applyBinaryThreshold({ files: [] }, threshold)).toBe('NOT_MET');
  });

  it('handles boolean threshold', () => {
    const threshold = makeThreshold('enabled', 'equals', true);
    expect(applyBinaryThreshold({ enabled: true }, threshold)).toBe('PASS');
    expect(applyBinaryThreshold({ enabled: false }, threshold)).toBe('NOT_MET');
  });

  it('real-world: file existence check', () => {
    // Check: returns { exists: true, matchedFiles: ['README.md'] }
    // Threshold: matchedFiles.length > 0
    const threshold = makeThreshold('matchedFiles.length', 'gt', 0);
    
    const withFile = { exists: true, matchedFiles: ['README.md'] };
    expect(applyBinaryThreshold(withFile, threshold)).toBe('PASS');
    
    const withoutFile = { exists: false, matchedFiles: [] };
    expect(applyBinaryThreshold(withoutFile, threshold)).toBe('NOT_MET');
  });

  it('real-world: clean rate threshold (CI stability)', () => {
    // Check: returns { cleanRate: 0.95, cleanMerges: 19, totalMerges: 20 }
    // Threshold: cleanRate >= 0.9
    const threshold = makeThreshold('cleanRate', 'gte', 0.9);
    
    const good = { cleanRate: 0.95, cleanMerges: 19, totalMerges: 20 };
    expect(applyBinaryThreshold(good, threshold)).toBe('PASS');
    
    const bad = { cleanRate: 0.45, cleanMerges: 9, totalMerges: 20 };
    expect(applyBinaryThreshold(bad, threshold)).toBe('NOT_MET');
  });
});

describe('applyTieredThreshold', () => {
  const thresholds: LadderThresholds = {
    gold: 5,
    silver: 10,
    bronze: 20,
  };

  it('returns GOLD for value <= gold threshold', () => {
    expect(applyTieredThreshold(5, thresholds)).toBe('GOLD');
    expect(applyTieredThreshold(3, thresholds)).toBe('GOLD');
    expect(applyTieredThreshold(0, thresholds)).toBe('GOLD');
  });

  it('returns SILVER for value > gold but <= silver', () => {
    expect(applyTieredThreshold(6, thresholds)).toBe('SILVER');
    expect(applyTieredThreshold(10, thresholds)).toBe('SILVER');
  });

  it('returns BRONZE for value > silver but <= bronze', () => {
    expect(applyTieredThreshold(11, thresholds)).toBe('BRONZE');
    expect(applyTieredThreshold(20, thresholds)).toBe('BRONZE');
  });

  it('returns FAIL for value > bronze', () => {
    expect(applyTieredThreshold(21, thresholds)).toBe('NOT_MET');
    expect(applyTieredThreshold(100, thresholds)).toBe('NOT_MET');
  });

  it('handles boundary values exactly', () => {
    expect(applyTieredThreshold(5, thresholds)).toBe('GOLD'); // exactly gold
    expect(applyTieredThreshold(10, thresholds)).toBe('SILVER'); // exactly silver
    expect(applyTieredThreshold(20, thresholds)).toBe('BRONZE'); // exactly bronze
  });

  it('handles decimal thresholds', () => {
    const decimalThresholds: LadderThresholds = {
      gold: 0.1,
      silver: 0.5,
      bronze: 1.0,
    };
    expect(applyTieredThreshold(0.05, decimalThresholds)).toBe('GOLD');
    expect(applyTieredThreshold(0.3, decimalThresholds)).toBe('SILVER');
    expect(applyTieredThreshold(0.7, decimalThresholds)).toBe('BRONZE');
    expect(applyTieredThreshold(1.5, decimalThresholds)).toBe('NOT_MET');
  });
});

describe('extractNumericValue', () => {
  it('extracts value from default field', () => {
    expect(extractNumericValue({ value: 42 })).toBe(42);
  });

  it('extracts value from custom field', () => {
    expect(extractNumericValue({ score: 85 }, 'score')).toBe(85);
  });

  it('extracts from nested field', () => {
    expect(extractNumericValue({ metrics: { p90: 120 } }, 'metrics.p90')).toBe(120);
  });

  it('returns undefined for missing field', () => {
    expect(extractNumericValue({ other: 1 })).toBeUndefined();
  });

  it('returns undefined for non-numeric value', () => {
    expect(extractNumericValue({ value: 'not a number' })).toBeUndefined();
  });

  it('returns undefined for NaN', () => {
    expect(extractNumericValue({ value: NaN })).toBeUndefined();
  });

  it('returns undefined for null', () => {
    expect(extractNumericValue({ value: null })).toBeUndefined();
  });

  it('handles zero correctly', () => {
    expect(extractNumericValue({ value: 0 })).toBe(0);
  });

  it('handles negative numbers', () => {
    expect(extractNumericValue({ value: -5 })).toBe(-5);
  });

  it('handles decimals', () => {
    expect(extractNumericValue({ value: 3.14 })).toBe(3.14);
  });
});

describe('applyLadderThresholds', () => {
  const thresholds: LadderThresholds = {
    gold: 5,
    silver: 10,
    bronze: 20,
  };

  it('applies thresholds to observedValue.value', () => {
    expect(applyLadderThresholds({ value: 3 }, thresholds)).toBe('GOLD');
    expect(applyLadderThresholds({ value: 7 }, thresholds)).toBe('SILVER');
    expect(applyLadderThresholds({ value: 15 }, thresholds)).toBe('BRONZE');
    expect(applyLadderThresholds({ value: 25 }, thresholds)).toBe('NOT_MET');
  });

  it('applies thresholds with custom field', () => {
    expect(applyLadderThresholds({ crashes: 2 }, thresholds, 'crashes')).toBe('GOLD');
  });

  it('returns NOT_EVALUATED when value is missing', () => {
    expect(applyLadderThresholds({}, thresholds)).toBe('NOT_EVALUATED');
  });

  it('returns NOT_EVALUATED when value is non-numeric', () => {
    expect(applyLadderThresholds({ value: 'bad' }, thresholds)).toBe('NOT_EVALUATED');
  });

  it('real-world: deployment speed check (P90 in minutes)', () => {
    const speedThresholds: LadderThresholds = {
      gold: 8,    // <= 8 minutes
      silver: 15, // <= 15 minutes
      bronze: 30, // <= 30 minutes
    };

    const fast = { value: 6.5, p90DurationSeconds: 390 };
    expect(applyLadderThresholds(fast, speedThresholds)).toBe('GOLD');

    const medium = { value: 12, p90DurationSeconds: 720 };
    expect(applyLadderThresholds(medium, speedThresholds)).toBe('SILVER');

    const slow = { value: 45, p90DurationSeconds: 2700 };
    expect(applyLadderThresholds(slow, speedThresholds)).toBe('NOT_MET');
  });

  it('real-world: runtime stability check (crash count)', () => {
    const stabilityThresholds: LadderThresholds = {
      gold: 0,   // 0 crashes
      silver: 2, // <= 2 crashes
      bronze: 5, // <= 5 crashes
    };

    const perfect = { value: 0, crashCount: 0 };
    expect(applyLadderThresholds(perfect, stabilityThresholds)).toBe('GOLD');

    const minor = { value: 1, crashCount: 1 };
    expect(applyLadderThresholds(minor, stabilityThresholds)).toBe('SILVER');

    const concerning = { value: 8, crashCount: 8 };
    expect(applyLadderThresholds(concerning, stabilityThresholds)).toBe('NOT_MET');
  });
});
