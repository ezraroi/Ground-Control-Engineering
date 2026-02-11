// apps/api/test/unit/git/git-collector.test.ts
// Unit tests for GitCollector - error classification and orchestration

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GitCollector } from '../../../src/engine/collectors/git/git-collector.js';
import { GitProviderRegistry } from '../../../src/engine/collectors/git/registry/git-provider-registry.js';
import type { GitProvider, GitData } from '../../../src/engine/collectors/git/types.js';
import type { ServiceIdentity } from '../../../src/domain/entities/service.js';

// Factory for creating mock providers
function createMockProvider(overrides: Partial<GitProvider> = {}): GitProvider {
  return {
    id: overrides.id ?? 'mock-provider',
    name: overrides.name ?? 'Mock Provider',
    canHandle: overrides.canHandle ?? vi.fn().mockReturnValue(true),
    listFiles: overrides.listFiles ?? vi.fn().mockResolvedValue([]),
    listFilesInPath: overrides.listFilesInPath ?? vi.fn().mockResolvedValue([]),
    readFile: overrides.readFile ?? vi.fn().mockResolvedValue(''),
    readFiles: overrides.readFiles ?? vi.fn().mockResolvedValue(new Map()),
    getMetadata: overrides.getMetadata ?? vi.fn().mockResolvedValue({
      defaultBranch: 'main',
      lastCommitSha: 'abc123',
      lastCommitDate: '2024-01-01T00:00:00Z',
    }),
  };
}

// Factory for creating mock services
function createMockService(overrides: Partial<ServiceIdentity> = {}): ServiceIdentity {
  return {
    id: overrides.id ?? 'test-service',
    displayName: overrides.displayName ?? 'test-service',
    teamId: overrides.teamId ?? 'test-team',
    repoUrl: overrides.repoUrl,
    tier: overrides.tier,
    lifecycle: overrides.lifecycle,
  };
}

describe('GitCollector', () => {
  let registry: GitProviderRegistry;
  let collector: GitCollector;

  beforeEach(() => {
    registry = new GitProviderRegistry();
    collector = new GitCollector(registry);
  });

  describe('basic properties', () => {
    it('has correct key', () => {
      expect(collector.key).toBe('git');
    });

    it('has correct name', () => {
      expect(collector.name).toBe('Git Repository Collector');
    });
  });

  describe('NOT_APPLICABLE scenarios', () => {
    it('returns NOT_APPLICABLE when service has no repoUrl', async () => {
      const service = createMockService({ repoUrl: undefined });

      const result = await collector.collect(service);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.kind).toBe('NOT_APPLICABLE');
        expect(result.message).toContain('no repository URL');
      }
    });

    it('returns NOT_APPLICABLE when no provider can handle the URL', async () => {
      const service = createMockService({ repoUrl: 'https://unknown-git.com/repo' });
      // Registry is empty - no providers registered

      const result = await collector.collect(service);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.kind).toBe('NOT_APPLICABLE');
        expect(result.message).toContain('No git provider configured');
      }
    });

    it('returns NOT_APPLICABLE when provider rejects the URL', async () => {
      const provider = createMockProvider({
        canHandle: vi.fn().mockReturnValue(false),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/repo' });

      const result = await collector.collect(service);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.kind).toBe('NOT_APPLICABLE');
      }
    });
  });

  describe('COLLECTOR_FAILED scenarios', () => {
    it('returns COLLECTOR_FAILED when provider.listFiles throws', async () => {
      const provider = createMockProvider({
        listFiles: vi.fn().mockRejectedValue(new Error('API rate limit exceeded')),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });

      const result = await collector.collect(service);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.kind).toBe('COLLECTOR_FAILED');
        expect(result.message).toContain('API rate limit exceeded');
      }
    });

    it('returns COLLECTOR_FAILED when provider.getMetadata throws', async () => {
      const provider = createMockProvider({
        listFiles: vi.fn().mockResolvedValue(['README.md']),
        getMetadata: vi.fn().mockRejectedValue(new Error('Project not found')),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });

      const result = await collector.collect(service);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.kind).toBe('COLLECTOR_FAILED');
        expect(result.message).toContain('Project not found');
      }
    });

    it('handles non-Error exceptions', async () => {
      const provider = createMockProvider({
        listFiles: vi.fn().mockRejectedValue('string error'),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });

      const result = await collector.collect(service);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.kind).toBe('COLLECTOR_FAILED');
        expect(result.message).toContain('Unknown error');
      }
    });
  });

  describe('successful collection', () => {
    it('returns GitData on success', async () => {
      const mockFiles = ['README.md', 'package.json', 'src/index.ts'];
      const mockMetadata: GitData['metadata'] = {
        defaultBranch: 'main',
        lastCommitSha: 'abc123def',
        lastCommitDate: '2024-01-15T10:30:00Z',
      };

      const provider = createMockProvider({
        listFiles: vi.fn().mockResolvedValue(mockFiles),
        getMetadata: vi.fn().mockResolvedValue(mockMetadata),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });

      const result = await collector.collect(service);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.files).toEqual(mockFiles);
        expect(result.data.metadata).toEqual(mockMetadata);
      }
    });

    it('calls provider with correct repoUrl', async () => {
      const provider = createMockProvider();
      registry.register(provider);

      const repoUrl = 'https://gitlab.com/mygroup/myproject';
      const service = createMockService({ repoUrl });

      await collector.collect(service);

      expect(provider.listFiles).toHaveBeenCalledWith(repoUrl);
      expect(provider.getMetadata).toHaveBeenCalledWith(repoUrl);
    });
  });

  describe('configuration detection', () => {
    it('detects GitOps config (kustomization.yaml)', async () => {
      const provider = createMockProvider({
        listFiles: vi.fn().mockResolvedValue(['src/main.ts', 'deploy/kustomization.yaml']),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });
      const result = await collector.collect(service);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.config?.hasGitOps).toBe(true);
      }
    });

    it('detects CODEOWNERS file', async () => {
      const provider = createMockProvider({
        listFiles: vi.fn().mockResolvedValue(['README.md', 'CODEOWNERS']),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });
      const result = await collector.collect(service);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.config?.hasCodeowners).toBe(true);
      }
    });

    it('detects GitLab CI config', async () => {
      const provider = createMockProvider({
        listFiles: vi.fn().mockResolvedValue(['README.md', '.gitlab-ci.yml']),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });
      const result = await collector.collect(service);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.config?.hasCiConfig).toBe(true);
      }
    });

    it('detects GitHub Actions', async () => {
      const provider = createMockProvider({
        listFiles: vi.fn().mockResolvedValue(['README.md', '.github/workflows/ci.yml']),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });
      const result = await collector.collect(service);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.config?.hasCiConfig).toBe(true);
      }
    });

    it('returns false for configs when not present', async () => {
      const provider = createMockProvider({
        listFiles: vi.fn().mockResolvedValue(['src/index.ts', 'package.json']),
      });
      registry.register(provider);

      const service = createMockService({ repoUrl: 'https://gitlab.com/group/project' });
      const result = await collector.collect(service);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.config?.hasGitOps).toBe(false);
        expect(result.data.config?.hasCodeowners).toBe(false);
        expect(result.data.config?.hasCiConfig).toBe(false);
      }
    });
  });
});
