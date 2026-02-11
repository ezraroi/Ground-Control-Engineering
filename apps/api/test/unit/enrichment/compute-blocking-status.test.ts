// apps/api/test/unit/enrichment/compute-blocking-status.test.ts
// Unit tests for the computeBlockingStatus function

import { describe, it, expect } from 'vitest';
import { computeBlockingStatus } from '../../../src/enrichment/enricher.js';
import type { MeasurementResult } from '../../../src/domain/interfaces/check.js';

describe('computeBlockingStatus', () => {
  /**
   * Helper to create a minimal measurement result
   * Note: MeasurementResult has no status - only observedValue, displayValue, and optional error
   */
  function createMeasurement(overrides?: Partial<MeasurementResult>): MeasurementResult {
    return {
      observedValue: null,
      displayValue: 'Test',
      ...overrides,
    };
  }

  describe('EVALUABLE status', () => {
    it('should return EVALUABLE when no error (successful measurement)', () => {
      const measurement = createMeasurement({ observedValue: { success: true } });
      expect(computeBlockingStatus(measurement)).toBe('EVALUABLE');
    });

    it('should return EVALUABLE when observedValue has data', () => {
      const measurement = createMeasurement({
        observedValue: { value: 42, details: 'test' },
        displayValue: '42',
      });
      expect(computeBlockingStatus(measurement)).toBe('EVALUABLE');
    });
  });

  describe('BLOCKED status', () => {
    it('should return BLOCKED for COLLECTOR_FAILED errorKind', () => {
      const measurement = createMeasurement({
        error: {
          kind: 'COLLECTOR_FAILED',
          message: 'Datadog API timeout',
          missingContextKey: 'datadog',
        },
      });
      expect(computeBlockingStatus(measurement)).toBe('BLOCKED');
    });

    it('should return BLOCKED for unknown errorKind (safe default)', () => {
      const measurement = createMeasurement({
        error: {
          kind: 'UNKNOWN' as any, // Unknown error type
          message: 'Something went wrong',
        },
      });
      expect(computeBlockingStatus(measurement)).toBe('BLOCKED');
    });
  });

  describe('NEUTRAL status', () => {
    it('should return NEUTRAL for NOT_APPLICABLE errorKind', () => {
      const measurement = createMeasurement({
        error: {
          kind: 'NOT_APPLICABLE',
          message: 'Service has no Kubernetes manifests',
          missingContextKey: 'gitops',
        },
      });
      expect(computeBlockingStatus(measurement)).toBe('NEUTRAL');
    });
  });

  describe('edge cases', () => {
    it('should handle measurement with null observedValue', () => {
      const measurement = createMeasurement({
        observedValue: null,
        displayValue: 'N/A',
      });
      expect(computeBlockingStatus(measurement)).toBe('EVALUABLE');
    });

    it('should handle measurement with empty object observedValue', () => {
      const measurement = createMeasurement({
        observedValue: {},
        displayValue: 'Empty',
      });
      expect(computeBlockingStatus(measurement)).toBe('EVALUABLE');
    });
  });
});
