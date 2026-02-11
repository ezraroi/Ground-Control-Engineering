// apps/api/test/unit/checks/evidence-links.test.ts
// Unit tests for resolveGitLabContext — pure function with multiple edge cases

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolveGitLabContext } from '../../../src/engine/checks/common/evidence-links.js';
import { createEvaluationContext, createServiceIdentity } from '../../helpers/factories.js';
import type { GitData } from '../../../src/engine/collectors/git/types.js';

function createGitData(overrides: Partial<GitData['metadata']> = {}): GitData {
  return {
    files: [],
    metadata: {
      defaultBranch: overrides.defaultBranch ?? 'master',
      lastCommitSha: overrides.lastCommitSha ?? '',
      lastCommitDate: overrides.lastCommitDate ?? '',
    },
  };
}

describe('resolveGitLabContext', () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
    process.env.GITLAB_URL = 'https://gitlab.example.com';
  });

  afterEach(() => {
    process.env = ORIGINAL_ENV;
  });

  it('returns correct branch from git context', () => {
    const ctx = createEvaluationContext(
      { git: createGitData({ defaultBranch: 'master' }) },
      {},
      createServiceIdentity({ serviceMetadata: { projectPath: 'Domain/my-service' } }),
    );

    const result = resolveGitLabContext(ctx);

    expect(result).toEqual({
      gitlabUrl: 'https://gitlab.example.com',
      projectPath: 'Domain/my-service',
      branch: 'master',
    });
  });

  it('uses branch from git context when available (not hardcoded)', () => {
    const ctx = createEvaluationContext(
      { git: createGitData({ defaultBranch: 'develop' }) },
      {},
      createServiceIdentity({ serviceMetadata: { projectPath: 'Domain/my-service' } }),
    );

    const result = resolveGitLabContext(ctx);

    expect(result?.branch).toBe('develop');
  });

  it('falls back to master when git context is unavailable', () => {
    const ctx = createEvaluationContext(
      {},
      {},
      createServiceIdentity({ serviceMetadata: { projectPath: 'Domain/my-service' } }),
    );

    const result = resolveGitLabContext(ctx);

    expect(result?.branch).toBe('master');
  });

  it('returns null when GITLAB_URL env var is missing', () => {
    delete process.env.GITLAB_URL;

    const ctx = createEvaluationContext(
      { git: createGitData() },
      {},
      createServiceIdentity({ serviceMetadata: { projectPath: 'Domain/my-service' } }),
    );

    const result = resolveGitLabContext(ctx);

    expect(result).toBeNull();
  });

  it('returns null when projectPath is missing from service metadata', () => {
    const ctx = createEvaluationContext(
      { git: createGitData() },
      {},
      createServiceIdentity({ serviceMetadata: undefined }),
    );

    const result = resolveGitLabContext(ctx);

    expect(result).toBeNull();
  });

  it('strips trailing slash from GITLAB_URL', () => {
    process.env.GITLAB_URL = 'https://gitlab.example.com/';

    const ctx = createEvaluationContext(
      { git: createGitData() },
      {},
      createServiceIdentity({ serviceMetadata: { projectPath: 'Domain/my-service' } }),
    );

    const result = resolveGitLabContext(ctx);

    expect(result?.gitlabUrl).toBe('https://gitlab.example.com');
  });
});
