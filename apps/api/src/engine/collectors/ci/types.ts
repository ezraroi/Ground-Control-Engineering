// apps/api/src/engine/collectors/ci/types.ts
// CI/CD collector types for pipeline performance and stability metrics

// ============================================================
// Collector Configuration
// ============================================================

/**
 * CI collector configuration
 */
export interface CiCollectorConfig {
  /** Number of recent merges to evaluate (event window size) */
  windowSize?: number;
  /** Default branch name (fallback if not detected from project) */
  defaultBranch?: string;
}

// ============================================================
// Pipeline Data (Reality)
// ============================================================

/**
 * Pipeline status from GitLab
 * We only care about terminal statuses for evaluation
 */
export type PipelineStatus = 'success' | 'failed';

/**
 * Pipeline information for a merge event
 */
export interface MergePipeline {
  /** GitLab pipeline ID */
  id: number;
  /** Branch reference (should equal default branch) */
  ref: string;
  /** Pipeline status */
  status: PipelineStatus;
  /** Pipeline duration in seconds (V1: consistent pipeline.duration) */
  durationSeconds: number;
  /** GitLab pipeline web URL */
  webUrl: string;
  /** Clean run: success AND no retried jobs */
  isClean: boolean;
  /** Names of jobs that were retried (indicates flakiness) */
  flakyJobs: string[];
}

// ============================================================
// Merge Event (Intent + Reality)
// ============================================================

/**
 * A merge event represents a merged MR with its resolved pipeline
 * 
 * Design note: Named MergeEvent (not ReleaseEvent) because we treat
 * all merges equally - code changes and deploy config changes alike.
 */
export interface MergeEvent {
  // Identity (Intent)
  /** GitLab MR ID (global) */
  mrId: number;
  /** GitLab MR IID (project-scoped) */
  mrIid: number;
  /** MR title */
  title: string;
  /** Merge timestamp (ISO) */
  mergedAt: string;
  /** Author username (merge_user.username) */
  author: string;

  // Reality (Pipeline on default branch for the merged commit)
  /** Pipeline that ran for this merge */
  pipeline: MergePipeline;
}

// ============================================================
// HTTP Evidence Context (re-export from shared module)
// ============================================================

// Import shared HTTP evidence types
import type { 
  HttpEvidenceContext as HttpContext, 
  AggregatedHttpEvidenceContext as AggregatedHttpContext 
} from '../../checks/common/http-evidence.js';

// Re-export with collector-specific names for backward compatibility
export type { HttpContext, AggregatedHttpContext };

// ============================================================
// CI Data (Collector Output)
// ============================================================

/**
 * Complete CI data from the CiCollector
 * This is what checks consume from context
 */
export interface CiData {
  /** Source identifier */
  source: 'gitlab_native';
  /** Default branch name (e.g., 'main', 'master') */
  defaultBranch: string;
  /** Evaluable window size (how many merges with real pipeline results) */
  windowSize: number;
  /** Resolved merge events (after filtering to those with pipelines) */
  mergeEvents: MergeEvent[];
  /** Collection timestamp (ISO) */
  collectedAt: string;
  /**
   * HTTP context from upstream GitLab API calls (for evidence/debugging)
   * Contains status codes and latencies from GitLab API requests
   */
  _httpContext?: AggregatedHttpContext;
}

// ============================================================
// Pure Functions for Pipeline Resolution (Testable)
// ============================================================

/**
 * Resolve the commit SHA from an MR
 * 
 * Merge strategies differ (merge commit vs squash vs fast-forward).
 * Use a safe fallback chain:
 * - merge_commit_sha: regular merge commit
 * - squash_commit_sha: squash merge
 * - sha: source branch HEAD (fast-forward or fallback)
 */
export function resolveCommitSha(
  mergeCommitSha: string | null,
  squashCommitSha: string | null,
  sha: string
): string | null {
  return mergeCommitSha ?? squashCommitSha ?? sha ?? null;
}

/**
 * Select the pipeline that ran on the default branch for a SHA
 * 
 * Multiple pipelines may exist for the same SHA. We select:
 * 1. Filter to pipelines where ref === defaultBranch
 * 2. Pick the newest by created_at (or highest id if timestamps unavailable)
 * 
 * Returns null if no matching pipeline found (non-real-time: skip this MR)
 */
export function selectDefaultBranchPipeline<T extends { ref: string; createdAt: string; id: number }>(
  pipelines: T[],
  defaultBranch: string
): T | null {
  const candidates = pipelines.filter(p => p.ref === defaultBranch);
  
  if (candidates.length === 0) {
    return null;
  }
  
  // Sort by created_at DESC, then by id DESC as tiebreaker
  const sorted = candidates.slice().sort((a, b) => {
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (ta !== tb) return tb - ta;
    return b.id - a.id;
  });
  
  return sorted[0];
}

/**
 * Whether a pipeline status represents an evaluable result.
 * Only success and failed pipelines produce CI evidence.
 * Skipped/canceled/running/pending pipelines are excluded — they
 * tell us nothing about stability.
 */
export function isEvaluableStatus(status: string): boolean {
  return status === 'success' || status === 'failed';
}

/**
 * Whether a job is a runner-executed job (not an external integration).
 * External-stage jobs (DaaS health checks, Wiz scanners, etc.) are pushed
 * into GitLab by external systems — they don't reflect team CI quality.
 * Null stage is treated as runner job (defensive: don't silently exclude).
 */
export function isRunnerJob(stage: { name: string } | null): boolean {
  return stage?.name !== 'external';
}

/**
 * Determine if a pipeline run was "clean" (no flakiness)
 * 
 * A clean run means:
 * - Pipeline status is 'success'
 * - No jobs were retried
 */
export function isPipelineClean(
  status: string,
  retriedJobNames: string[]
): boolean {
  return status === 'success' && retriedJobNames.length === 0;
}

// ============================================================
// Context Key (for ContextRegistry)
// ============================================================

/**
 * Context key for CI data in the evaluation context
 */
export const CI_CONTEXT_KEY = 'ci';
