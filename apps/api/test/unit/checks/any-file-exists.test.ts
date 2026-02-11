// apps/api/test/unit/checks/any-file-exists.test.ts
// Unit tests for AnyFileExistsCheck - "any of these files exist" validation
//
// TRUTH vs MEANING:
// - Check returns MeasurementResult with observedValue.matchedFiles
// - Status (PASS/FAIL) is computed by Enricher applying threshold from YAML
// - Tests verify measurement output, not judgment

import { describe, it, expect } from 'vitest';
import { AnyFileExistsCheck } from '../../../src/engine/checks/common/any-file-exists.js';
import type { EvaluationContext, ContextError } from '../../../src/domain/interfaces/context.js';
import type { ServiceIdentity } from '../../../src/domain/entities/service.js';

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

interface GitData {
  files: string[];
  metadata: { defaultBranch: string; lastCommitSha: string; lastCommitDate: string };
}

function createMockContext(
  files: string[] | undefined,
  errors: Record<string, ContextError> = {}
): EvaluationContext {
  const store = new Map<string, unknown>();
  if (files !== undefined) {
    store.set('git', { files, metadata: { defaultBranch: 'master', lastCommitSha: '', lastCommitDate: '' } } as GitData);
  }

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

// Helper to extract matchedFiles from result
function getMatchedFiles(result: { observedValue: unknown }): string[] {
  const observed = result.observedValue as { matchedFiles: string[] };
  return observed?.matchedFiles ?? [];
}

// ============================================================
// Check Properties
// ============================================================

describe('AnyFileExistsCheck', () => {
  describe('check properties', () => {
    it('has correct id', () => {
      expect(AnyFileExistsCheck.id).toBe('any_file_exists');
    });

    it('has correct name', () => {
      expect(AnyFileExistsCheck.name).toBe('Any File Exists Check');
    });

    it('has windowType STATIC', () => {
      expect(AnyFileExistsCheck.windowType).toBe('STATIC');
    });

    it('has valid schema with defaults', () => {
      const result = AnyFileExistsCheck.schema.safeParse({ paths: ['.cursor'] });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('git');
        expect(result.data.paths).toEqual(['.cursor']);
      }
    });

    it('schema rejects empty paths array', () => {
      const result = AnyFileExistsCheck.schema.safeParse({ paths: [] });
      expect(result.success).toBe(false);
    });

    it('schema accepts custom contextKey', () => {
      const result = AnyFileExistsCheck.schema.safeParse({
        paths: ['README.md'],
        contextKey: 'custom',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('custom');
      }
    });
  });

  // ============================================================
  // Measurement scenarios - files exist
  // Note: Check returns measurement, Enricher determines PASS/FAIL from threshold
  // ============================================================

  describe('PASS scenarios', () => {
    it('returns matchedFiles when first path exists (exact match)', () => {
      const context = createMockContext(['README.md', 'src/index.ts']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md', '.cursor'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result)).toContain('README.md');
    });

    it('returns matchedFiles when second path exists (first does not)', () => {
      const context = createMockContext(['.cursorrules', 'src/index.ts']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md', '.cursorrules'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result)).toContain('.cursorrules');
    });

    it('returns matchedFiles when directory pattern matches nested file', () => {
      const context = createMockContext(['.cursor/rules/test.md', 'src/index.ts']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['.cursor'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result)).toContain('.cursor/rules/test.md');
    });

    it('returns multiple matchedFiles when many files match', () => {
      const context = createMockContext([
        '.cursor/rules/base.md',
        '.cursor/rules/react.md',
        '.cursorrules',
      ]);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['.cursor', '.cursorrules'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const matched = getMatchedFiles(result);
      expect(matched.length).toBeGreaterThan(1);
    });

    it('matches case-insensitively', () => {
      const context = createMockContext(['README.MD', 'src/index.ts']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['readme.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result).length).toBeGreaterThan(0);
    });

    it('includes truncated displayValue when many files match', () => {
      const context = createMockContext([
        '.cursor/a.md',
        '.cursor/b.md',
        '.cursor/c.md',
        '.cursor/d.md',
        '.cursor/e.md',
      ]);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['.cursor'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toContain('...');
    });
  });

  // ============================================================
  // Measurement scenarios - no files exist
  // Note: Empty matchedFiles array means threshold will fail it
  // ============================================================

  describe('FAIL scenarios', () => {
    it('returns empty matchedFiles when no paths exist', () => {
      const context = createMockContext(['src/index.ts', 'package.json']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md', '.cursor', '.cursorrules'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result)).toEqual([]);
      expect(result.displayValue).toBe('Not found');
    });

    it('returns empty matchedFiles with empty files list', () => {
      const context = createMockContext([]);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result)).toEqual([]);
    });

    it('returns displayValue Not found when no match', () => {
      const context = createMockContext(['other-file.txt']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['.cursor', 'AGENTS.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('Not found');
    });
  });

  // ============================================================
  // Error scenarios - context not available
  // ============================================================

  describe('ERROR (COLLECTOR_FAILED) scenarios', () => {
    it('returns error when context not available', () => {
      const context = createMockContext(undefined);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('COLLECTOR_FAILED');
      expect(result.error?.missingContextKey).toBe('git');
    });

    it('uses error message from context._errors', () => {
      const context = createMockContext(undefined, {
        git: {
          kind: 'COLLECTOR_FAILED',
          message: 'GitLab API timeout',
        },
      });
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('COLLECTOR_FAILED');
      expect(result.error?.message).toBe('GitLab API timeout');
    });

    it('uses error kind from context._errors when NOT_APPLICABLE', () => {
      const context = createMockContext(undefined, {
        git: {
          kind: 'NOT_APPLICABLE',
          message: 'Service has no repository URL',
        },
      });
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('NOT_APPLICABLE');
    });
  });

  // ============================================================
  // Custom contextKey
  // ============================================================

  describe('custom contextKey', () => {
    it('reads from custom context key', () => {
      const store = new Map<string, unknown>();
      store.set('custom-git', { files: ['README.md'] });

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

      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md'],
        contextKey: 'custom-git',
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result)).toContain('README.md');
    });

    it('returns error when custom context key not found', () => {
      const context = createMockContext(undefined);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md'],
        contextKey: 'nonexistent',
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.missingContextKey).toBe('nonexistent');
    });
  });

  // ============================================================
  // Edge Cases
  // ============================================================

  describe('edge cases', () => {
    it('handles deeply nested directory matches', () => {
      const context = createMockContext(['.github/copilot-instructions.md']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['.github'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result).length).toBeGreaterThan(0);
    });

    it('does not match partial file names', () => {
      const context = createMockContext(['README.md.bak']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['README.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result)).toEqual([]);
    });

    it('handles single path array', () => {
      const context = createMockContext(['AGENTS.md']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['AGENTS.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result)).toContain('AGENTS.md');
    });

    it('handles paths with special characters', () => {
      const context = createMockContext(['.github/copilot-instructions.md']);
      const params = AnyFileExistsCheck.schema.parse({
        paths: ['.github/copilot-instructions.md'],
      });

      const result = AnyFileExistsCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(getMatchedFiles(result).length).toBeGreaterThan(0);
    });
  });
});
