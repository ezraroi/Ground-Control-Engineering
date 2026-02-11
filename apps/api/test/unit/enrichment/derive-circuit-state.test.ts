// apps/api/test/unit/enrichment/derive-circuit-state.test.ts
// Unit tests for V3 deriveCircuitState() - time-based CircuitState derivation
//
// SCAN-CADENCE INDEPENDENCE:
// These tests verify that CircuitState is derived from elapsed time (hours),
// not scan count. The same real-world situation produces the same state
// regardless of how often we scan.

import { describe, it, expect } from 'vitest';
import {
  deriveCircuitState,
  calculateHoursSinceLastPass,
  calculateDegradingProgress,
  type CircuitState,
} from '../../../src/enrichment/vitality-evaluator.js';
import type { VitalityThresholds } from '../../../src/domain/interfaces/rulepack.js';
import { DEFAULT_VITALITY_THRESHOLDS } from '../../../src/config/loader.js';

describe('deriveCircuitState (V3 - Time-Based)', () => {
  describe('with default thresholds (degradingAfterHours=24, downAfterHours=72)', () => {
    const thresholds = DEFAULT_VITALITY_THRESHOLDS;
    const now = new Date('2024-01-15T12:00:00Z');

    it('returns NOMINAL when lastPassedAt is undefined and baselineMet defaults to true', () => {
      // When baselineMet is not provided, defaults to true (currently passing)
      expect(deriveCircuitState(undefined, thresholds, now)).toBe('NOMINAL');
    });

    it('returns NOMINAL when currently failing but passed recently (< 24 hours ago)', () => {
      // 12 hours ago - within grace period, still NOMINAL even though failing
      const lastPassedAt = new Date('2024-01-15T00:00:00Z').toISOString();
      expect(deriveCircuitState(lastPassedAt, thresholds, now, false)).toBe('NOMINAL');
    });

    it('returns DEGRADING when currently failing and passed 24 hours ago (at degradingAfterHours)', () => {
      // Exactly 24 hours ago - entered degrading window
      const lastPassedAt = new Date('2024-01-14T12:00:00Z').toISOString();
      expect(deriveCircuitState(lastPassedAt, thresholds, now, false)).toBe('DEGRADING');
    });

    it('returns DEGRADING when currently failing and passed 48 hours ago (between degrading and down)', () => {
      // 48 hours ago - deep in degrading window
      const lastPassedAt = new Date('2024-01-13T12:00:00Z').toISOString();
      expect(deriveCircuitState(lastPassedAt, thresholds, now, false)).toBe('DEGRADING');
    });

    it('returns DOWN when currently failing and passed 72 hours ago (at downAfterHours)', () => {
      // Exactly 72 hours ago - entered down state
      const lastPassedAt = new Date('2024-01-12T12:00:00Z').toISOString();
      expect(deriveCircuitState(lastPassedAt, thresholds, now, false)).toBe('DOWN');
    });

    it('returns DOWN when currently failing and passed more than 72 hours ago', () => {
      // 96 hours ago - deep in down state
      const lastPassedAt = new Date('2024-01-11T12:00:00Z').toISOString();
      expect(deriveCircuitState(lastPassedAt, thresholds, now, false)).toBe('DOWN');
    });
  });

  describe('with custom thresholds (urgency profiles)', () => {
    it('uses shorter thresholds for high-urgency Circuits (crashes)', () => {
      const urgentThresholds: VitalityThresholds = {
        degradingAfterHours: 6,
        downAfterHours: 24,
      };
      const now = new Date('2024-01-15T12:00:00Z');

      // All tests assume baselineMet=false (currently failing)
      // 4 hours ago - still NOMINAL (within grace period)
      const recentPass = new Date('2024-01-15T08:00:00Z').toISOString();
      expect(deriveCircuitState(recentPass, urgentThresholds, now, false)).toBe('NOMINAL');

      // 6 hours ago - DEGRADING
      const degradingPass = new Date('2024-01-15T06:00:00Z').toISOString();
      expect(deriveCircuitState(degradingPass, urgentThresholds, now, false)).toBe('DEGRADING');

      // 24 hours ago - DOWN
      const downPass = new Date('2024-01-14T12:00:00Z').toISOString();
      expect(deriveCircuitState(downPass, urgentThresholds, now, false)).toBe('DOWN');
    });

    it('uses longer thresholds for low-urgency Circuits (CI flakiness)', () => {
      const relaxedThresholds: VitalityThresholds = {
        degradingAfterHours: 24,
        downAfterHours: 72,
      };
      const now = new Date('2024-01-15T12:00:00Z');

      // All tests assume baselineMet=false (currently failing)
      // 12 hours ago - still NOMINAL (< 24h grace period)
      const recentPass = new Date('2024-01-15T00:00:00Z').toISOString();
      expect(deriveCircuitState(recentPass, relaxedThresholds, now, false)).toBe('NOMINAL');

      // 48 hours ago - DEGRADING (24-72h)
      const degradingPass = new Date('2024-01-13T12:00:00Z').toISOString();
      expect(deriveCircuitState(degradingPass, relaxedThresholds, now, false)).toBe('DEGRADING');

      // 72 hours ago - DOWN
      const downPass = new Date('2024-01-12T12:00:00Z').toISOString();
      expect(deriveCircuitState(downPass, relaxedThresholds, now, false)).toBe('DOWN');
    });

    it('handles edge case where degradingAfterHours equals downAfterHours', () => {
      const thresholds: VitalityThresholds = {
        degradingAfterHours: 24,
        downAfterHours: 24,
      };
      const now = new Date('2024-01-15T12:00:00Z');

      // baselineMet=false (currently failing)
      // 12 hours ago - NOMINAL (within grace period)
      const recentPass = new Date('2024-01-15T00:00:00Z').toISOString();
      expect(deriveCircuitState(recentPass, thresholds, now, false)).toBe('NOMINAL');

      // Exactly 24 hours ago - DOWN (downAfterHours takes precedence)
      const boundaryPass = new Date('2024-01-14T12:00:00Z').toISOString();
      expect(deriveCircuitState(boundaryPass, thresholds, now, false)).toBe('DOWN');
    });
  });

  describe('truth vs meaning separation (scan-cadence independence)', () => {
    it('same lastPassedAt produces different CircuitState with different thresholds', () => {
      const now = new Date('2024-01-15T12:00:00Z');
      const lastPassedAt = new Date('2024-01-14T12:00:00Z').toISOString(); // 24 hours ago

      // All tests assume baselineMet=false (currently failing)
      // With medium thresholds (degrading=12, down=36): DEGRADING (24h > 12h)
      const mediumThresholds: VitalityThresholds = { degradingAfterHours: 12, downAfterHours: 36 };
      expect(deriveCircuitState(lastPassedAt, mediumThresholds, now, false)).toBe('DEGRADING');

      // With strict thresholds (degrading=6, down=24): DOWN (24h >= 24h)
      const strictThresholds: VitalityThresholds = { degradingAfterHours: 6, downAfterHours: 24 };
      expect(deriveCircuitState(lastPassedAt, strictThresholds, now, false)).toBe('DOWN');

      // With lenient thresholds (degrading=48, down=96): NOMINAL (24h < 48h)
      const lenientThresholds: VitalityThresholds = { degradingAfterHours: 48, downAfterHours: 96 };
      expect(deriveCircuitState(lastPassedAt, lenientThresholds, now, false)).toBe('NOMINAL');
    });

    it('demonstrates scan-cadence independence - same reality, same state', () => {
      // A problem that started 48 hours ago should be in the same state
      // regardless of whether we scanned 1 time, 5 times, or 100 times
      const problemStartedAt = new Date('2024-01-13T12:00:00Z').toISOString(); // 48 hours ago
      const now = new Date('2024-01-15T12:00:00Z');
      const thresholds: VitalityThresholds = { degradingAfterHours: 24, downAfterHours: 72 };

      // All produce DEGRADING because the problem has existed for 48 hours (between 24 and 72)
      // baselineMet=false indicates the circuit is currently failing
      expect(deriveCircuitState(problemStartedAt, thresholds, now, false)).toBe('DEGRADING');
    });
  });

  describe('edge case: never-passed circuits (baselineMet parameter)', () => {
    // This test suite covers the critical edge case where:
    // - lastPassedAt is undefined (no history of passing)
    // - baselineMet is false (currently failing)
    // This represents a circuit that has NEVER passed - should be DOWN, not NOMINAL
    const thresholds = DEFAULT_VITALITY_THRESHOLDS;
    const now = new Date('2024-01-15T12:00:00Z');

    it('returns DOWN when circuit has never passed (baselineMet=false, lastPassedAt=undefined)', () => {
      // BUG SCENARIO: Circuit is currently failing AND has never passed in history
      // This should be DOWN because the problem has persisted beyond our lookback window
      expect(deriveCircuitState(undefined, thresholds, now, false)).toBe('DOWN');
    });

    it('returns NOMINAL when currently passing (baselineMet=true, lastPassedAt=undefined)', () => {
      // Currently passing - lastPassedAt undefined means "currently at baseline"
      expect(deriveCircuitState(undefined, thresholds, now, true)).toBe('NOMINAL');
    });

    it('returns NOMINAL when baselineMet=true even with old lastPassedAt', () => {
      // Recovery scenario: was failing for a long time, now passing again
      // baselineMet=true takes precedence - circuit is healthy NOW
      const oldPass = new Date('2024-01-13T12:00:00Z').toISOString(); // 48 hours ago
      expect(deriveCircuitState(oldPass, thresholds, now, true)).toBe('NOMINAL');
    });

    it('returns DEGRADING when baselineMet=false with recent lastPassedAt in degrading window', () => {
      // Currently failing but passed 30 hours ago (within degrading window: 24 < 30 < 72)
      const lastPassedAt = new Date('2024-01-14T06:00:00Z').toISOString(); // 30 hours ago
      expect(deriveCircuitState(lastPassedAt, thresholds, now, false)).toBe('DEGRADING');
    });

    it('returns DOWN when baselineMet=false with old lastPassedAt beyond down threshold', () => {
      // Currently failing and last passed 80 hours ago (beyond down threshold: 80 >= 72)
      const oldPass = new Date('2024-01-12T04:00:00Z').toISOString(); // 80 hours ago
      expect(deriveCircuitState(oldPass, thresholds, now, false)).toBe('DOWN');
    });

    it('defaults baselineMet to true for backward compatibility', () => {
      // When baselineMet is not provided, should behave as before (assume passing)
      // This test verifies backward compatibility with existing callers
      expect(deriveCircuitState(undefined, thresholds, now)).toBe('NOMINAL');
    });
  });
});

