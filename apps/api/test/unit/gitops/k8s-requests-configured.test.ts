// apps/api/test/unit/gitops/k8s-requests-configured.test.ts
// Unit tests for K8s requests configured check

import { describe, it, expect } from 'vitest';
import { K8sRequestsConfiguredCheck } from '../../../src/engine/checks/gitops/k8s-requests-configured.js';
import type { EvaluationContext, ContextError } from '../../../src/domain/interfaces/context.js';
import type { ServiceIdentity } from '../../../src/domain/entities/service.js';
import type { GitOpsData, K8sWorkloadManifest, GitOpsAnalysis } from '../../../src/engine/collectors/gitops/types.js';

// ============================================================
// Test Helpers
// ============================================================

function createMockService(): ServiceIdentity {
  return {
    id: 'test-service-id',
    displayName: 'test-service',
    teamId: 'test-team',
  };
}

function createMockContext(
  gitopsData: GitOpsData | null,
  error?: ContextError
): EvaluationContext {
  const data: Record<string, unknown> = {};
  const errors: Record<string, ContextError> = {};

  if (gitopsData) {
    data['gitops'] = gitopsData;
  } else if (error) {
    errors['gitops'] = error;
  }

  data['git'] = { files: [], metadata: { defaultBranch: 'master', lastCommitSha: '', lastCommitDate: '' } };

  return {
    service: createMockService(),
    timestamp: new Date(),
    get<T>(key: string): T | undefined {
      return data[key] as T | undefined;
    },
    has(key: string): boolean {
      return key in data;
    },
    _errors: errors,
  };
}

function createWorkload(overrides: Partial<K8sWorkloadManifest> = {}): K8sWorkloadManifest {
  return {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    name: 'test-deployment',
    namespace: 'test-ns',
    configMapRefs: [],
    secretRefs: [],
    containerNames: ['main'],
    containerImages: [],
    containerResources: [
      {
        containerName: 'main',
        requests: { cpu: '100m', memory: '128Mi' },
        limits: { cpu: '200m', memory: '256Mi' },
      },
    ],
    hasReadinessProbe: true,
    hasLivenessProbe: true,
    ...overrides,
  };
}

function createGitOpsData(workloads: K8sWorkloadManifest[]): GitOpsData {
  const primaryWorkload = workloads.find(w => w.kind === 'Rollout') ?? workloads[0];
  const mainContainer = primaryWorkload?.containerResources.find(c => c.containerName === 'main');

  const analysis: GitOpsAnalysis = {
    workloadType: primaryWorkload?.kind ?? 'none',
    workloadName: primaryWorkload?.name ?? null,
    configMapsDefined: [],
    configMapsReferenced: [],
    configMapsOrphaned: [],
    configMapsExternal: [],
    secretsDefined: [],
    secretsReferenced: [],
    hasExternalizedConfig: false,
    hasReadinessProbe: primaryWorkload?.hasReadinessProbe ?? false,
    hasLivenessProbe: primaryWorkload?.hasLivenessProbe ?? false,
    hasAutoscaler: false,
    autoscalerType: 'none',
    autoscalerName: null,
    hasMainContainer: !!mainContainer,
    mainContainerImage: null,
    containerImages: [],
    mainContainerResources: mainContainer ?? null,
    hasMainCpuRequest: !!mainContainer?.requests?.cpu,
    hasMainMemoryRequest: !!mainContainer?.requests?.memory,
  };

  return {
    basePath: '.af/deployments/test-service/environments/production/euw1',
    environment: 'production',
    region: 'euw1',
    collectedAt: new Date().toISOString(),
    resources: [],
    workloads,
    configMaps: [],
    secrets: [],
    services: [],
    analysis,
    manifestFiles: ['deployment.yaml'],
    parseErrors: [],
  };
}

// ============================================================
// Tests
// ============================================================

