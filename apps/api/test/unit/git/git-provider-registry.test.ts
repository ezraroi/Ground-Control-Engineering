// apps/api/test/unit/git/git-provider-registry.test.ts
// Unit tests for GitProviderRegistry - provider selection logic

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GitProviderRegistry } from '../../../src/engine/collectors/git/registry/git-provider-registry.js';
import type { GitProvider } from '../../../src/engine/collectors/git/types.js';

// Factory for creating mock providers
function createMockProvider(overrides: Partial<GitProvider> = {}): GitProvider {
  return {
    id: overrides.id ?? 'mock-provider',
    name: overrides.name ?? 'Mock Provider',
    canHandle: overrides.canHandle ?? vi.fn().mockReturnValue(false),
    listFiles: overrides.listFiles ?? vi.fn().mockResolvedValue([]),
    listFilesInPath: overrides.listFilesInPath ?? vi.fn().mockResolvedValue([]),
    readFile: overrides.readFile ?? vi.fn().mockResolvedValue(''),
    readFiles: overrides.readFiles ?? vi.fn().mockResolvedValue(new Map()),
    getMetadata: overrides.getMetadata ?? vi.fn().mockResolvedValue({
      defaultBranch: 'main',
      lastCommitSha: 'abc123',
      lastCommitDate: new Date().toISOString(),
    }),
  };
}

describe('GitProviderRegistry', () => {
  let registry: GitProviderRegistry;

  beforeEach(() => {
    registry = new GitProviderRegistry();
  });

  describe('register', () => {
    it('registers a provider', () => {
      const provider = createMockProvider({ id: 'gitlab' });
      registry.register(provider);
      
      expect(registry.getProviders()).toHaveLength(1);
      expect(registry.getProviders()[0].id).toBe('gitlab');
    });

    it('throws on duplicate provider ID', () => {
      const provider1 = createMockProvider({ id: 'gitlab' });
      const provider2 = createMockProvider({ id: 'gitlab' });

      registry.register(provider1);
      expect(() => registry.register(provider2)).toThrow('Provider with id "gitlab" is already registered');
    });

    it('allows multiple providers with different IDs', () => {
      const gitlab = createMockProvider({ id: 'gitlab' });
      const github = createMockProvider({ id: 'github' });

      registry.register(gitlab);
      registry.register(github);

      expect(registry.getProviders()).toHaveLength(2);
    });
  });

  describe('resolve', () => {
    it('returns matching provider for URL', () => {
      const gitlabProvider = createMockProvider({
        id: 'gitlab',
        canHandle: vi.fn().mockImplementation((url: string) => url.includes('gitlab.com')),
      });

      registry.register(gitlabProvider);

      const result = registry.resolve('https://gitlab.com/group/project');

      expect(result).toBe(gitlabProvider);
      expect(gitlabProvider.canHandle).toHaveBeenCalledWith('https://gitlab.com/group/project');
    });

    it('returns undefined when no provider matches', () => {
      const gitlabProvider = createMockProvider({
        id: 'gitlab',
        canHandle: vi.fn().mockReturnValue(false),
      });

      registry.register(gitlabProvider);

      const result = registry.resolve('https://bitbucket.org/team/repo');

      expect(result).toBeUndefined();
    });

    it('returns undefined when registry is empty', () => {
      const result = registry.resolve('https://gitlab.com/group/project');
      expect(result).toBeUndefined();
    });

    it('returns first matching provider (order matters)', () => {
      const provider1 = createMockProvider({
        id: 'provider1',
        canHandle: vi.fn().mockReturnValue(true),
      });
      const provider2 = createMockProvider({
        id: 'provider2',
        canHandle: vi.fn().mockReturnValue(true),
      });

      registry.register(provider1);
      registry.register(provider2);

      const result = registry.resolve('https://any-url.com/repo');

      expect(result).toBe(provider1);
      // provider2.canHandle should not be called since provider1 matched
      expect(provider2.canHandle).not.toHaveBeenCalled();
    });

    it('tries next provider if first does not match', () => {
      const gitlab = createMockProvider({
        id: 'gitlab',
        canHandle: vi.fn().mockImplementation((url: string) => url.includes('gitlab.com')),
      });
      const github = createMockProvider({
        id: 'github',
        canHandle: vi.fn().mockImplementation((url: string) => url.includes('github.com')),
      });

      registry.register(gitlab);
      registry.register(github);

      const result = registry.resolve('https://github.com/org/repo');

      expect(result).toBe(github);
      expect(gitlab.canHandle).toHaveBeenCalled();
      expect(github.canHandle).toHaveBeenCalled();
    });
  });

  describe('hasProviders', () => {
    it('returns false when empty', () => {
      expect(registry.hasProviders()).toBe(false);
    });

    it('returns true when providers are registered', () => {
      registry.register(createMockProvider({ id: 'gitlab' }));
      expect(registry.hasProviders()).toBe(true);
    });
  });

  describe('getProviders', () => {
    it('returns empty array when no providers registered', () => {
      expect(registry.getProviders()).toEqual([]);
    });

    it('returns all registered providers', () => {
      const gitlab = createMockProvider({ id: 'gitlab' });
      const github = createMockProvider({ id: 'github' });

      registry.register(gitlab);
      registry.register(github);

      const providers = registry.getProviders();
      expect(providers).toHaveLength(2);
      expect(providers.map(p => p.id)).toEqual(['gitlab', 'github']);
    });

    it('returns readonly array', () => {
      const providers = registry.getProviders();
      expect(Array.isArray(providers)).toBe(true);
    });
  });
});