describe('calculateHoursSinceLastPass', () => {
  it('returns undefined when lastPassedAt is undefined', () => {
    expect(calculateHoursSinceLastPass(undefined)).toBeUndefined();
  });

  it('calculates hours correctly', () => {
    const now = new Date('2024-01-15T12:00:00Z');
    
    // 6 hours ago
    const sixHoursAgo = new Date('2024-01-15T06:00:00Z').toISOString();
    expect(calculateHoursSinceLastPass(sixHoursAgo, now)).toBeCloseTo(6);

    // 24 hours ago
    const dayAgo = new Date('2024-01-14T12:00:00Z').toISOString();
    expect(calculateHoursSinceLastPass(dayAgo, now)).toBeCloseTo(24);

    // 36.5 hours ago
    const thirtySixHoursAgo = new Date('2024-01-13T23:30:00Z').toISOString();
    expect(calculateHoursSinceLastPass(thirtySixHoursAgo, now)).toBeCloseTo(36.5);
  });
});

describe('calculateDegradingProgress', () => {
  const thresholds: VitalityThresholds = { degradingAfterHours: 12, downAfterHours: 36 };
  const now = new Date('2024-01-15T12:00:00Z');

  it('returns undefined when lastPassedAt is undefined', () => {
    expect(calculateDegradingProgress(undefined, thresholds, now)).toBeUndefined();
  });

  it('returns undefined when in NOMINAL state (< degradingAfterHours)', () => {
    const recentPass = new Date('2024-01-15T06:00:00Z').toISOString(); // 6 hours ago
    expect(calculateDegradingProgress(recentPass, thresholds, now)).toBeUndefined();
  });

  it('returns undefined when in DOWN state (>= downAfterHours)', () => {
    const oldPass = new Date('2024-01-14T00:00:00Z').toISOString(); // 36 hours ago
    expect(calculateDegradingProgress(oldPass, thresholds, now)).toBeUndefined();
  });

  it('returns 0 at the start of DEGRADING (exactly at degradingAfterHours)', () => {
    const degradingStart = new Date('2024-01-15T00:00:00Z').toISOString(); // 12 hours ago
    expect(calculateDegradingProgress(degradingStart, thresholds, now)).toBeCloseTo(0);
  });

  it('returns 0.5 at midpoint of DEGRADING', () => {
    // Midpoint of degrading: 12h + (36h - 12h) / 2 = 12h + 12h = 24h ago
    const degradingMid = new Date('2024-01-14T12:00:00Z').toISOString();
    expect(calculateDegradingProgress(degradingMid, thresholds, now)).toBeCloseTo(0.5);
  });

  it('approaches 1 near the end of DEGRADING', () => {
    // Just before down: 35 hours ago (1 hour before downAfterHours)
    const nearDown = new Date('2024-01-14T01:00:00Z').toISOString();
    const progress = calculateDegradingProgress(nearDown, thresholds, now);
    expect(progress).toBeGreaterThan(0.9);
    expect(progress).toBeLessThan(1);
  });
});

describe('DEFAULT_VITALITY_THRESHOLDS', () => {
  it('has expected default values (time-based)', () => {
    expect(DEFAULT_VITALITY_THRESHOLDS.degradingAfterHours).toBe(24);
    expect(DEFAULT_VITALITY_THRESHOLDS.downAfterHours).toBe(72);
  });
});