describe('K8sRequestsConfiguredCheck', () => {
  const defaultParams = {
    contextKey: 'gitops',
    requireCpu: true,
    requireMemory: true,
    containerSelector: 'main' as const,
    workloadKinds: ['Deployment', 'Rollout'] as ('Deployment' | 'Rollout')[],
  };

  describe('when GitOps context is not available', () => {
    it('returns ERROR with COLLECTOR_FAILED when context missing', () => {
      const context = createMockContext(null, {
        kind: 'COLLECTOR_FAILED',
        message: 'GitOps collection failed',
      });

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('COLLECTOR_FAILED');
      expect(result.error?.missingContextKey).toBe('gitops');
    });

    it('returns ERROR with NOT_APPLICABLE when not applicable', () => {
      const context = createMockContext(null, {
        kind: 'NOT_APPLICABLE',
        message: 'No repository configured',
      });

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
    });
  });

  describe('when no workload is found', () => {
    it('returns ERROR with NOT_APPLICABLE', () => {
      const gitopsData = createGitOpsData([]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.displayValue).toBe('No workload found');
    });
  });

  describe('when main container is not found', () => {
    it('returns ERROR with NOT_APPLICABLE', () => {
      const workload = createWorkload({
        containerNames: ['sidecar'],
        containerResources: [
          { containerName: 'sidecar', requests: { cpu: '50m' } },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.displayValue).toBe('No main container');
    });
  });

  describe('when resources are fully configured', () => {
    it('returns PASS with GOLD tier when both CPU and memory requests exist', () => {
      const workload = createWorkload({
        containerResources: [
          {
            containerName: 'main',
            requests: { cpu: '100m', memory: '128Mi' },
          },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { allConfigured: boolean; missingResources: string[] };
      expect(observed.allConfigured).toBe(true);
      expect(observed.missingResources).toEqual([]);
      expect(result.displayValue).toContain('CPU: 100m');
      expect(result.displayValue).toContain('Mem: 128Mi');
    });

    it('includes resource values in observedValue', () => {
      const workload = createWorkload({
        containerResources: [
          {
            containerName: 'main',
            requests: { cpu: '500m', memory: '512Mi' },
          },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      const observed = result.observedValue as {
        cpuRequest: string;
        memoryRequest: string;
      };
      expect(observed.cpuRequest).toBe('500m');
      expect(observed.memoryRequest).toBe('512Mi');
    });
  });

  describe('when resources are missing', () => {
    it('returns FAIL with FAIL tier when CPU request is missing', () => {
      const workload = createWorkload({
        containerResources: [
          {
            containerName: 'main',
            requests: { memory: '128Mi' },
          },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { allConfigured: boolean; missingResources: string[] };
      expect(observed.allConfigured).toBe(false);
      expect(observed.missingResources).toEqual(['cpu']);
      expect(result.displayValue).toBe('Missing: cpu');
    });

    it('returns FAIL with FAIL tier when memory request is missing', () => {
      const workload = createWorkload({
        containerResources: [
          {
            containerName: 'main',
            requests: { cpu: '100m' },
          },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { allConfigured: boolean; missingResources: string[] };
      expect(observed.allConfigured).toBe(false);
      expect(observed.missingResources).toEqual(['memory']);
      expect(result.displayValue).toBe('Missing: memory');
    });

    it('returns FAIL with both missing when no requests configured', () => {
      const workload = createWorkload({
        containerResources: [
          {
            containerName: 'main',
            // No requests
          },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { allConfigured: boolean; missingResources: string[] };
      expect(observed.allConfigured).toBe(false);
      expect(observed.missingResources).toEqual(['cpu', 'memory']);
      expect(result.displayValue).toBe('Missing: cpu, memory');
    });
  });

  describe('when only CPU is required', () => {
    const cpuOnlyParams = { ...defaultParams, requireMemory: false };

    it('returns PASS when CPU is configured even without memory', () => {
      const workload = createWorkload({
        containerResources: [
          {
            containerName: 'main',
            requests: { cpu: '100m' },
          },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, cpuOnlyParams);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { allConfigured: boolean; missingResources: string[] };
      expect(observed.allConfigured).toBe(true);
      expect(observed.missingResources).toEqual([]);
    });
  });

  describe('when only memory is required', () => {
    const memoryOnlyParams = { ...defaultParams, requireCpu: false };

    it('returns PASS when memory is configured even without CPU', () => {
      const workload = createWorkload({
        containerResources: [
          {
            containerName: 'main',
            requests: { memory: '128Mi' },
          },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, memoryOnlyParams);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { allConfigured: boolean; missingResources: string[] };
      expect(observed.allConfigured).toBe(true);
      expect(observed.missingResources).toEqual([]);
    });
  });

  describe('workload kind filtering', () => {
    it('prefers Rollout over Deployment when both exist', () => {
      const deployment = createWorkload({
        kind: 'Deployment',
        name: 'test-deployment',
        containerResources: [
          { containerName: 'main', requests: { cpu: '100m', memory: '128Mi' } },
        ],
      });
      const rollout = createWorkload({
        kind: 'Rollout',
        name: 'test-rollout',
        containerResources: [
          { containerName: 'main', requests: { cpu: '200m', memory: '256Mi' } },
        ],
      });
      const gitopsData = createGitOpsData([deployment, rollout]);
      const context = createMockContext(gitopsData);

      const result = K8sRequestsConfiguredCheck.run(context, defaultParams);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { workloadName: string; cpuRequest: string };
      expect(observed.workloadName).toBe('test-rollout');
      expect(observed.cpuRequest).toBe('200m');
    });

    it('filters workloads by specified kinds', () => {
      const deployment = createWorkload({
        kind: 'Deployment',
        name: 'test-deployment',
      });
      const gitopsData = createGitOpsData([deployment]);
      const context = createMockContext(gitopsData);

      // Only look for Rollouts
      const rolloutOnlyParams = { ...defaultParams, workloadKinds: ['Rollout'] as ('Deployment' | 'Rollout')[] };
      const result = K8sRequestsConfiguredCheck.run(context, rolloutOnlyParams);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
    });
  });

  describe('container selector', () => {
    it('uses first container when selector is "first"', () => {
      const workload = createWorkload({
        containerNames: ['sidecar', 'main'],
        containerResources: [
          { containerName: 'sidecar', requests: { cpu: '50m', memory: '64Mi' } },
          { containerName: 'main', requests: { cpu: '100m', memory: '128Mi' } },
        ],
      });
      const gitopsData = createGitOpsData([workload]);
      const context = createMockContext(gitopsData);

      const firstParams = { ...defaultParams, containerSelector: 'first' as const };
      const result = K8sRequestsConfiguredCheck.run(context, firstParams);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { evaluatedContainer: string };
      expect(observed.evaluatedContainer).toBe('sidecar');
    });
  });
});
