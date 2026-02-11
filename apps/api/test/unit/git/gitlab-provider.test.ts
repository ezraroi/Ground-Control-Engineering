// apps/api/test/unit/git/gitlab-provider.test.ts
// Unit tests for GitLab provider - canHandle URL matching

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GitLabProvider } from '../../../src/engine/collectors/git/providers/gitlab/gitlab-provider.js';

// Mock the GitLabClient to avoid actual API calls
vi.mock('../../../src/engine/collectors/git/providers/gitlab/gitlab-client.js', async () => {
  const actual = await vi.importActual('../../../src/engine/collectors/git/providers/gitlab/gitlab-client.js');
  return {
    ...actual,
    GitLabClient: vi.fn().mockImplementation(function () {
      return {
        getHost: vi.fn().mockReturnValue('https://gitlab.mycompany.com'),
        listRepositoryTree: vi.fn(),
        getProject: vi.fn(),
        getLatestCommit: vi.fn(),
      };
    }),
  };
});

describe('GitLabProvider', () => {
  describe('canHandle', () => {
    let provider: GitLabProvider;

    beforeEach(() => {
      provider = new GitLabProvider({
        url: 'https://gitlab.mycompany.com',
        token: 'test-token',
      });
    });

    describe('HTTPS URLs', () => {
      it('returns true for matching GitLab host', () => {
        expect(provider.canHandle('https://gitlab.mycompany.com/group/project')).toBe(true);
      });

      it('returns true for matching host with .git suffix', () => {
        expect(provider.canHandle('https://gitlab.mycompany.com/group/project.git')).toBe(true);
      });

      it('returns true for nested groups', () => {
        expect(provider.canHandle('https://gitlab.mycompany.com/org/team/project')).toBe(true);
      });

      it('returns false for different GitLab instance', () => {
        expect(provider.canHandle('https://gitlab.other.com/group/project')).toBe(false);
      });

      it('returns false for GitHub URL', () => {
        expect(provider.canHandle('https://github.com/org/repo')).toBe(false);
      });

      it('returns false for Bitbucket URL', () => {
        expect(provider.canHandle('https://bitbucket.org/team/repo')).toBe(false);
      });

      it('handles case-insensitive hostname matching', () => {
        expect(provider.canHandle('https://GITLAB.MYCOMPANY.COM/group/project')).toBe(true);
      });
    });

    describe('SSH URLs', () => {
      it('returns true for matching GitLab host SSH URL', () => {
        expect(provider.canHandle('git@gitlab.mycompany.com:group/project.git')).toBe(true);
      });

      it('returns false for different host SSH URL', () => {
        expect(provider.canHandle('git@gitlab.other.com:group/project.git')).toBe(false);
      });

      it('returns false for GitHub SSH URL', () => {
        expect(provider.canHandle('git@github.com:org/repo.git')).toBe(false);
      });
    });

    describe('edge cases', () => {
      it('returns false for invalid URL', () => {
        expect(provider.canHandle('not-a-url')).toBe(false);
      });

      it('returns false for empty string', () => {
        expect(provider.canHandle('')).toBe(false);
      });

      it('returns false for malformed SSH URL', () => {
        expect(provider.canHandle('git@gitlab.mycompany.com')).toBe(false);
      });
    });
  });

  describe('provider identity', () => {
    it('has correct id', () => {
      const provider = new GitLabProvider({
        url: 'https://gitlab.example.com',
        token: 'test',
      });
      expect(provider.id).toBe('gitlab');
    });

    it('has correct name', () => {
      const provider = new GitLabProvider({
        url: 'https://gitlab.example.com',
        token: 'test',
      });
      expect(provider.name).toBe('GitLab');
    });
  });
});
