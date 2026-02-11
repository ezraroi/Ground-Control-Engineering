// apps/api/test/unit/readiness.test.ts
// Unit tests for readiness domain functions (pure logic)

import { describe, it, expect } from 'vitest';
import { computeFleetCoveragePct } from '../../src/domain/readiness.js';

describe('computeFleetCoveragePct', () => {
  it('returns percentage of services with telemetry', () => {
    expect(computeFleetCoveragePct(75, 100)).toBe(75);
  });

  it('returns 100 when all services have telemetry', () => {
    expect(computeFleetCoveragePct(50, 50)).toBe(100);
  });

  it('returns 0 when no services have telemetry', () => {
    expect(computeFleetCoveragePct(0, 100)).toBe(0);
  });

  it('returns 0 when totalServices is 0', () => {
    expect(computeFleetCoveragePct(0, 0)).toBe(0);
  });

  it('returns 0 when totalServices is negative', () => {
    expect(computeFleetCoveragePct(5, -1)).toBe(0);
  });

  it('rounds to nearest integer', () => {
    // 2/3 = 66.666... → rounds to 67
    expect(computeFleetCoveragePct(2, 3)).toBe(67);
    // 1/3 = 33.333... → rounds to 33
    expect(computeFleetCoveragePct(1, 3)).toBe(33);
  });

  it('handles large fleet sizes', () => {
    expect(computeFleetCoveragePct(1243, 1243)).toBe(100);
    expect(computeFleetCoveragePct(982, 1243)).toBe(79);
  });

  it('clamps to 100 when withTelemetry exceeds totalServices', () => {
    // Can happen when scans see more services than the service directory reports
    // (e.g., services recently moved between teams)
    expect(computeFleetCoveragePct(12, 10)).toBe(100);
    expect(computeFleetCoveragePct(5, 3)).toBe(100);
  });
});
