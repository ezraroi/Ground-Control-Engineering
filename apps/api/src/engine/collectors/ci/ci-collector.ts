// apps/api/src/engine/collectors/ci/ci-collector.ts
// CI/CD collector - gathers pipeline performance and stability signals from GitLab

import type { ServiceIdentity } from '../../../domain/entities/service.js';
import type { Collector, CollectorResult } from '../../../domain/interfaces/collector.js';
import type {
  GitLabClient,
  GraphQLMergeRequestNode,
  GraphQLPipelineNode,
} from '../git/providers/gitlab/gitlab-client.js';
import { parseProjectPath, parseGitLabGID } from '../git/providers/gitlab/gitlab-client.js';
import type {
  CiData,
  MergeEvent,
  MergePipeline,
  CiCollectorConfig,
  PipelineStatus,
  HttpContext,
  AggregatedHttpContext,
} from './types.js';
import {
  CI_CONTEXT_KEY,
  resolveCommitSha,
  selectDefaultBranchPipeline,
  isPipelineClean,
  isEvaluableStatus,
  isRunnerJob,
} from './types.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('ci-collector');

// ============================================================
// HTTP Context Tracking (for Evidence V2)
// ============================================================

/**
 * HTTP call tracker for collecting HTTP context during CI data collection
 */
class HttpCallTracker {
  private readonly calls: Array<{ label: string } & HttpContext> = [];

  /**
   * Track an async operation that makes HTTP calls
   * Infers HTTP status from success/error
   */
  async track<T>(
    label: string,
    operation: () => Promise<T>,
    endpoint?: string
  ): Promise<T> {
    try {
      const result = await operation();
      
      this.calls.push({
        label,
        statusCode: 200,
        ...(endpoint && { url: endpoint }),
      });
      
      return result;
    } catch (error) {
      // Extract HTTP status from error if available
      const statusCode = 0; // GitLab client doesn't expose status codes currently
      const statusText = error instanceof Error ? error.message : 'Unknown error';
      
      this.calls.push({
        label,
        statusCode,
        statusText,
        ...(endpoint && { url: endpoint }),
      });
      
      throw error;
    }
  }

  /**
   * Get aggregated HTTP context from all tracked calls
   */
  getAggregatedContext(): AggregatedHttpContext {
    const allSuccessful = this.calls.every(c => c.statusCode >= 200 && c.statusCode < 300);
    
    return {
      calls: this.calls,
      allSuccessful,
    };
  }
}

/** Default window size (number of evaluable merges to include) */
const DEFAULT_WINDOW_SIZE = 10;

/** Over-fetch multiplier to ensure enough evaluable pipelines after filtering out skipped/canceled */
const FETCH_MULTIPLIER = 3;

/** Maximum concurrency for hydrating MRs (avoid rate limits) */
const HYDRATION_CONCURRENCY = 5;

/**
 * CiCollector - Collects CI/CD signals from GitLab
 * 
 * Strategy:
 * 1. Fetch last N merged MRs targeting the default branch
 * 2. For each MR, resolve the merge-result commit SHA
 * 3. Find the pipeline that ran on the default branch for that SHA
 * 4. Fetch pipeline jobs to detect retries (flakiness signal)
 * 
 * Non-real-time behavior:
 * If a merge is very recent and the pipeline is not yet discoverable,
 * we skip it and it will be picked up in a later scan.
 * 
 * Returns NOT_APPLICABLE when:
 * - Service has no repository URL
 * - GitLab client is not configured
 * 
 * Returns COLLECTOR_FAILED on:
 * - API errors
 * - Timeout
 */
export class CiCollector implements Collector<CiData> {
  readonly key = CI_CONTEXT_KEY;
  readonly name = 'CI/CD Pipeline Collector';

  private readonly windowSize: number;

  constructor(
    private readonly gitlabClient: GitLabClient,
    config?: CiCollectorConfig
  ) {
    this.windowSize = config?.windowSize ?? DEFAULT_WINDOW_SIZE;

    logger.debug(
      { windowSize: this.windowSize },
      'CiCollector initialized'
    );
  }

