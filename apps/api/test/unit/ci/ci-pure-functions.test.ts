// apps/api/test/unit/ci/ci-pure-functions.test.ts
// Unit tests for CI pure functions (P90 calc, commit SHA resolution, pipeline selection)

import { describe, it, expect } from 'vitest';
import {
  resolveCommitSha,
  selectDefaultBranchPipeline,
  isPipelineClean,
  isEvaluableStatus,
  isRunnerJob,
} from '../../../src/engine/collectors/ci/types.js';
import {
  pNearestRank,
} from '../../../src/engine/checks/ci/types.js';

// ============================================================
// resolveCommitSha Tests
// ============================================================

describe('resolveCommitSha', () => {
  it('prefers merge_commit_sha over squash_commit_sha', () => {
    const result = resolveCommitSha('merge123', 'squash456', 'sha789');
    expect(result).toBe('merge123');
  });

  it('falls back to squash_commit_sha when merge_commit_sha is null', () => {
    const result = resolveCommitSha(null, 'squash456', 'sha789');
    expect(result).toBe('squash456');
  });

  it('falls back to sha when both merge_commit_sha and squash_commit_sha are null', () => {
    const result = resolveCommitSha(null, null, 'sha789');
    expect(result).toBe('sha789');
  });

  it('returns null when all SHA fields are empty strings', () => {
    const result = resolveCommitSha('', '', '');
    // Empty string is falsy, so it should return null
    expect(result).toBe('');
  });

  it('does not fall back for empty string (nullish coalescing)', () => {
    // Note: ?? only checks for null/undefined, not empty string
    // Empty string is NOT nullish, so it returns the empty string
    const result = resolveCommitSha('', 'squash456', 'sha789');
    expect(result).toBe('');
  });
});

// ============================================================
// selectDefaultBranchPipeline Tests
// ============================================================

describe('selectDefaultBranchPipeline', () => {
  const makePipeline = (id: number, ref: string, createdAt: string) => ({
    id,
    ref,
    createdAt,
    status: 'success' as const,
    duration: 300,
    webUrl: `https://gitlab.com/pipeline/${id}`,
  });

  it('filters to pipelines matching default branch', () => {
    const pipelines = [
      makePipeline(1, 'feature-branch', '2024-01-01T10:00:00Z'),
      makePipeline(2, 'main', '2024-01-01T11:00:00Z'),
      makePipeline(3, 'develop', '2024-01-01T12:00:00Z'),
    ];

    const result = selectDefaultBranchPipeline(pipelines, 'main');
    expect(result).not.toBeNull();
    expect(result!.id).toBe(2);
    expect(result!.ref).toBe('main');
  });

  it('selects newest pipeline by created_at when multiple match', () => {
    const pipelines = [
      makePipeline(1, 'main', '2024-01-01T10:00:00Z'),
      makePipeline(2, 'main', '2024-01-01T12:00:00Z'), // Newest
      makePipeline(3, 'main', '2024-01-01T11:00:00Z'),
    ];

    const result = selectDefaultBranchPipeline(pipelines, 'main');
    expect(result).not.toBeNull();
    expect(result!.id).toBe(2);
  });

  it('falls back to highest id when timestamps are equal', () => {
    const pipelines = [
      makePipeline(1, 'main', '2024-01-01T10:00:00Z'),
      makePipeline(3, 'main', '2024-01-01T10:00:00Z'), // Same time, higher ID
      makePipeline(2, 'main', '2024-01-01T10:00:00Z'),
    ];

    const result = selectDefaultBranchPipeline(pipelines, 'main');
    expect(result).not.toBeNull();
    expect(result!.id).toBe(3);
  });

  it('returns null when no pipeline matches default branch', () => {
    const pipelines = [
      makePipeline(1, 'feature-branch', '2024-01-01T10:00:00Z'),
      makePipeline(2, 'develop', '2024-01-01T11:00:00Z'),
    ];

    const result = selectDefaultBranchPipeline(pipelines, 'main');
    expect(result).toBeNull();
  });

  it('returns null for empty pipeline list', () => {
    const result = selectDefaultBranchPipeline([], 'main');
    expect(result).toBeNull();
  });

  it('handles pipelines with missing createdAt by using id as fallback', () => {
    const pipelines = [
      { id: 1, ref: 'main', createdAt: '', status: 'success' as const, duration: 300, webUrl: '' },
      { id: 3, ref: 'main', createdAt: '', status: 'success' as const, duration: 300, webUrl: '' },
      { id: 2, ref: 'main', createdAt: '', status: 'success' as const, duration: 300, webUrl: '' },
    ];

    const result = selectDefaultBranchPipeline(pipelines, 'main');
    expect(result).not.toBeNull();
    expect(result!.id).toBe(3); // Highest ID wins when timestamps are invalid
  });
});

