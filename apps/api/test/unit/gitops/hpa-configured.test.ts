// apps/api/test/unit/gitops/hpa-configured.test.ts
// Unit tests for HpaConfiguredCheck - autoscaler validation with WARN behavior

import { describe, it, expect } from 'vitest';
import { HpaConfiguredCheck } from '../../../src/engine/checks/gitops/hpa-configured.js';
import type { EvaluationContext, ContextError } from '../../../src/domain/interfaces/context.js';
import type { ServiceIdentity } from '../../../src/domain/entities/service.js';
import type { GitOpsData, GitOpsAnalysis } from '../../../src/engine/collectors/gitops/types.js';

// ============================================================
// Test Fixtures
// ============================================================

function createMockService(overrides: Partial<ServiceIdentity> = {}): ServiceIdentity {
  return {
    id: 'test-service',
    displayName: 'test-service',
    teamId: 'test-team',
    ...overrides,
  };
}

function createMockAnalysis(overrides: Partial<GitOpsAnalysis> = {}): GitOpsAnalysis {
  return {
    workloadType: 'Deployment',
    workloadName: 'my-deployment',
    configMapsDefined: [],
    configMapsReferenced: [],
    configMapsOrphaned: [],
    configMapsExternal: [],
    secretsDefined: [],
    secretsReferenced: [],
    hasExternalizedConfig: false,
    hasReadinessProbe: true,
    hasLivenessProbe: true,
    hasAutoscaler: false,
    autoscalerType: 'none',
    autoscalerName: null,
    hasMainContainer: true,
    mainContainerImage: null,
    containerImages: [],
    mainContainerResources: null,
    hasMainCpuRequest: false,
    hasMainMemoryRequest: false,
    ...overrides,
  };
}

function createMockGitOpsData(overrides: Partial<GitOpsData> = {}): GitOpsData {
  return {
    basePath: '.af/deployments/test-service/environments/production/euw1',
    environment: 'production',
    region: 'euw1',
    collectedAt: new Date().toISOString(),
    resources: [],
    workloads: [],
    configMaps: [],
    secrets: [],
    services: [],
    analysis: createMockAnalysis(overrides.analysis),
    manifestFiles: [],
    parseErrors: [],
    ...overrides,
  };
}

function createMockContext(
  data: GitOpsData | undefined,
  errors: Record<string, ContextError> = {}
): EvaluationContext {
  const store = new Map<string, unknown>();
  if (data) {
    store.set('gitops', data);
  }
  store.set('git', { files: [], metadata: { defaultBranch: 'master', lastCommitSha: '', lastCommitDate: '' } });

  return {
    service: createMockService(),
    timestamp: new Date(),
    _errors: errors,
    get<T>(key: string): T | undefined {
      return store.get(key) as T | undefined;
    },
    has(key: string): boolean {
      return store.has(key);
    },
  };
}

// ============================================================
// Check Properties
// ============================================================