  async collect(service: ServiceIdentity): Promise<CollectorResult<CiData>> {
    // Check if service has a repository URL
    if (!service.repoUrl) {
      logger.debug(
        { serviceId: service.id },
        'Service has no repository URL - CI not applicable'
      );
      return {
        success: false,
        kind: 'NOT_APPLICABLE',
        message: 'Service has no repository URL configured',
      };
    }

    // Parse project path from repo URL
    let projectPath: string;
    try {
      projectPath = parseProjectPath(service.repoUrl);
    } catch (error) {
      logger.debug(
        { serviceId: service.id, repoUrl: service.repoUrl, error },
        'Failed to parse project path - CI not applicable'
      );
      return {
        success: false,
        kind: 'NOT_APPLICABLE',
        message: `Invalid repository URL: ${service.repoUrl}`,
      };
    }

    // Initialize HTTP call tracker for evidence
    const httpTracker = new HttpCallTracker();

    try {
      // ============================================================
      // GraphQL Query 1: Get project info + merged MRs (single call)
      // ============================================================
      const { defaultBranch, mergeRequests: graphqlMRs } = await httpTracker.track(
        'graphql_getCIData',
        () => this.gitlabClient.getCIDataGraphQL(projectPath, this.windowSize * FETCH_MULTIPLIER),
        `/api/graphql`
      );

      logger.debug(
        { serviceId: service.id, projectPath, defaultBranch, mrCount: graphqlMRs.length },
        'Collecting CI data via GraphQL'
      );

      // Resolve commit SHAs for all MRs (mergeCommitSha ?? diffHeadSha)
      const mrShaMap = new Map<string, GraphQLMergeRequestNode[]>();
      for (const mr of graphqlMRs) {
        const sha = mr.mergeCommitSha ?? mr.diffHeadSha;
        if (sha) {
          const existing = mrShaMap.get(sha) ?? [];
          existing.push(mr);
          mrShaMap.set(sha, existing);
        }
      }

      const uniqueShas = Array.from(mrShaMap.keys());

      // ============================================================
      // GraphQL Query 2: Batch fetch pipelines for all SHAs (single call)
      // ============================================================
      const pipelinesBySha = await httpTracker.track(
        'graphql_getPipelinesBatch',
        () => this.gitlabClient.getPipelinesByShasBatchGraphQL(projectPath, uniqueShas),
        `/api/graphql`
      );

      logger.debug(
        { serviceId: service.id, uniqueShas: uniqueShas.length },
        'Fetched pipelines batch via GraphQL'
      );

      // ============================================================
      // Transform GraphQL data to MergeEvent format
      // ============================================================
      const mergeEvents = this.transformGraphQLToMergeEvents(
        graphqlMRs,
        pipelinesBySha,
        defaultBranch
      );

      // Sort by mergedAt DESC (newest first) and take the evaluable window
      mergeEvents.sort((a, b) =>
        new Date(b.mergedAt).getTime() - new Date(a.mergedAt).getTime()
      );
      const evaluableEvents = mergeEvents.slice(0, this.windowSize);

      const data: CiData = {
        source: 'gitlab_native',
        defaultBranch,
        windowSize: this.windowSize,
        mergeEvents: evaluableEvents,
        collectedAt: new Date().toISOString(),
        _httpContext: httpTracker.getAggregatedContext(),
      };

      logger.info(
        {
          serviceId: service.id,
          totalMRs: graphqlMRs.length,
          evaluableEvents: mergeEvents.length,
          windowedEvents: evaluableEvents.length,
          cleanEvents: evaluableEvents.filter(e => e.pipeline.isClean).length,
          apiCalls: 2,
        },
        'CI data collected successfully via GraphQL'
      );

      return { success: true, data };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error(
        { err: error, serviceId: service.id, repoUrl: service.repoUrl },
        'CI collection failed'
      );

      return {
        success: false,
        kind: 'COLLECTOR_FAILED',
        message: `CI collection failed: ${message}`,
      };
    }
  }

