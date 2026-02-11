// apps/api/test/unit/safety-net/runtime-stability.test.ts
// Unit tests for RuntimeStabilityCheck - value output (LADDER badge)

import { describe, it, expect } from 'vitest';
import { RuntimeStabilityCheck } from '../../../src/engine/checks/safety-net/runtime-stability.js';
import type { EvaluationContext } from '../../../src/domain/interfaces/context.js';
import type { ServiceIdentity } from '../../../src/domain/entities/service.js';
import type { DatadogData } from '../../../src/engine/collectors/datadog/types.js';
import type { RuntimeStabilityParams } from '../../../src/engine/checks/safety-net/types.js';

// ============================================================
// Test Helpers
// ============================================================

function createTestService(): ServiceIdentity {
  return {
    id: 'test-service',
    displayName: 'test-service',
    teamId: 'team-1',
    cluster: 'prod-cluster',
  };
}

function createMockContext(
  datadogData: DatadogData | null,
  errorKind?: 'COLLECTOR_FAILED' | 'NOT_APPLICABLE'
): EvaluationContext {
  const errors: Record<string, { kind: 'COLLECTOR_FAILED' | 'NOT_APPLICABLE'; message: string }> = {};
  
  if (!datadogData && errorKind) {
    errors['datadog'] = {
      kind: errorKind,
      message: errorKind === 'NOT_APPLICABLE' 
        ? 'Datadog not configured' 
        : 'Datadog API error',
    };
  }

  return {
    service: createTestService(),
    timestamp: new Date(),
    get: <T>(key: string): T | undefined => {
      if (key === 'datadog') return datadogData as T;
      return undefined;
    },
    has: (key: string) => key === 'datadog' && datadogData !== null,
    _errors: errors,
  };
}

function createDatadogData(overrides: Partial<DatadogData> = {}): DatadogData {
  return {
    windowStart: '2024-01-15T00:00:00Z',
    windowEnd: '2024-01-16T00:00:00Z',
    windowHours: 24,
    restarts: {
      total: 0,
      podsAffected: 0,
      maxPerPod: 0,
      perPodBreakdown: [],
    },
    oomKills: {
      total: 0,
      podsAffected: 0,
    },
    crashLoops: {
      total: 0,
      podsAffected: 0,
    },
    fleet: {
      desiredReplicas: 10,
      namespace: 'default',
      cluster: 'prod-cluster',
      workloadName: 'test-service',
    },
    collectedAt: '2024-01-16T00:00:00Z',
    ...overrides,
  };
}

function createDefaultParams(): RuntimeStabilityParams {
  return {
    windowHours: 24,
    containerFilter: 'main',
  };
}

// ============================================================
// Value Output Tests (Design: "Checks expose facts, evaluators apply meaning")
// ============================================================