describe('HpaConfiguredCheck', () => {
  describe('check properties', () => {
    it('has correct id', () => {
      expect(HpaConfiguredCheck.id).toBe('gitops_hpa_configured');
    });

    it('has correct name', () => {
      expect(HpaConfiguredCheck.name).toBe('Autoscaler (HPA) Check');
    });

    it('has valid schema with correct defaults', () => {
      const result = HpaConfiguredCheck.schema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('gitops');
      }
    });

    it('schema accepts custom contextKey', () => {
      const result = HpaConfiguredCheck.schema.safeParse({
        contextKey: 'custom',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('custom');
      }
    });
  });

  // ============================================================
  // Measurement Scenarios (hasAutoscaler: true)
  // Note: Checks return MeasurementResult (no status). Status is computed by Enricher.
  // ============================================================

  describe('measurement scenarios (hasAutoscaler: true)', () => {
    it('measures HPA configuration correctly', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasAutoscaler: true,
          autoscalerType: 'HorizontalPodAutoscaler',
          autoscalerName: 'my-hpa',
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      // MeasurementResult has no status - Enricher computes status from threshold
      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasAutoscaler: true });
      expect(result.displayValue).toContain('HPA');
      expect(result.displayValue).toContain('my-hpa');
    });

    it('measures KEDA ScaledObject configuration correctly', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasAutoscaler: true,
          autoscalerType: 'ScaledObject',
          autoscalerName: 'my-scaledobject',
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasAutoscaler: true, autoscalerType: 'ScaledObject' });
      expect(result.displayValue).toContain('KEDA ScaledObject');
      expect(result.displayValue).toContain('my-scaledobject');
    });

    it('includes detailed observedValue', () => {
      const data = createMockGitOpsData({
        basePath: '.af/deployments/my-service/environments/production/euw1',
        environment: 'production',
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'scaled-deployment',
          hasAutoscaler: true,
          autoscalerType: 'HorizontalPodAutoscaler',
          autoscalerName: 'production-hpa',
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.observedValue).toEqual({
        workloadType: 'Deployment',
        workloadName: 'scaled-deployment',
        hasAutoscaler: true,
        autoscalerType: 'HorizontalPodAutoscaler',
        autoscalerName: 'production-hpa',
        basePath: '.af/deployments/my-service/environments/production/euw1',
        environment: 'production',
      });
    });
  });

  // ============================================================
  // Measurement Scenarios (hasAutoscaler: false)
  // Note: Checks return MeasurementResult (no status). Status is computed by Enricher.
  // ============================================================

  describe('measurement scenarios (hasAutoscaler: false)', () => {
    it('measures missing autoscaler correctly', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasAutoscaler: false,
          autoscalerType: 'none',
          autoscalerName: null,
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      // MeasurementResult has no status - Enricher computes status from threshold
      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasAutoscaler: false });
      expect(result.displayValue).toBe('No autoscaler');
    });

    it('observedValue includes workload details', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'specific-deployment-name',
          hasAutoscaler: false,
          autoscalerType: 'none',
          autoscalerName: null,
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ workloadName: 'specific-deployment-name' });
    });

    it('includes detailed observedValue when no autoscaler', () => {
      const data = createMockGitOpsData({
        basePath: '.af/deployments/my-service/environments/production/euw1',
        environment: 'production',
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'unscaled-rollout',
          hasAutoscaler: false,
          autoscalerType: 'none',
          autoscalerName: null,
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.observedValue).toEqual({
        workloadType: 'Rollout',
        workloadName: 'unscaled-rollout',
        hasAutoscaler: false,
        autoscalerType: 'none',
        autoscalerName: null,
        basePath: '.af/deployments/my-service/environments/production/euw1',
        environment: 'production',
      });
    });
  });

  // ============================================================
  // Error Scenarios (NOT_APPLICABLE)
  // ============================================================

  describe('error scenarios (NOT_APPLICABLE)', () => {
    it('returns error with NOT_APPLICABLE when workloadType is none', () => {
      const data = createMockGitOpsData({
        basePath: '.af/deployments/test/environments/production/euw1',
        analysis: createMockAnalysis({
          workloadType: 'none',
          workloadName: null,
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.error?.message).toContain('No workload');
      expect(result.error?.missingContextKey).toBe('gitops');
    });

    it('includes basePath in observedValue for NOT_APPLICABLE', () => {
      const data = createMockGitOpsData({
        basePath: '.af/deployments/my-service/environments/production/euw1',
        analysis: createMockAnalysis({
          workloadType: 'none',
          workloadName: null,
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.observedValue).toEqual({
        workloadType: 'none',
        basePath: '.af/deployments/my-service/environments/production/euw1',
      });
    });
  });

  // ============================================================
  // Error Scenarios (COLLECTOR_FAILED)
  // ============================================================

  describe('error scenarios (COLLECTOR_FAILED)', () => {
    it('returns error with COLLECTOR_FAILED when context not available', () => {
      const context = createMockContext(undefined);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('COLLECTOR_FAILED');
      expect(result.error?.message).toContain('not available');
      expect(result.error?.missingContextKey).toBe('gitops');
      expect(result.observedValue).toBeNull();
    });

    it('uses error message from context._errors when available', () => {
      const context = createMockContext(undefined, {
        gitops: {
          kind: 'COLLECTOR_FAILED',
          message: 'GitLab API timeout',
        },
      });
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('COLLECTOR_FAILED');
      expect(result.error?.message).toBe('GitLab API timeout');
    });

    it('uses error kind from context._errors when available', () => {
      const context = createMockContext(undefined, {
        gitops: {
          kind: 'NOT_APPLICABLE',
          message: 'Service has no repository URL',
        },
      });
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.error?.message).toBe('Service has no repository URL');
    });
  });

  // ============================================================
  // Custom contextKey
  // ============================================================

  describe('custom contextKey', () => {
    it('reads from custom context key', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          hasAutoscaler: true,
          autoscalerType: 'HorizontalPodAutoscaler',
          autoscalerName: 'my-hpa',
        }),
      });

      const store = new Map<string, unknown>();
      store.set('custom-gitops', data);

      const context: EvaluationContext = {
        service: createMockService(),
        timestamp: new Date(),
        _errors: {},
        get<T>(key: string): T | undefined {
          return store.get(key) as T | undefined;
        },
        has(key: string): boolean {
          return store.has(key);
        },
      };

      const params = HpaConfiguredCheck.schema.parse({ contextKey: 'custom-gitops' });

      const result = HpaConfiguredCheck.run(context, params);

      // No error means successful measurement
      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasAutoscaler: true });
    });

    it('returns error when custom context key not found', () => {
      const context = createMockContext(undefined);
      const params = HpaConfiguredCheck.schema.parse({ contextKey: 'missing-key' });

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.message).toContain('missing-key');
      expect(result.error?.missingContextKey).toBe('missing-key');
    });
  });

  // ============================================================
  // Edge Cases
  // ============================================================

  describe('edge cases', () => {
    it('handles Rollout workload type with HPA', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'my-rollout',
          hasAutoscaler: true,
          autoscalerType: 'HorizontalPodAutoscaler',
          autoscalerName: 'rollout-hpa',
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ workloadType: 'Rollout', hasAutoscaler: true });
    });

    it('handles Rollout workload type without autoscaler', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'my-rollout',
          hasAutoscaler: false,
          autoscalerType: 'none',
          autoscalerName: null,
        }),
      });
      const context = createMockContext(data);
      const params = HpaConfiguredCheck.schema.parse({});

      const result = HpaConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ workloadType: 'Rollout', hasAutoscaler: false });
    });

    it('distinguishes HPA from ScaledObject in displayValue', () => {
      // HPA
      const hpaData = createMockGitOpsData({
        analysis: createMockAnalysis({
          hasAutoscaler: true,
          autoscalerType: 'HorizontalPodAutoscaler',
          autoscalerName: 'test-hpa',
        }),
      });
      const hpaContext = createMockContext(hpaData);
      const params = HpaConfiguredCheck.schema.parse({});

      const hpaResult = HpaConfiguredCheck.run(hpaContext, params);
      expect(hpaResult.displayValue).toContain('HPA');
      expect(hpaResult.displayValue).not.toContain('KEDA');

      // ScaledObject
      const kedaData = createMockGitOpsData({
        analysis: createMockAnalysis({
          hasAutoscaler: true,
          autoscalerType: 'ScaledObject',
          autoscalerName: 'test-scaledobject',
        }),
      });
      const kedaContext = createMockContext(kedaData);

      const kedaResult = HpaConfiguredCheck.run(kedaContext, params);
      expect(kedaResult.displayValue).toContain('KEDA ScaledObject');
    });
  });
});
