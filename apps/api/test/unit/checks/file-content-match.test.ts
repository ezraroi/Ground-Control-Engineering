// apps/api/test/unit/checks/file-content-match.test.ts
// Unit tests for FileContentMatchCheck - file content pattern matching validation

import { describe, it, expect } from 'vitest';
import { FileContentMatchCheck } from '../../../src/engine/checks/common/file-content-match.js';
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

interface ReadmeData {
  exists: boolean;
  content?: string;
}

interface GitData {
  files: string[];
  readme?: ReadmeData;
  metadata: { defaultBranch: string; lastCommitSha: string; lastCommitDate: string };
}

function createMockContext(
  readme: ReadmeData | undefined,
  errors: Record<string, ContextError> = {}
): EvaluationContext {
  const store = new Map<string, unknown>();
  if (readme !== undefined) {
    store.set('git', { files: ['README.md'], readme, metadata: { defaultBranch: 'master', lastCommitSha: '', lastCommitDate: '' } } as GitData);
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

// ============================================================
// Check Properties
// ============================================================

describe('FileContentMatchCheck', () => {
  describe('check properties', () => {
    it('has correct id', () => {
      expect(FileContentMatchCheck.id).toBe('file_content_match');
    });

    it('has correct name', () => {
      expect(FileContentMatchCheck.name).toBe('File Content Match Check');
    });

    it('has valid schema with defaults', () => {
      const result = FileContentMatchCheck.schema.safeParse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contextKey).toBe('git');
        expect(result.data.minMatches).toBe(1);
        expect(result.data.caseSensitive).toBe(false);
      }
    });

    it('schema rejects empty patterns array', () => {
      const result = FileContentMatchCheck.schema.safeParse({
        contentKey: 'readme',
        patterns: [],
      });
      expect(result.success).toBe(false);
    });

    it('schema accepts custom params', () => {
      const result = FileContentMatchCheck.schema.safeParse({
        contentKey: 'readme',
        patterns: ['## Role', '## Description'],
        minMatches: 2,
        caseSensitive: true,
        contextKey: 'custom',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.minMatches).toBe(2);
        expect(result.data.caseSensitive).toBe(true);
        expect(result.data.contextKey).toBe('custom');
      }
    });
  });

  // ============================================================
  // PASS Scenarios
  // ============================================================

  describe('PASS scenarios', () => {
    it('returns PASS when exact pattern found', () => {
      const readme = {
        exists: true,
        content: '# My Service\n\n## Role\n\nThis service handles payments.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('1/1 patterns');
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[] };
      expect(observed.matchedPatterns).toContain('## Role');
    });

    it('returns PASS when pattern found case-insensitively (default)', () => {
      const readme = {
        exists: true,
        content: '# My Service\n\n## ROLE\n\nThis service handles payments.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('returns PASS when one of multiple patterns found (minMatches=1)', () => {
      const readme = {
        exists: true,
        content: '# My Service\n\n## Description\n\nHandles payments.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role', '## Description', '## Responsibility'],
        minMatches: 1,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      expect(result.displayValue).toBe('1/1 patterns');
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[] };
      expect(observed.matchedPatterns).toContain('## Description');
    });

    it('returns PASS when multiple patterns found meeting minMatches', () => {
      const readme = {
        exists: true,
        content: '# Service\n\n## Role\n\nPayments\n\n## Description\n\nHandles payments.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role', '## Description', '## Responsibility'],
        minMatches: 2,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[] };
      expect(observed.matchCount).toBe(2);
      expect(observed.matchedPatterns).toContain('## Role');
      expect(observed.matchedPatterns).toContain('## Description');
    });

    it('returns PASS with all patterns matched', () => {
      const readme = {
        exists: true,
        content: '## Role\nPay\n## Description\nDesc\n## Responsibility\nResp',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role', '## Description', '## Responsibility'],
        minMatches: 3,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('includes observedValue with match details on PASS', () => {
      const readme = {
        exists: true,
        content: '## Role\n\n## Purpose\n',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role', '## Purpose'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[]; missingPatterns: string[]; required: number };
      expect(observed.matchCount).toBe(2);
      expect(observed.matchedPatterns).toEqual(['## Role', '## Purpose']);
      expect(observed.required).toBe(1);
    });
  });

  // ============================================================
  // FAIL Scenarios
  // ============================================================

  describe('FAIL scenarios', () => {
    it('returns FAIL when pattern not found', () => {
      const readme = {
        exists: true,
        content: '# My Service\n\nJust some text without structure.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[] };
      expect(observed.matchCount).toBe(0);
      expect(result.displayValue).toBe('0/1 patterns');
    });

    it('returns FAIL when not enough patterns match minMatches', () => {
      const readme = {
        exists: true,
        content: '# Service\n\n## Role\n\nPayments only.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role', '## Description', '## Responsibility'],
        minMatches: 2,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[] };
      expect(observed.matchCount).toBe(1);
      expect(result.displayValue).toContain('1/2');
    });

    it('returns FAIL when file does not exist', () => {
      const readme = { exists: false };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { exists: boolean; matchCount: number };
      expect(observed.exists).toBe(false);
      expect(observed.matchCount).toBe(0);
      expect(result.displayValue).toBe('File not found');
    });

    it('returns FAIL when case-sensitive and wrong case', () => {
      const readme = {
        exists: true,
        content: '## ROLE\n\nUppercase heading',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
        caseSensitive: true,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[] };
      expect(observed.matchCount).toBe(0);
    });

    it('includes missing patterns in FAIL message', () => {
      const readme = {
        exists: true,
        content: '## Role\n\nOnly role section.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role', '## Description'],
        minMatches: 2,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[]; missingPatterns: string[] };
      expect(observed.matchCount).toBe(1);
      expect(result.displayValue).toBe('1/2 patterns');
      expect(observed.missingPatterns).toContain('## Description');
    });
  });

  // ============================================================
  // ERROR Scenarios
  // ============================================================

  describe('ERROR scenarios', () => {
    it('returns ERROR when context not available', () => {
      const store = new Map<string, unknown>();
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

      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.kind).toBe('COLLECTOR_FAILED');
      expect(result.error?.missingContextKey).toBe('git');
    });

    it('returns ERROR when contentKey not found in context', () => {
      const store = new Map<string, unknown>();
      store.set('git', { files: ['README.md'] }); // No readme field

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

      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.message).toContain('readme');
      expect(result.error?.message).toContain('not found');
    });

    it('returns ERROR when file exists but content not fetched', () => {
      const readme = { exists: true }; // No content field
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.message).toContain('content could not be fetched');
    });

    it('uses error from context._errors when available', () => {
      const store = new Map<string, unknown>();
      const context: EvaluationContext = {
        service: createMockService(),
        timestamp: new Date(),
        _errors: {
          git: {
            kind: 'COLLECTOR_FAILED',
            message: 'GitLab API timeout',
          },
        },
        get<T>(key: string): T | undefined {
          return store.get(key) as T | undefined;
        },
        has(key: string): boolean {
          return store.has(key);
        },
      };

      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeDefined();
      expect(result.error?.message).toBe('GitLab API timeout');
    });
  });

  // ============================================================
  // Case Sensitivity
  // ============================================================

  describe('case sensitivity', () => {
    const readmeWithMixedCase = {
      exists: true,
      content: '## ROLE\n\n## description\n\n## Responsibility',
    };

    it('matches case-insensitively by default', () => {
      const context = createMockContext(readmeWithMixedCase);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role', '## Description', '## responsibility'],
        minMatches: 3,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('respects case when caseSensitive=true', () => {
      const context = createMockContext(readmeWithMixedCase);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'], // Exact case, but content has ## ROLE
        caseSensitive: true,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[] };
      expect(observed.matchCount).toBe(0);
    });

    it('case-sensitive finds exact matches', () => {
      const context = createMockContext(readmeWithMixedCase);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## ROLE'], // Exact match
        caseSensitive: true,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });
  });

  // ============================================================
  // Edge Cases
  // ============================================================

  describe('edge cases', () => {
    it('handles empty content', () => {
      const readme = { exists: true, content: '' };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
      const observed = result.observedValue as { matchCount: number; matchedPatterns: string[] };
      expect(observed.matchCount).toBe(0);
    });

    it('handles patterns with special regex characters', () => {
      const readme = {
        exists: true,
        content: '## Role (Optional)\n\nSome content.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role (Optional)'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('handles patterns at start of content', () => {
      const readme = {
        exists: true,
        content: '## Role\n\nFirst section.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('handles patterns at end of content', () => {
      const readme = {
        exists: true,
        content: '# Title\n\n## Role',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role'],
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('handles multiline content correctly', () => {
      const readme = {
        exists: true,
        content: `# My Service

## Role

This service handles payment processing.

## Description

A microservice for payment operations.

## Responsibility

- Process payments
- Handle refunds
`,
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Role', '## Description', '## Responsibility'],
        minMatches: 3,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });

    it('handles single pattern with minMatches=1', () => {
      const readme = {
        exists: true,
        content: '## Overview\n\nService overview.',
      };
      const context = createMockContext(readme);
      const params = FileContentMatchCheck.schema.parse({
        contentKey: 'readme',
        patterns: ['## Overview'],
        minMatches: 1,
      });

      const result = FileContentMatchCheck.run(context, params);

      expect(result.error).toBeUndefined();
    });
  });
});