describe('RuntimeStabilityCheck value output', () => {
  const params = createDefaultParams();

  describe('value = totalCrashes', () => {
    it('outputs value = 0 when no crashes occurred', () => {
      const data = createDatadogData();
      const ctx = createMockContext(data);

      const result = RuntimeStabilityCheck.run(ctx, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { value: number; totalCrashes: number };
      expect(observed.value).toBe(0);
      expect(observed.totalCrashes).toBe(0);
    });

    it('outputs value = totalCrashes (sum of all crash types)', () => {
      const data = createDatadogData({
        restarts: { total: 5, podsAffected: 2, maxPerPod: 3, perPodBreakdown: [] },
        oomKills: { total: 2, podsAffected: 2 },
        crashLoops: { total: 1, podsAffected: 1 },
      });
      const ctx = createMockContext(data);

      const result = RuntimeStabilityCheck.run(ctx, params);
      const observed = result.observedValue as { value: number; totalCrashes: number };

      expect(observed.value).toBe(8); // 5 + 2 + 1
      expect(observed.totalCrashes).toBe(8);
    });

    it('does NOT include tier in observedValue (tier is computed by LadderEvaluator)', () => {
      const data = createDatadogData({
        restarts: { total: 1, podsAffected: 1, maxPerPod: 1, perPodBreakdown: [] },
      });
      const ctx = createMockContext(data);

      const result = RuntimeStabilityCheck.run(ctx, params);
      const observed = result.observedValue as { value: number };

      // The design: checks output value (facts), not tier (meaning)
      expect(observed).toHaveProperty('value');
      expect(observed).not.toHaveProperty('tier');
    });
  });

  describe('status is always PASS for successful evaluation', () => {
    it('returns PASS status when data is available (informational)', () => {
      const data = createDatadogData({
        restarts: { total: 10, podsAffected: 5, maxPerPod: 2, perPodBreakdown: [] },
      });
      const ctx = createMockContext(data);

      const result = RuntimeStabilityCheck.run(ctx, params);

      // No error means successful measurement - tier is determined by LadderEvaluator
      expect(result.error).toBeUndefined();
    });
  });
});

// ============================================================
// Composite Crash Calculation Tests
// ============================================================

describe('RuntimeStabilityCheck composite crash calculation', () => {
  const params = createDefaultParams();

  it('sums restarts, OOM kills, and crash loops for total', () => {
    const data = createDatadogData({
      restarts: { total: 5, podsAffected: 2, maxPerPod: 3, perPodBreakdown: [] },
      oomKills: { total: 2, podsAffected: 2 },
      crashLoops: { total: 1, podsAffected: 1 },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;

    expect(observed.totalCrashes).toBe(8); // 5 + 2 + 1
    expect(observed.breakdown).toEqual({
      restarts: 5,
      oomKills: 2,
      crashLoops: 1,
    });
  });

  it('uses max of individual maxPerPod values', () => {
    const data = createDatadogData({
      restarts: { total: 10, podsAffected: 5, maxPerPod: 3, perPodBreakdown: [] },
      oomKills: { total: 1, podsAffected: 1 },
      crashLoops: { total: 1, podsAffected: 1 },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;

    // max(3, 1, 1) = 3
    expect(observed.maxCrashesPerPod).toBe(3);
  });

  it('treats OOM kill as at least 1 crash per pod', () => {
    const data = createDatadogData({
      restarts: { total: 0, podsAffected: 0, maxPerPod: 0, perPodBreakdown: [] },
      oomKills: { total: 1, podsAffected: 1 },
      crashLoops: { total: 0, podsAffected: 0 },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as { maxCrashesPerPod: number; value: number };

    // OOM implies at least 1 crash
    expect(observed.maxCrashesPerPod).toBe(1);
    expect(observed.value).toBe(1); // 1 OOM kill
  });

  it('treats CrashLoopBackOff as at least 1 crash per pod', () => {
    const data = createDatadogData({
      restarts: { total: 0, podsAffected: 0, maxPerPod: 0, perPodBreakdown: [] },
      oomKills: { total: 0, podsAffected: 0 },
      crashLoops: { total: 1, podsAffected: 1 },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as { maxCrashesPerPod: number; value: number };

    expect(observed.maxCrashesPerPod).toBe(1);
    expect(observed.value).toBe(1); // 1 crash loop
  });
});

// ============================================================
// Scale-Aware Normalization Tests
// ============================================================

describe('RuntimeStabilityCheck scale-aware normalization', () => {
  const params = createDefaultParams();

  it('calculates podsAffectedPct correctly', () => {
    const data = createDatadogData({
      restarts: { total: 5, podsAffected: 5, maxPerPod: 1, perPodBreakdown: [] },
      fleet: { desiredReplicas: 100, namespace: 'default', cluster: 'prod', workloadName: 'svc' },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;

    expect(observed.podsAffectedPct).toBe(5); // 5/100 * 100 = 5%
    expect(observed.desiredReplicas).toBe(100);
  });

  it('handles small fleet sizes correctly', () => {
    const data = createDatadogData({
      restarts: { total: 1, podsAffected: 1, maxPerPod: 1, perPodBreakdown: [] },
      fleet: { desiredReplicas: 2, namespace: 'default', cluster: 'prod', workloadName: 'svc' },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;

    expect(observed.podsAffectedPct).toBe(50); // 1/2 * 100 = 50%
  });

  it('defaults to 1 replica minimum to avoid division by zero', () => {
    const data = createDatadogData({
      restarts: { total: 1, podsAffected: 1, maxPerPod: 1, perPodBreakdown: [] },
      fleet: { desiredReplicas: 0, namespace: 'default', cluster: 'prod', workloadName: 'svc' },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;

    // Should treat as 1 replica, so 100% affected
    expect(observed.podsAffectedPct).toBe(100);
  });
});

// ============================================================
// Error Handling Tests
// ============================================================

describe('RuntimeStabilityCheck error handling', () => {
  const params = createDefaultParams();

  it('returns ERROR when Datadog context is missing (COLLECTOR_FAILED)', () => {
    const ctx = createMockContext(null, 'COLLECTOR_FAILED');

    const result = RuntimeStabilityCheck.run(ctx, params);

    expect(result.error).toBeDefined();
    expect(result.error?.kind).toBe('COLLECTOR_FAILED');
    expect(result.error?.missingContextKey).toBe('datadog');
  });

  it('returns ERROR when Datadog is NOT_APPLICABLE', () => {
    const ctx = createMockContext(null, 'NOT_APPLICABLE');

    const result = RuntimeStabilityCheck.run(ctx, params);

    expect(result.error).toBeDefined();
    expect(result.error?.kind).toBe('NOT_APPLICABLE');
  });

  it('includes error message from context', () => {
    const ctx = createMockContext(null, 'COLLECTOR_FAILED');

    const result = RuntimeStabilityCheck.run(ctx, params);

    expect(result.error?.message).toContain('Datadog');
  });
});

// ============================================================
// Observed Value Structure Tests
// ============================================================

describe('RuntimeStabilityCheck observed value', () => {
  const params = createDefaultParams();

  it('includes all required fields for explainability', () => {
    const data = createDatadogData({
      restarts: { total: 5, podsAffected: 2, maxPerPod: 3, perPodBreakdown: [] },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;

    expect(observed).toHaveProperty('value');
    expect(observed).toHaveProperty('totalCrashes');
    expect(observed).toHaveProperty('maxCrashesPerPod');
    expect(observed).toHaveProperty('podsAffected');
    expect(observed).toHaveProperty('podsAffectedPct');
    expect(observed).toHaveProperty('desiredReplicas');
    expect(observed).toHaveProperty('window');
    expect(observed).toHaveProperty('breakdown');
  });

  it('includes window timestamps', () => {
    const data = createDatadogData();
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;

    expect(observed.window).toContain('2024-01-15');
    expect(observed.window).toContain('2024-01-16');
  });

  it('includes breakdown by crash type', () => {
    const data = createDatadogData({
      restarts: { total: 3, podsAffected: 1, maxPerPod: 3, perPodBreakdown: [] },
      oomKills: { total: 2, podsAffected: 1 },
      crashLoops: { total: 1, podsAffected: 1 },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;
    const breakdown = (observed.breakdown as { restarts: number; oomKills: number; crashLoops: number });

    expect(breakdown.restarts).toBe(3);
    expect(breakdown.oomKills).toBe(2);
    expect(breakdown.crashLoops).toBe(1);
  });
});

// ============================================================
// Edge Cases
// ============================================================

describe('RuntimeStabilityCheck edge cases', () => {
  const params = createDefaultParams();

  it('rounds podsAffectedPct to 2 decimal places', () => {
    const data = createDatadogData({
      restarts: { total: 3, podsAffected: 3, maxPerPod: 1, perPodBreakdown: [] },
      fleet: { desiredReplicas: 999, namespace: 'default', cluster: 'prod', workloadName: 'svc' },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as Record<string, unknown>;

    // 3/999 = 0.3003003... should round to 0.3
    expect(observed.podsAffectedPct).toBe(0.3);
  });

  it('handles all zero crashes correctly', () => {
    const data = createDatadogData({
      restarts: { total: 0, podsAffected: 0, maxPerPod: 0, perPodBreakdown: [] },
      oomKills: { total: 0, podsAffected: 0 },
      crashLoops: { total: 0, podsAffected: 0 },
      fleet: { desiredReplicas: 100, namespace: 'default', cluster: 'prod', workloadName: 'svc' },
    });
    const ctx = createMockContext(data);

    const result = RuntimeStabilityCheck.run(ctx, params);
    const observed = result.observedValue as {
      value: number;
      totalCrashes: number;
      maxCrashesPerPod: number;
      podsAffected: number;
      podsAffectedPct: number;
    };

    expect(observed.value).toBe(0);
    expect(observed.totalCrashes).toBe(0);
    expect(observed.maxCrashesPerPod).toBe(0);
    expect(observed.podsAffected).toBe(0);
    expect(observed.podsAffectedPct).toBe(0);
  });
});
