// apps/api/test/unit/gitops/image-tag-based.test.ts
// Unit tests for ImageTagBasedCheck - verifies main container uses tag-based images

import { describe, it, expect } from 'vitest';
import { ImageTagBasedCheck } from '../../../src/engine/checks/gitops/image-tag-based.js';
import type { EvaluationContext, ContextError } from '../../../src/domain/interfaces/context.js';
import type { ServiceIdentity } from '../../../src/domain/entities/service.js';
import type {
  GitOpsData,
  GitOpsAnalysis,
  ContainerImageInfo,
} from '../../../src/engine/collectors/gitops/types.js';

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

function createMockContainerImage(overrides: Partial<ContainerImageInfo> = {}): ContainerImageInfo {
  return {
    containerName: 'main',
    image: 'my-app:v1.0.0',
    repository: 'my-app',
    tag: 'v1.0.0',
    isTagBased: true,
    isCommitSha: false,
    ...overrides,
  };
}

function createMockAnalysis(overrides: Partial<GitOpsAnalysis> = {}): GitOpsAnalysis {
  const containerImages = overrides.containerImages ?? [createMockContainerImage()];
  const mainImage = containerImages.find((c) => c.containerName === 'main') ?? null;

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
    hasMainContainer: mainImage !== null,
    mainContainerImage: mainImage,
    containerImages,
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

describe('ImageTagBasedCheck', () => {
  describe('check properties', () => {
    it('has correct id', () => {
      expect(ImageTagBasedCheck.id).toBe('gitops_image_tag_based');
    });

    it('has correct name', () => {
      expect(ImageTagBasedCheck.name).toBe('Image Tag Based Check');
    });

    it('has valid schema with correct defaults', () => {
      const result = ImageTagBasedCheck.schema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('gitops');
        expect(result.data.containerName).toBe('main');
      }
    });

    it('schema accepts custom params', () => {
      const result = ImageTagBasedCheck.schema.safeParse({
        contextKey: 'custom',
        containerName: 'app',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('custom');
        expect(result.data.containerName).toBe('app');
      }
    });
  });

  // ============================================================
  // PASS Scenarios
  // ============================================================

  describe('PASS scenarios', () => {
    it('returns PASS when main container uses semantic version tag', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'my-app:v1.2.3',
              tag: 'v1.2.3',
              isTagBased: true,
              isCommitSha: false,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('Deployment: my-deployment (v1.2.3)');
    });

    it('returns PASS when main container uses named tag like "latest"', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'nginx:latest',
              tag: 'latest',
              isTagBased: true,
              isCommitSha: false,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toContain('latest');
    });

    it('returns PASS when main container uses release candidate tag', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'app:2.0.0-rc.1',
              tag: '2.0.0-rc.1',
              isTagBased: true,
              isCommitSha: false,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('includes detailed observedValue on PASS', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'my-rollout',
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'gcr.io/project/app:v1.0.0',
              tag: 'v1.0.0',
              isTagBased: true,
              isCommitSha: false,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.observedValue).toMatchObject({
        workloadType: 'Rollout',
        workloadName: 'my-rollout',
        containerName: 'main',
        tag: 'v1.0.0',
        isTagBased: true,
        isCommitSha: false,
      });
    });
  });

  // ============================================================
  // FAIL Scenarios
  // ============================================================

  describe('FAIL scenarios', () => {
    it('returns FAIL when main container uses commit SHA as tag', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'my-app:abc123def',
              tag: 'abc123def',
              isTagBased: false,
              isCommitSha: true,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toContain('SHA:');
      expect(result.displayValue).toContain('abc123');
    });

    it('returns FAIL when main container uses full 40-char SHA', () => {
      const sha = 'abc123def456789012345678901234567890abcd';
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: `my-app:${sha}`,
              tag: sha,
              isTagBased: false,
              isCommitSha: true,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toContain('SHA:');
    });

    it('returns FAIL when main container uses digest', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'nginx@sha256:abc123def',
              tag: undefined,
              digest: 'sha256:abc123def',
              isTagBased: false,
              isCommitSha: false,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('Digest-based image');
    });

    it('includes detailed observedValue on FAIL', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'bad-deployment',
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'my-app:abc123d',
              tag: 'abc123d',
              isTagBased: false,
              isCommitSha: true,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.observedValue).toMatchObject({
        workloadType: 'Deployment',
        workloadName: 'bad-deployment',
        containerName: 'main',
        tag: 'abc123d',
        isTagBased: false,
        isCommitSha: true,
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
          containerImages: [],
          hasMainContainer: false,
          mainContainerImage: null,
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.error?.message).toContain('No workload');
      expect(result.error?.missingContextKey).toBe('gitops');
    });

    it('returns ERROR NOT_APPLICABLE when main container not found', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'my-deployment',
          containerImages: [
            createMockContainerImage({
              containerName: 'app', // not "main"
              image: 'my-app:v1.0.0',
            }),
            createMockContainerImage({
              containerName: 'sidecar',
              image: 'envoy:v1.0.0',
            }),
          ],
          hasMainContainer: false,
          mainContainerImage: null,
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.error?.message).toContain('Container "main" not found');
      expect(result.error?.message).toContain('app');
      expect(result.error?.message).toContain('sidecar');
    });

    it('includes available containers in observedValue when main not found', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Rollout',
          workloadName: 'my-rollout',
          containerImages: [
            createMockContainerImage({ containerName: 'api' }),
            createMockContainerImage({ containerName: 'worker' }),
          ],
          hasMainContainer: false,
          mainContainerImage: null,
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.observedValue).toMatchObject({
        workloadType: 'Rollout',
        workloadName: 'my-rollout',
        containerName: 'main',
        availableContainers: ['api', 'worker'],
      });
    });

    it('returns NOT_APPLICABLE when no containers exist', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          workloadType: 'Deployment',
          workloadName: 'empty-deployment',
          containerImages: [],
          hasMainContainer: false,
          mainContainerImage: null,
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.observedValue).toMatchObject({
        availableContainers: [],
      });
    });
  });

  // ============================================================
  // ERROR (COLLECTOR_FAILED) Scenarios
  // ============================================================

  describe('ERROR (COLLECTOR_FAILED) scenarios', () => {
    it('returns ERROR COLLECTOR_FAILED when context not available', () => {
      const context = createMockContext(undefined);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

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
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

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
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.error?.message).toBe('Service has no repository URL');
    });
  });

  // ============================================================
  // Custom containerName
  // ============================================================

  describe('custom containerName', () => {
    it('checks specified container instead of main', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'main-app:abc123d', // SHA - would fail
              tag: 'abc123d',
              isTagBased: false,
              isCommitSha: true,
            }),
            createMockContainerImage({
              containerName: 'api',
              image: 'api-app:v1.0.0', // tag-based
              tag: 'v1.0.0',
              isTagBased: true,
              isCommitSha: false,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({ containerName: 'api' });

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.observedValue).toMatchObject({
        containerName: 'api',
        tag: 'v1.0.0',
      });
    });

    it('returns NOT_APPLICABLE when custom container not found', () => {
      const data = createMockGitOpsData({
        analysis: createMockAnalysis({
          containerImages: [
            createMockContainerImage({ containerName: 'main' }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({ containerName: 'nonexistent' });

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
      expect(result.error?.message).toContain('Container "nonexistent" not found');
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
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              image: 'app:v2.0.0',
              tag: 'v2.0.0',
              isTagBased: true,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('Rollout: my-rollout (v2.0.0)');
    });

    it('includes basePath in observedValue for debugging', () => {
      const data = createMockGitOpsData({
        basePath: '.af/deployments/my-svc/environments/staging/euw1',
        analysis: createMockAnalysis({
          containerImages: [
            createMockContainerImage({
              containerName: 'main',
              isTagBased: true,
            }),
          ],
        }),
      });
      const context = createMockContext(data);
      const params = ImageTagBasedCheck.schema.parse({});

      const result = ImageTagBasedCheck.run(context, params);

      expect(result.observedValue).toMatchObject({
        basePath: '.af/deployments/my-svc/environments/staging/euw1',
      });
    });
  });
});