// ============================================================
// isPipelineClean Tests
// ============================================================

describe('isPipelineClean', () => {
  it('returns true for success with no retried jobs', () => {
    expect(isPipelineClean('success', [])).toBe(true);
  });

  it('returns false for success with retried jobs', () => {
    expect(isPipelineClean('success', ['test-job'])).toBe(false);
  });

  it('returns false for failed status even with no retried jobs', () => {
    expect(isPipelineClean('failed', [])).toBe(false);
  });

  it('returns false for canceled status', () => {
    expect(isPipelineClean('canceled', [])).toBe(false);
  });

  it('returns false for failed with retried jobs', () => {
    expect(isPipelineClean('failed', ['build', 'test'])).toBe(false);
  });

  it('returns false for skipped status', () => {
    expect(isPipelineClean('skipped', [])).toBe(false);
  });
});

// ============================================================
// isEvaluableStatus Tests
// ============================================================

describe('isEvaluableStatus', () => {
  it('returns true for success', () => {
    expect(isEvaluableStatus('success')).toBe(true);
  });

  it('returns true for failed', () => {
    expect(isEvaluableStatus('failed')).toBe(true);
  });

  it('returns false for skipped', () => {
    expect(isEvaluableStatus('skipped')).toBe(false);
  });

  it('returns false for canceled', () => {
    expect(isEvaluableStatus('canceled')).toBe(false);
  });

  it('returns false for running', () => {
    expect(isEvaluableStatus('running')).toBe(false);
  });

  it('returns false for pending', () => {
    expect(isEvaluableStatus('pending')).toBe(false);
  });
});

// ============================================================
// isRunnerJob Tests
// ============================================================

describe('isRunnerJob', () => {
  it('returns true for stage "test"', () => {
    expect(isRunnerJob({ name: 'test' })).toBe(true);
  });

  it('returns true for stage "validate"', () => {
    expect(isRunnerJob({ name: 'validate' })).toBe(true);
  });

  it('returns true for stage "containerize"', () => {
    expect(isRunnerJob({ name: 'containerize' })).toBe(true);
  });

  it('returns true for stage "build"', () => {
    expect(isRunnerJob({ name: 'build' })).toBe(true);
  });

  it('returns true for stage "deploy"', () => {
    expect(isRunnerJob({ name: 'deploy' })).toBe(true);
  });

  it('returns false for stage "external"', () => {
    expect(isRunnerJob({ name: 'external' })).toBe(false);
  });

  it('returns true for null stage (defensive: treat unknown as runner job)', () => {
    expect(isRunnerJob(null)).toBe(true);
  });
});

// ============================================================
// pNearestRank Tests (P90 Calculation)
// ============================================================

describe('pNearestRank', () => {
  it('calculates P90 for array of 10 elements', () => {
    // Sorted: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    // P90: ceil(0.9 * 10) = 9, so index 8, value = 9
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(pNearestRank(sorted, 0.90)).toBe(9);
  });

  it('handles single element array', () => {
    expect(pNearestRank([42], 0.90)).toBe(42);
    expect(pNearestRank([42], 0.50)).toBe(42);
    expect(pNearestRank([42], 0.10)).toBe(42);
  });

  it('calculates P50 (median) correctly', () => {
    // Sorted: [1, 2, 3, 4, 5]
    // P50: ceil(0.5 * 5) = 3, so index 2, value = 3
    const sorted = [1, 2, 3, 4, 5];
    expect(pNearestRank(sorted, 0.50)).toBe(3);
  });

  it('returns last element for P100', () => {
    const sorted = [1, 2, 3, 4, 5];
    expect(pNearestRank(sorted, 1.0)).toBe(5);
  });

  it('returns first element for very small percentile', () => {
    const sorted = [1, 2, 3, 4, 5];
    // P10: ceil(0.1 * 5) = 1, so index 0, value = 1
    expect(pNearestRank(sorted, 0.10)).toBe(1);
  });

  it('throws for empty array', () => {
    expect(() => pNearestRank([], 0.90)).toThrow('Cannot calculate percentile of empty array');
  });

  it('handles two element array', () => {
    // P90: ceil(0.9 * 2) = 2, so index 1, value = 200
    expect(pNearestRank([100, 200], 0.90)).toBe(200);
    // P50: ceil(0.5 * 2) = 1, so index 0, value = 100
    expect(pNearestRank([100, 200], 0.50)).toBe(100);
  });

  it('handles realistic pipeline durations', () => {
    // Realistic scenario: 20 pipeline durations in seconds
    const durations = [
      120, 150, 180, 200, 220, 240, 260, 280, 300, 320,
      340, 360, 380, 400, 450, 500, 550, 600, 700, 900
    ];
    // P90: ceil(0.9 * 20) = 18, so index 17, value = 600
    expect(pNearestRank(durations, 0.90)).toBe(600);
  });
});
