// apps/api/test/unit/gitops/configmap-used-check.test.ts
// Unit tests for ConfigMapUsedCheck - externalized config validation

import { describe, it, expect } from 'vitest';
import { ConfigMapUsedCheck } from '../../../src/engine/checks/gitops/configmap-used.js';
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

describe('ConfigMapUsedCheck', () => {
  describe('check properties', () => {
    it('has correct id', () => {
      expect(ConfigMapUsedCheck.id).toBe('gitops_configmap_used');
    });

    it('has correct name', () => {
      expect(ConfigMapUsedCheck.name).toBe('ConfigMap Usage Check');
    });

    it('has valid schema', () => {
      const result = ConfigMapUsedCheck.schema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('gitops');
        expect(result.data.acceptSecrets).toBe(true);
      }
    });

    it('schema accepts custom params', () => {
      const result = ConfigMapUsedCheck.schema.safeParse({
        contextKey: 'custom',
        acceptSecrets: false,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('custom');
        expect(result.data.acceptSecrets).toBe(false);
      }
    });
  });

  // ============================================================
  // PASS Scenarios
  // ============================================================

  describe('PASS scenarios', () => {
    it('returns PASS when ConfigMaps are referenced', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          configMapsReferenced: ['app-config', 'env-config'],
          hasExternalizedConfig: true,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('2 ConfigMap(s)');
    });

    it('returns PASS when only Secrets are referenced (acceptSecrets=true)', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'my-rollout',
          configMapsReferenced: [],
          secretsReferenced: ['db-secrets'],
          hasExternalizedConfig: true,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({ acceptSecrets: true });

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('1 Secret(s)');
    });

    it('returns PASS when both ConfigMaps and Secrets are referenced', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          configMapsReferenced: ['app-config'],
          secretsReferenced: ['app-secrets'],
          hasExternalizedConfig: true,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('1 ConfigMap(s), 1 Secret(s)');
    });

    it('includes detailed observedValue on PASS', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          configMapsReferenced: ['config-1', 'config-2'],
          secretsReferenced: ['secret-1'],
          hasExternalizedConfig: true,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.observedValue).toEqual({
        workloadType: 'Deployment',
        workloadName: 'my-deployment',
        configMapsReferenced: ['config-1', 'config-2'],
        secretsReferenced: ['secret-1'],
        hasExternalizedConfig: true,
        configMapCount: 2,
        secretCount: 1,
      });
    });
  });

  // ============================================================
  // FAIL Scenarios
  // ============================================================

  describe('FAIL scenarios', () => {
    it('returns FAIL when no ConfigMaps or Secrets referenced', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          configMapsReferenced: [],
          secretsReferenced: [],
          hasExternalizedConfig: false,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('No externalized config');
    });

    it('returns FAIL when only Secrets referenced but acceptSecrets=false', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          configMapsReferenced: [],
          secretsReferenced: ['db-secrets'],
          hasExternalizedConfig: true,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({ acceptSecrets: false });

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('No externalized config');
    });

    it('includes detailed observedValue on FAIL', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'hardcoded-rollout',
          configMapsReferenced: [],
          secretsReferenced: [],
          hasExternalizedConfig: false,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.observedValue).toEqual({
        workloadType: 'Rollout',
        workloadName: 'hardcoded-rollout',
        configMapsReferenced: [],
        secretsReferenced: [],
        hasExternalizedConfig: false,
        configMapCount: 0,
        secretCount: 0,
      });
    });
  });

  // ============================================================
  // ERROR (NOT_APPLICABLE) Scenarios
  // ============================================================

  describe('ERROR (NOT_APPLICABLE) scenarios', () => {
    it('returns ERROR NOT_APPLICABLE when workloadType is none', () => {
      const data = createMockGitOpsData({
        basePath: '.af/deployments/test/environments/production/euw1',
        analysis: createMockAnalysis({
          workloadType: 'none',
          workloadName: null,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.error?.message).toBe('No workload (Deployment/Rollout) found in GitOps manifests');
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
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.observedValue).toEqual({
        workloadType: 'none',
        basePath: '.af/deployments/my-service/environments/production/euw1',
      });
    });
  });

  // ============================================================
  // ERROR (COLLECTOR_FAILED) Scenarios
  // ============================================================

  describe('ERROR (COLLECTOR_FAILED) scenarios', () => {
    it('returns ERROR COLLECTOR_FAILED when context not available', () => {
      const context = createMockContext(undefined);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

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
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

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
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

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
          configMapsReferenced: ['custom-config'],
          hasExternalizedConfig: true,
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

      const params = ConfigMapUsedCheck.schema.parse({ contextKey: 'custom-gitops' });

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('returns ERROR when custom context key not found', () => {
      const context = createMockContext(undefined);
      const params = ConfigMapUsedCheck.schema.parse({ contextKey: 'missing-key' });

      const result = ConfigMapUsedCheck.run(context, params);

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
          configMapsReferenced: ['config'],
          hasExternalizedConfig: true,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('1 ConfigMap(s)');
    });

    it('handles single ConfigMap reference', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          configMapsReferenced: ['single-config'],
          hasExternalizedConfig: true,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.displayValue).toBe('1 ConfigMap(s)');
    });

    it('handles many ConfigMap references', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          configMapsReferenced: ['config-1', 'config-2', 'config-3', 'config-4', 'config-5'],
          hasExternalizedConfig: true,
        }),
      });
      const context = createMockContext(data);
      const params = ConfigMapUsedCheck.schema.parse({});

      const result = ConfigMapUsedCheck.run(context, params);

      expect(result.displayValue).toBe('5 ConfigMap(s)');
    });
  });
});