  /**
   * Transform GraphQL data to MergeEvent[] format
   *
   * This method:
   * 1. Maps each MR to its resolved commit SHA
   * 2. Selects the default branch pipeline for each SHA
   * 3. Extracts flaky jobs and computes isClean
   * 4. Preserves exact same output format as REST implementation
   */
  private transformGraphQLToMergeEvents(
    mrs: GraphQLMergeRequestNode[],
    pipelinesBySha: Map<string, GraphQLPipelineNode[]>,
    defaultBranch: string
  ): MergeEvent[] {
    const results: MergeEvent[] = [];

    for (const mr of mrs) {
      // Resolve commit SHA (same logic as resolveCommitSha but for GraphQL)
      const commitSha = mr.mergeCommitSha ?? mr.diffHeadSha;

      if (!commitSha) {
        logger.debug(
          { mrIid: mr.iid },
          'MR has no resolvable commit SHA - skipping'
        );
        continue;
      }

      // Get pipelines for this SHA
      const pipelines = pipelinesBySha.get(commitSha) ?? [];

      // Transform GraphQL pipelines to format expected by selectDefaultBranchPipeline
      const pipelinesForSelection = pipelines.map(p => ({
        id: parseGitLabGID(p.id),
        ref: p.ref,
        createdAt: p.createdAt,
        status: p.status.toLowerCase(),
        duration: p.duration ?? 0,
        webUrl: '', // Not needed for selection
      }));

      // Select pipeline on default branch (same logic as before)
      const selectedPipeline = selectDefaultBranchPipeline(pipelinesForSelection, defaultBranch);

      if (!selectedPipeline) {
        logger.debug(
          { mrIid: mr.iid, commitSha, defaultBranch, pipelineCount: pipelines.length },
          'No default-branch pipeline found for MR - skipping'
        );
        continue;
      }

      // Only process evaluable statuses (success/failed); skip skipped/canceled/running/pending
      if (!isEvaluableStatus(selectedPipeline.status)) {
        logger.debug(
          { mrIid: mr.iid, pipelineId: selectedPipeline.id, status: selectedPipeline.status },
          'Pipeline not evaluable (skipped/canceled/in-progress) - excluding from window'
        );
        continue;
      }

      // Get original GraphQL pipeline to extract jobs
      const originalPipeline = pipelines.find(
        p => parseGitLabGID(p.id) === selectedPipeline.id
      );

      if (!originalPipeline) {
        continue;
      }

      // Extract flaky jobs: retried runner-executed jobs only (external-stage jobs excluded)
      const retriedJobs = originalPipeline.jobs.nodes.filter(
        j => j.retried && isRunnerJob(j.stage)
      );
      const flakyJobNames = Array.from(new Set(retriedJobs.map(j => j.name)));

      // Determine if pipeline was clean
      const isClean = isPipelineClean(selectedPipeline.status, flakyJobNames);

      const pipeline: MergePipeline = {
        id: selectedPipeline.id,
        ref: originalPipeline.ref,
        status: selectedPipeline.status as PipelineStatus,
        durationSeconds: originalPipeline.duration ?? 0,
        webUrl: `${this.gitlabClient.getHost()}${originalPipeline.path}`,
        isClean,
        flakyJobs: flakyJobNames,
      };

      results.push({
        mrId: parseInt(mr.iid, 10), // GraphQL returns iid as string
        mrIid: parseInt(mr.iid, 10),
        title: mr.title,
        mergedAt: mr.mergedAt,
        author: mr.mergeUser?.username ?? 'unknown',
        pipeline,
      });
    }

    return results;
  }

  // ============================================================
  // REST API Methods (Legacy - kept for rollback capability)
  // These methods are NOT used by the current GraphQL implementation
  // but are retained in case we need to revert to REST API calls.
  // ============================================================

