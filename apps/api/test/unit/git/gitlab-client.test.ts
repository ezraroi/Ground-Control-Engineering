// apps/api/test/unit/git/gitlab-client.test.ts
// Unit tests for GitLab client - URL parsing logic

import { describe, it, expect } from 'vitest';
import { parseProjectPath } from '../../../src/engine/collectors/git/providers/gitlab/gitlab-client.js';

describe('parseProjectPath', () => {
  describe('HTTPS URLs', () => {
    it('extracts path from simple HTTPS URL', () => {
      const result = parseProjectPath('https://gitlab.com/group/project');
      expect(result).toBe('group/project');
    });

    it('extracts path from HTTPS URL with .git suffix', () => {
      const result = parseProjectPath('https://gitlab.com/group/project.git');
      expect(result).toBe('group/project');
    });

    it('handles trailing slash', () => {
      const result = parseProjectPath('https://gitlab.com/group/project/');
      expect(result).toBe('group/project');
    });

    it('handles nested groups', () => {
      const result = parseProjectPath('https://gitlab.com/org/team/subteam/project');
      expect(result).toBe('org/team/subteam/project');
    });

    it('handles nested groups with .git suffix', () => {
      const result = parseProjectPath('https://gitlab.com/org/team/project.git');
      expect(result).toBe('org/team/project');
    });

    it('handles custom GitLab host', () => {
      const result = parseProjectPath('https://gitlab.mycompany.com/engineering/backend/api-service');
      expect(result).toBe('engineering/backend/api-service');
    });

    it('handles port in URL', () => {
      const result = parseProjectPath('https://gitlab.local:8080/group/project');
      expect(result).toBe('group/project');
    });
  });

  describe('SSH URLs', () => {
    it('extracts path from SSH URL', () => {
      const result = parseProjectPath('git@gitlab.com:group/project.git');
      expect(result).toBe('group/project');
    });

    it('extracts path from SSH URL without .git suffix', () => {
      const result = parseProjectPath('git@gitlab.com:group/project');
      expect(result).toBe('group/project');
    });

    it('handles nested groups in SSH URL', () => {
      const result = parseProjectPath('git@gitlab.com:org/team/project.git');
      expect(result).toBe('org/team/project');
    });

    it('handles custom GitLab host in SSH URL', () => {
      const result = parseProjectPath('git@gitlab.mycompany.com:engineering/backend/api.git');
      expect(result).toBe('engineering/backend/api');
    });
  });

  describe('error handling', () => {
    it('throws on invalid URL format', () => {
      expect(() => parseProjectPath('not-a-url')).toThrow('Invalid repository URL');
    });

    it('throws on empty HTTPS path', () => {
      expect(() => parseProjectPath('https://gitlab.com/')).toThrow('Could not extract project path');
    });

    it('throws on malformed SSH URL', () => {
      expect(() => parseProjectPath('git@gitlab.com')).toThrow('Invalid SSH repository URL');
    });
  });
});
