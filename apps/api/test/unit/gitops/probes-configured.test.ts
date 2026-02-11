// apps/api/test/unit/gitops/probes-configured.test.ts
// Unit tests for ProbesConfiguredCheck - health probe validation
// Note: Checks return MeasurementResult (no status). Status is computed by Enricher.

import { describe, it, expect } from 'vitest';
import { ProbesConfiguredCheck } from '../../../src/engine/checks/gitops/probes-configured.js';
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
    hasReadinessProbe: false,
    hasLivenessProbe: false,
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

describe('ProbesConfiguredCheck', () => {
  describe('check properties', () => {
    it('has correct id', () => {
      expect(ProbesConfiguredCheck.id).toBe('gitops_probes_configured');
    });

    it('has correct name', () => {
      expect(ProbesConfiguredCheck.name).toBe('Health Probes Check');
    });

    it('has valid schema with correct defaults', () => {
      const result = ProbesConfiguredCheck.schema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('gitops');
        expect(result.data.requireLiveness).toBe(true);
        expect(result.data.requireReadiness).toBe(true);
      }
    });

    it('schema accepts custom params', () => {
      const result = ProbesConfiguredCheck.schema.safeParse({
        contextKey: 'custom',
        requireLiveness: false,
        requireReadiness: false,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('custom');
        expect(result.data.requireLiveness).toBe(false);
        expect(result.data.requireReadiness).toBe(false);
      }
    });
  });

  // ============================================================
  // Measurement scenarios (probes configured)
  // ============================================================

  describe('measurement scenarios (probes configured)', () => {
    it('measures both probes configured correctly', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasLivenessProbe: true,
          hasReadinessProbe: true,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({
        hasLivenessProbe: true,
        hasReadinessProbe: true,
      });
    });

    it('measures only liveness required and present', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasLivenessProbe: true,
          hasReadinessProbe: false,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({
        requireLiveness: true,
        requireReadiness: false,
      });

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasLivenessProbe: true });
    });

    it('measures only readiness required and present', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasLivenessProbe: false,
          hasReadinessProbe: true,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({
        requireLiveness: false,
        requireReadiness: true,
      });

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasReadinessProbe: true });
    });

    it('measures no probes required', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasLivenessProbe: false,
          hasReadinessProbe: false,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({
        requireLiveness: false,
        requireReadiness: false,
      });

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('includes detailed observedValue', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'healthy-deployment',
          hasLivenessProbe: true,
          hasReadinessProbe: true,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.observedValue).toMatchObject({
        workloadType: 'Deployment',
        workloadName: 'healthy-deployment',
        hasLivenessProbe: true,
        hasReadinessProbe: true,
      });
    });
  });

  // ============================================================
  // Measurement scenarios (probes missing)
  // ============================================================

  describe('measurement scenarios (probes missing)', () => {
    it('measures missing liveness probe', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasLivenessProbe: false,
          hasReadinessProbe: true,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasLivenessProbe: false });
    });

    it('measures missing readiness probe', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          hasLivenessProbe: true,
          hasReadinessProbe: false,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasReadinessProbe: false });
    });

    it('measures missing both probes', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'no-probes',
          hasLivenessProbe: false,
          hasReadinessProbe: false,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({
        hasLivenessProbe: false,
        hasReadinessProbe: false,
      });
    });

    it('includes detailed observedValue when missing', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'unhealthy-rollout',
          hasLivenessProbe: false,
          hasReadinessProbe: false,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.observedValue).toMatchObject({
        workloadType: 'Rollout',
        workloadName: 'unhealthy-rollout',
        hasLivenessProbe: false,
        hasReadinessProbe: false,
      });
    });
  });

  // ============================================================
  // Error scenarios (NOT_APPLICABLE)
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
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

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
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.observedValue).toEqual({
        workloadType: 'none',
        basePath: '.af/deployments/my-service/environments/production/euw1',
      });
    });
  });

  // ============================================================
  // Error scenarios (COLLECTOR_FAILED)
  // ============================================================

  describe('error scenarios (COLLECTOR_FAILED)', () => {
    it('returns error with COLLECTOR_FAILED when context not available', () => {
      const context = createMockContext(undefined);
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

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
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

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
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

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
          hasLivenessProbe: true,
          hasReadinessProbe: true,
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

      const params = ProbesConfiguredCheck.schema.parse({ contextKey: 'custom-gitops' });

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ hasLivenessProbe: true, hasReadinessProbe: true });
    });

    it('returns error when custom context key not found', () => {
      const context = createMockContext(undefined);
      const params = ProbesConfiguredCheck.schema.parse({ contextKey: 'missing-key' });

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.message).toContain('missing-key');
      expect(result.error?.missingContextKey).toBe('missing-key');
    });
  });

  // ============================================================
  // Edge Cases
  // ============================================================

  describe('edge cases', () => {
    it('handles Rollout workload type', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'my-rollout',
          hasLivenessProbe: true,
          hasReadinessProbe: true,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({});

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ workloadType: 'Rollout' });
    });

    it('includes requirement flags in observedValue', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          hasLivenessProbe: true,
          hasReadinessProbe: false,
        }),
      });
      const context = createMockContext(data);
      const params = ProbesConfiguredCheck.schema.parse({
        requireLiveness: true,
        requireReadiness: false,
      });

      const result = ProbesConfiguredCheck.run(context, params);

      expect(result.observedValue).toMatchObject({
        requireLiveness: true,
        requireReadiness: false,
      });
    });
  });
});
