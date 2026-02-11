// apps/api/test/unit/gitops/canary-deployment.test.ts
// Unit tests for CanaryDeploymentCheck - verifies canary deployment capability
//
// Why unit test? This check is a pure function with complex branching logic
// (two canary strategies, pattern matching, priority rules) and many edge cases.

import { describe, it, expect } from 'vitest';
import { CanaryDeploymentCheck } from '../../../src/engine/checks/gitops/canary-deployment.js';
import type { MeasurementResult } from '../../../src/domain/interfaces/check.js';
import type { EvaluationContext, ContextError } from '../../../src/domain/interfaces/context.js';
import type { ServiceIdentity } from '../../../src/domain/entities/service.js';
import type {
  GitOpsData,
  GitOpsAnalysis,
  K8sWorkloadManifest,
} from '../../../src/engine/collectors/gitops/types.js';

// ============================================================
// Test Fixtures
// ============================================================

function runCheck(
  context: EvaluationContext,
  params: ReturnType<typeof CanaryDeploymentCheck.schema.parse>
): MeasurementResult {
  return CanaryDeploymentCheck.run(context, params) as MeasurementResult;
}

function createMockWorkload(
  overrides: Partial<K8sWorkloadManifest> = {}
): K8sWorkloadManifest {
  return {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    name: 'my-deployment',
    configMapRefs: [],
    secretRefs: [],
    containerNames: ['main'],
    containerImages: [],
    containerResources: [],
    hasReadinessProbe: false,
    hasLivenessProbe: false,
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
    workloads: overrides.workloads ?? [createMockWorkload()],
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
    service: {
      id: 'test-service',
      displayName: 'test-service',
      teamId: 'test-team',
    } as ServiceIdentity,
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
// Tests
// ============================================================

describe('CanaryDeploymentCheck', () => {
  // Schema validation - prevents bad config from causing runtime crashes
  describe('schema validation', () => {
    it('defaults canaryPatterns to ["canary"]', () => {
      const result = CanaryDeploymentCheck.schema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.canaryPatterns).toEqual(['canary']);
      }
    });

    it('accepts custom canary patterns', () => {
      const result = CanaryDeploymentCheck.schema.safeParse({
        canaryPatterns: ['canary', 'preview', 'staging'],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.canaryPatterns).toEqual(['canary', 'preview', 'staging']);
      }
    });
  });

  // Core detection logic - Argo Rollout strategy
  describe('detects Argo Rollout as canary capability', () => {
    it('returns PASS with argo-rollout strategy when Rollout exists', () => {
      const data = createMockGitOpsData({
        workloads: [
          createMockWorkload({ kind: 'Rollout', name: 'my-rollout' }),
        ],
        analysis: createMockAnalysis({ workloadType: 'Rollout', workloadName: 'my-rollout' }),
      });

      const result = runCheck(createMockContext(data), CanaryDeploymentCheck.schema.parse({}));

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('Argo Rollout: my-rollout');
      expect(result.observedValue).toMatchObject({
        canaryStrategy: 'argo-rollout',
        rolloutName: 'my-rollout',
      });
    });

    it('prefers Rollout over canary Deployment when both exist', () => {
      const data = createMockGitOpsData({
        workloads: [
          createMockWorkload({ kind: 'Rollout', name: 'my-rollout' }),
          createMockWorkload({ kind: 'Deployment', name: 'my-service-canary' }),
        ],
        analysis: createMockAnalysis({ workloadType: 'Rollout', workloadName: 'my-rollout' }),
      });

      const result = runCheck(createMockContext(data), CanaryDeploymentCheck.schema.parse({}));

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ canaryStrategy: 'argo-rollout' });
    });
  });

  // Core detection logic - GitLab CI canary pattern
  describe('detects GitLab CI canary Deployment pattern', () => {
    it('returns PASS when Deployment with "canary" suffix exists', () => {
      const data = createMockGitOpsData({
        workloads: [
          createMockWorkload({ kind: 'Deployment', name: 'my-service' }),
          createMockWorkload({ kind: 'Deployment', name: 'my-service-canary' }),
        ],
        analysis: createMockAnalysis({ workloadType: 'Deployment', workloadName: 'my-service' }),
      });

      const result = runCheck(createMockContext(data), CanaryDeploymentCheck.schema.parse({}));

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('Canary Deployment: my-service-canary');
      expect(result.observedValue).toMatchObject({
        canaryStrategy: 'gitlab-ci-canary',
        canaryDeploymentName: 'my-service-canary',
        primaryWorkloadName: 'my-service',
      });
    });

    it('matches "canary" anywhere in name (prefix, middle, suffix)', () => {
      const testCases = ['canary-service', 'my-canary-service', 'service-canary'];

      for (const canaryName of testCases) {
        const data = createMockGitOpsData({
          workloads: [
            createMockWorkload({ kind: 'Deployment', name: 'my-service' }),
            createMockWorkload({ kind: 'Deployment', name: canaryName }),
          ],
          analysis: createMockAnalysis({ workloadType: 'Deployment', workloadName: 'my-service' }),
        });

        const result = runCheck(createMockContext(data), CanaryDeploymentCheck.schema.parse({}));

        expect(result.error).toBeUndefined();
        expect(result.observedValue).toMatchObject({
          canaryStrategy: 'gitlab-ci-canary',
          canaryDeploymentName: canaryName,
        });
      }
    });

    it('matches case-insensitively', () => {
      const data = createMockGitOpsData({
        workloads: [
          createMockWorkload({ kind: 'Deployment', name: 'my-service' }),
          createMockWorkload({ kind: 'Deployment', name: 'my-service-CANARY' }),
        ],
        analysis: createMockAnalysis({ workloadType: 'Deployment', workloadName: 'my-service' }),
      });

      const result = runCheck(createMockContext(data), CanaryDeploymentCheck.schema.parse({}));

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ canaryDeploymentName: 'my-service-CANARY' });
    });

    it('uses custom patterns from params', () => {
      const data = createMockGitOpsData({
        workloads: [
          createMockWorkload({ kind: 'Deployment', name: 'my-service' }),
          createMockWorkload({ kind: 'Deployment', name: 'my-service-preview' }),
        ],
        analysis: createMockAnalysis({ workloadType: 'Deployment', workloadName: 'my-service' }),
      });

      const result = runCheck(
        createMockContext(data),
        CanaryDeploymentCheck.schema.parse({ canaryPatterns: ['preview'] })
      );

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ canaryDeploymentName: 'my-service-preview' });
    });
  });

  // Failure cases
  describe('returns FAIL when no canary capability detected', () => {
    it('fails for standard Deployment without canary companion', () => {
      const data = createMockGitOpsData({
        workloads: [createMockWorkload({ kind: 'Deployment', name: 'my-service' })],
        analysis: createMockAnalysis({ workloadType: 'Deployment', workloadName: 'my-service' }),
      });

      const result = runCheck(createMockContext(data), CanaryDeploymentCheck.schema.parse({}));

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('No canary capability');
      expect(result.observedValue).toMatchObject({ canaryStrategy: 'none' });
    });

    it('fails when multiple Deployments exist but none match canary pattern', () => {
      const data = createMockGitOpsData({
        workloads: [
          createMockWorkload({ kind: 'Deployment', name: 'my-service' }),
          createMockWorkload({ kind: 'Deployment', name: 'my-service-worker' }),
        ],
        analysis: createMockAnalysis({ workloadType: 'Deployment', workloadName: 'my-service' }),
      });

      const result = runCheck(createMockContext(data), CanaryDeploymentCheck.schema.parse({}));

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ canaryStrategy: 'none' });
    });

    it('fails when canaryPatterns is empty (disables GitLab CI detection)', () => {
      const data = createMockGitOpsData({
        workloads: [
          createMockWorkload({ kind: 'Deployment', name: 'my-service' }),
          createMockWorkload({ kind: 'Deployment', name: 'my-service-canary' }),
        ],
        analysis: createMockAnalysis({ workloadType: 'Deployment', workloadName: 'my-service' }),
      });

      const result = runCheck(
        createMockContext(data),
        CanaryDeploymentCheck.schema.parse({ canaryPatterns: [] })
      );

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({ canaryStrategy: 'none' });
    });
  });

  // Error handling
  describe('handles missing context gracefully', () => {
    it('returns NOT_APPLICABLE when no workloads exist', () => {
      const data = createMockGitOpsData({
        workloads: [],
        analysis: createMockAnalysis({ workloadType: 'none', workloadName: null }),
      });

      const result = runCheck(createMockContext(data), CanaryDeploymentCheck.schema.parse({}));

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
    });

    it('returns COLLECTOR_FAILED when context is missing', () => {
      const context = createMockContext(undefined, {
        gitops: { kind: 'COLLECTOR_FAILED', message: 'GitLab API timeout' },
      });

      const result = runCheck(context, CanaryDeploymentCheck.schema.parse({}));

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('COLLECTOR_FAILED');
      expect(result.error?.message).toBe('GitLab API timeout');
    });
  });
});
