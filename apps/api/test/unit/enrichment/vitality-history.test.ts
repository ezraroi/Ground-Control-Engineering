// apps/api/test/unit/enrichment/vitality-history.test.ts
// Unit tests for VitalityHistoryService - finding lastPassedAt timestamps
//
// SCAN-CADENCE INDEPENDENCE:
// By finding a timestamp instead of counting scans, the derived SparkState
// is independent of how frequently we scan.

import { describe, it, expect } from 'vitest';
import { findLastPassedAtFromHistory } from '../../../src/enrichment/vitality-history.js';

describe('findLastPassedAtFromHistory (pure function)', () => {
  it('returns undefined for empty history', () => {
    expect(findLastPassedAtFromHistory([])).toBeUndefined();
  });

  it('returns timestamp of first pass (most recent)', () => {
    const history = [
      { timestamp: '2024-01-15T12:00:00Z', baselineMet: true },
      { timestamp: '2024-01-15T06:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T00:00:00Z', baselineMet: false },
    ];
    expect(findLastPassedAtFromHistory(history)).toBe('2024-01-15T12:00:00Z');
  });

  it('returns timestamp of first pass when failures precede it', () => {
    const history = [
      { timestamp: '2024-01-15T12:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T06:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T00:00:00Z', baselineMet: true },  // First pass found
      { timestamp: '2024-01-14T18:00:00Z', baselineMet: false },
    ];
    expect(findLastPassedAtFromHistory(history)).toBe('2024-01-15T00:00:00Z');
  });

  it('returns undefined when all results are failures', () => {
    const history = [
      { timestamp: '2024-01-15T12:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T06:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T00:00:00Z', baselineMet: false },
    ];
    expect(findLastPassedAtFromHistory(history)).toBeUndefined();
  });

  it('handles single pass', () => {
    const history = [{ timestamp: '2024-01-15T12:00:00Z', baselineMet: true }];
    expect(findLastPassedAtFromHistory(history)).toBe('2024-01-15T12:00:00Z');
  });

  it('handles single failure', () => {
    const history = [{ timestamp: '2024-01-15T12:00:00Z', baselineMet: false }];
    expect(findLastPassedAtFromHistory(history)).toBeUndefined();
  });

  it('handles alternating pass/fail - returns most recent pass', () => {
    const history = [
      { timestamp: '2024-01-15T12:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T06:00:00Z', baselineMet: true },  // Most recent pass
      { timestamp: '2024-01-15T00:00:00Z', baselineMet: false },
      { timestamp: '2024-01-14T18:00:00Z', baselineMet: true },
    ];
    expect(findLastPassedAtFromHistory(history)).toBe('2024-01-15T06:00:00Z');
  });

  it('handles long streak of failures before pass', () => {
    const history = [
      { timestamp: '2024-01-15T12:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T06:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T00:00:00Z', baselineMet: false },
      { timestamp: '2024-01-14T18:00:00Z', baselineMet: false },
      { timestamp: '2024-01-14T12:00:00Z', baselineMet: false },
      { timestamp: '2024-01-14T06:00:00Z', baselineMet: true },
    ];
    expect(findLastPassedAtFromHistory(history)).toBe('2024-01-14T06:00:00Z');
  });

  it('handles recovery (recent pass after failures in older history)', () => {
    const history = [
      { timestamp: '2024-01-15T12:00:00Z', baselineMet: true },  // Recovered!
      { timestamp: '2024-01-15T06:00:00Z', baselineMet: false },
      { timestamp: '2024-01-15T00:00:00Z', baselineMet: false },
      { timestamp: '2024-01-14T18:00:00Z', baselineMet: false },
    ];
    // Should return the recovery timestamp (most recent pass)
    expect(findLastPassedAtFromHistory(history)).toBe('2024-01-15T12:00:00Z');
  });

  describe('scan-cadence independence demonstration', () => {
    it('returns the same timestamp regardless of how many scans occurred', () => {
      // Scenario: Problem started at 2024-01-14T06:00:00Z (last pass before failures)
      
      // Frequent scanning (every 2 hours)
      const frequentHistory = [
        { timestamp: '2024-01-15T12:00:00Z', baselineMet: false },
        { timestamp: '2024-01-15T10:00:00Z', baselineMet: false },
        { timestamp: '2024-01-15T08:00:00Z', baselineMet: false },
        { timestamp: '2024-01-15T06:00:00Z', baselineMet: false },
        { timestamp: '2024-01-15T04:00:00Z', baselineMet: false },
        { timestamp: '2024-01-15T02:00:00Z', baselineMet: false },
        { timestamp: '2024-01-15T00:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T22:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T20:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T18:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T16:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T14:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T12:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T10:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T08:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T06:00:00Z', baselineMet: true },  // Last pass
      ];

      // Infrequent scanning (every 12 hours)
      const infrequentHistory = [
        { timestamp: '2024-01-15T12:00:00Z', baselineMet: false },
        { timestamp: '2024-01-15T00:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T12:00:00Z', baselineMet: false },
        { timestamp: '2024-01-14T06:00:00Z', baselineMet: true },  // Last pass (same!)
      ];

      // Both return the same lastPassedAt timestamp
      expect(findLastPassedAtFromHistory(frequentHistory)).toBe('2024-01-14T06:00:00Z');
      expect(findLastPassedAtFromHistory(infrequentHistory)).toBe('2024-01-14T06:00:00Z');

      // This is the key insight: the TRUTH (when the problem started) is the same
      // regardless of scan frequency. SparkState derived from this timestamp will
      // also be the same, ensuring scan-cadence independence.
    });
  });
});

// Note: VitalityHistoryService class tests require database mocking
// Those are covered in integration tests (apps/api/test/integration/vitality-layer.test.ts)
// Unit tests here focus on the pure findLastPassedAtFromHistory helper