  /**
   * @deprecated Replaced by GraphQL batch approach. Kept for rollback.
   * Hydrate MRs with pipeline data using REST API
   * Uses bounded concurrency to avoid rate limits
   */
  private async hydrateMergeRequests(
    projectPath: string,
    defaultBranch: string,
    mrs: Array<{
      id: number;
      iid: number;
      title: string;
      mergedAt: string;
      mergeCommitSha: string | null;
      squashCommitSha: string | null;
      sha: string;
      mergeUser: { username: string } | null;
    }>
  ): Promise<MergeEvent[]> {
    const results: MergeEvent[] = [];
    
    // Process in batches for bounded concurrency
    for (let i = 0; i < mrs.length; i += HYDRATION_CONCURRENCY) {
      const batch = mrs.slice(i, i + HYDRATION_CONCURRENCY);
      
      const batchResults = await Promise.all(
        batch.map(mr => this.hydrateSingleMR(projectPath, defaultBranch, mr))
      );
      
      // Filter out nulls (MRs without resolvable pipelines)
      for (const result of batchResults) {
        if (result !== null) {
          results.push(result);
        }
      }
    }
    
    return results;
  }

  /**
   * Hydrate a single MR with its pipeline data
   * Returns null if pipeline cannot be resolved (non-real-time behavior)
   */
  private async hydrateSingleMR(
    projectPath: string,
    defaultBranch: string,
    mr: {
      id: number;
      iid: number;
      title: string;
      mergedAt: string;
      mergeCommitSha: string | null;
      squashCommitSha: string | null;
      sha: string;
      mergeUser: { username: string } | null;
    }
  ): Promise<MergeEvent | null> {
    // Resolve commit SHA using fallback chain
    const commitSha = resolveCommitSha(
      mr.mergeCommitSha,
      mr.squashCommitSha,
      mr.sha
    );

    if (!commitSha) {
      logger.debug(
        { mrIid: mr.iid, projectPath },
        'MR has no resolvable commit SHA - skipping'
      );
      return null;
    }

    // Find pipelines for this SHA
    const pipelines = await this.gitlabClient.getPipelinesBySha(projectPath, commitSha);

    // Select the pipeline that ran on the default branch
    const selectedPipeline = selectDefaultBranchPipeline(pipelines, defaultBranch);

    if (!selectedPipeline) {
      // Non-real-time: pipeline may not be visible yet, skip for now
      logger.debug(
        { mrIid: mr.iid, commitSha, defaultBranch, pipelineCount: pipelines.length },
        'No default-branch pipeline found for MR - skipping (will retry next scan)'
      );
      return null;
    }

    // Only process evaluable pipeline statuses (success/failed)
    if (!isEvaluableStatus(selectedPipeline.status)) {
      logger.debug(
        { mrIid: mr.iid, pipelineId: selectedPipeline.id, status: selectedPipeline.status },
        'Pipeline not evaluable (skipped/canceled/in-progress) - excluding from window'
      );
      return null;
    }

    // Fetch pipeline details to get duration (list API doesn't include it)
    const pipelineDetails = await this.gitlabClient.getPipeline(projectPath, selectedPipeline.id);

    // Fetch jobs to detect retries
    const jobs = await this.gitlabClient.getPipelineJobs(projectPath, selectedPipeline.id);
    const retriedJobs = jobs.filter(j => j.retried);
    const flakyJobNames = Array.from(new Set(retriedJobs.map(j => j.name)));

    // Determine if pipeline was clean
    const isClean = isPipelineClean(selectedPipeline.status, flakyJobNames);

    const pipeline: MergePipeline = {
      id: pipelineDetails.id,
      ref: pipelineDetails.ref,
      status: pipelineDetails.status as PipelineStatus,
      durationSeconds: pipelineDetails.duration ?? 0,
      webUrl: pipelineDetails.webUrl,
      isClean,
      flakyJobs: flakyJobNames,
    };

    return {
      mrId: mr.id,
      mrIid: mr.iid,
      title: mr.title,
      mergedAt: mr.mergedAt,
      author: mr.mergeUser?.username ?? 'unknown',
      pipeline,
    };
  }

}
