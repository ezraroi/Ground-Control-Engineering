// apps/api/src/engine/collectors/git/providers/gitlab/gitlab-client.ts
// Thin wrapper around @gitbeaker/rest for GitLab API

import { Gitlab } from '@gitbeaker/rest';
import type { GitLabConfig } from '../../types.js';
import { createLogger } from '../../../../../lib/logger.js';

const logger = createLogger('gitlab-client');

/** Default timeout for all GitLab API requests (REST + GraphQL) */
const GITLAB_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Repository tree item from GitLab API
 */
export interface TreeItem {
  id: string;
  name: string;
  type: 'blob' | 'tree';
  path: string;
  mode: string;
}

/**
 * Project metadata from GitLab API
 */
export interface ProjectInfo {
  id: number;
  name: string;
  defaultBranch: string;
  lastActivityAt: string;
}

/**
 * Commit info from GitLab API
 */
export interface CommitInfo {
  id: string;
  shortId: string;
  createdAt: string;
  message: string;
}

/**
 * Merge request info from GitLab API
 */
export interface MergeRequestInfo {
  id: number;
  iid: number;
  title: string;
  mergedAt: string;
  mergeCommitSha: string | null;
  squashCommitSha: string | null;
  sha: string;
  mergeUser: { username: string } | null;
}

/**
 * Options for fetching merge requests
 */
export interface MergeRequestOptions {
  state: 'merged' | 'opened' | 'closed' | 'locked';
  targetBranch?: string;
  perPage?: number;
  orderBy?: 'created_at' | 'updated_at';
  sort?: 'asc' | 'desc';
}

/**
 * Pipeline info from GitLab API
 */
export interface PipelineInfo {
  id: number;
  ref: string;
  status: 'success' | 'failed' | 'canceled' | 'skipped' | 'running' | 'pending' | 'created' | 'manual';
  duration: number | null;
  createdAt: string;
  webUrl: string;
}

/**
 * Pipeline job info from GitLab API
 */
export interface PipelineJobInfo {
  id: number;
  name: string;
  status: string;
  retried: boolean;
  stageName: string | null;
}

/**
 * Parse GitLab project path from repository URL
 * 
 * Handles:
 * - HTTPS: https://gitlab.com/group/project.git → group/project
 * - HTTPS without .git: https://gitlab.com/group/project → group/project
 * - SSH: git@gitlab.com:group/project.git → group/project
 * - Nested groups: https://gitlab.com/org/team/project → org/team/project
 */
export function parseProjectPath(repoUrl: string): string {
  let path: string;

  // Handle SSH URLs (git@gitlab.com:group/project.git)
  if (repoUrl.startsWith('git@')) {
    const match = repoUrl.match(/^git@[^:]+:(.+?)(?:\.git)?$/);
    if (!match) {
      throw new Error(`Invalid SSH repository URL: ${repoUrl}`);
    }
    path = match[1];
  } else {
    // Handle HTTPS URLs
    try {
      const url = new URL(repoUrl);
      path = url.pathname.slice(1); // Remove leading slash
    } catch {
      throw new Error(`Invalid repository URL: ${repoUrl}`);
    }
  }

  // Remove .git suffix if present
  if (path.endsWith('.git')) {
    path = path.slice(0, -4);
  }

  // Remove trailing slash if present
  if (path.endsWith('/')) {
    path = path.slice(0, -1);
  }

  if (!path) {
    throw new Error(`Could not extract project path from URL: ${repoUrl}`);
  }

  return path;
}

/**
 * GitLab API client wrapper
 * Encapsulates @gitbeaker and provides typed methods for our use cases
 */
/**
 * Parse GitLab Global ID (GID) to extract numeric ID
 * 
 * GitLab GraphQL returns IDs in format: "gid://gitlab/Type/12345"
 * This extracts the numeric portion.
 * 
 * @example parseGitLabGID('gid://gitlab/Ci::Pipeline/5765883') → 5765883
 */
export function parseGitLabGID(gid: string): number {
  if (!gid || typeof gid !== 'string') {
    throw new Error('Invalid GID: must be a non-empty string');
  }
  
  const parts = gid.split('/');
  const lastPart = parts[parts.length - 1];
  const parsed = parseInt(lastPart, 10);
  
  if (isNaN(parsed)) {
    throw new Error(`Invalid GID format: ${gid}`);
  }
  
  return parsed;
}

// ============================================================
// GraphQL Types for CI Data
// ============================================================

/**
 * GraphQL response for merge request query
 */
export interface GraphQLMergeRequestNode {
  iid: string;
  title: string;
  mergedAt: string;
  mergeCommitSha: string | null;
  diffHeadSha: string;
  mergeUser: { username: string } | null;
}

/**
 * GraphQL response for pipeline node
 */
export interface GraphQLPipelineNode {
  id: string; // GID format
  ref: string;
  status: string; // Uppercase: SUCCESS, FAILED, etc.
  duration: number | null;
  createdAt: string;
  sha: string;
  path: string;
  jobs: {
    nodes: Array<{
      name: string;
      retried: boolean;
      stage: { name: string } | null;
    }>;
  };
}

/**
 * GraphQL response for CI data query
 */
export interface GraphQLCIDataResponse {
  project: {
    repository: {
      rootRef: string;
    };
    mergeRequests: {
      nodes: GraphQLMergeRequestNode[];
    };
  };
}

/**
 * GraphQL response for batched pipelines query
 * Keys are dynamic aliases like "sha_abc123"
 */
export interface GraphQLPipelinesBatchResponse {
  project: Record<string, { nodes: GraphQLPipelineNode[] }>;
}

export class GitLabClient {
  private readonly api: InstanceType<typeof Gitlab>;
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(config: GitLabConfig) {
    this.baseUrl = config.url.replace(/\/$/, ''); // Remove trailing slash
    this.token = config.token;
    this.api = new Gitlab({
      host: this.baseUrl,
      token: config.token,
      queryTimeout: GITLAB_REQUEST_TIMEOUT_MS,
    });

    logger.debug({ host: this.baseUrl }, 'GitLab client initialized');
  }

  /**
   * Get the configured GitLab host URL
   */
  getHost(): string {
    return this.baseUrl;
  }

  /**
   * List all files in the repository (recursive)
   */
  async listRepositoryTree(projectPath: string, ref?: string): Promise<TreeItem[]> {
    logger.debug({ projectPath, ref }, 'Listing repository tree');

    try {
      const items = await this.api.Repositories.allRepositoryTrees(projectPath, {
        recursive: true,
        ref,
      });

      // Filter to only include files (blobs), not directories
      // Note: @gitbeaker returns complex union types, we normalize to our simpler TreeItem
      const files: TreeItem[] = items
        .filter((item) => item.type === 'blob')
        .map((item) => ({
          id: String(item.id),
          name: String(item.name),
          type: 'blob' as const,
          path: String(item.path),
          mode: String(item.mode),
        }));

      logger.debug({ projectPath, fileCount: files.length }, 'Repository tree listed');
      return files;
    } catch (error) {
      logger.error({ error, projectPath }, 'Failed to list repository tree');
      throw error;
    }
  }

  /**
   * Get project metadata
   */
  async getProject(projectPath: string): Promise<ProjectInfo> {
    logger.debug({ projectPath }, 'Getting project info - START');

    try {
      const project = await this.api.Projects.show(projectPath);

      logger.debug({ projectPath, projectId: project.id }, 'Getting project info - SUCCESS');

      return {
        id: project.id,
        name: project.name,
        defaultBranch: String(project.default_branch ?? 'main'),
        lastActivityAt: String(project.last_activity_at ?? new Date().toISOString()),
      };
    } catch (error) {
      logger.error({ error, projectPath }, 'Getting project info - FAILED');
      throw error;
    }
  }

  /**
   * Get the latest commit on a branch
   */
  async getLatestCommit(projectPath: string, ref?: string): Promise<CommitInfo> {
    logger.debug({ projectPath, ref }, 'Getting latest commit - START');

    try {
      // Use allPages with pagination to get just the first page (not all commits!)
      // The .all() method fetches ALL pages which is slow for large repos
      const options: { refName?: string; perPage: number; maxPages: number } = {
        perPage: 1,
        maxPages: 1, // Critical: only fetch first page
      };
      if (ref) {
        options.refName = ref;
      }

      const commits = await this.api.Commits.all(projectPath, options);

      logger.debug({ projectPath, commitCount: commits.length }, 'Getting latest commit - SUCCESS');

      if (commits.length === 0) {
        throw new Error(`No commits found for ${projectPath}`);
      }

      const commit = commits[0];
      return {
        id: String(commit.id),
        shortId: String(commit.short_id),
        createdAt: String(commit.created_at ?? new Date().toISOString()),
        message: String(commit.message ?? ''),
      };
    } catch (error) {
      logger.error({ error, projectPath }, 'Getting latest commit - FAILED');
      throw error;
    }
  }

  /**
   * List files in a specific path within the repository
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param path - Path within repository to list
   * @param ref - Branch/tag/commit reference
   */
  async listRepositoryTreeInPath(
    projectPath: string,
    path: string,
    ref?: string
  ): Promise<TreeItem[]> {
    logger.debug({ projectPath, path, ref }, 'Listing repository tree in path');

    try {
      const items = await this.api.Repositories.allRepositoryTrees(projectPath, {
        path,
        recursive: true,
        ref,
      });

      // Filter to only include files (blobs), not directories
      const files: TreeItem[] = items
        .filter((item) => item.type === 'blob')
        .map((item) => ({
          id: String(item.id),
          name: String(item.name),
          type: 'blob' as const,
          path: String(item.path),
          mode: String(item.mode),
        }));

      logger.debug({ projectPath, path, fileCount: files.length }, 'Repository tree in path listed');
      return files;
    } catch (error) {
      logger.error({ error, projectPath, path }, 'Failed to list repository tree in path');
      throw error;
    }
  }

  /**
   * Read a single file content from the repository
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param filePath - Path to the file within repository
   * @param ref - Branch/tag/commit reference (defaults to main/master)
   */
  async getFileContent(projectPath: string, filePath: string, ref?: string): Promise<string> {
    logger.debug({ projectPath, filePath, ref }, 'Reading file content');

    try {
      const file = await this.api.RepositoryFiles.show(projectPath, filePath, ref ?? 'main');

      // GitLab returns content as base64 encoded
      const content = Buffer.from(String(file.content), 'base64').toString('utf-8');

      logger.debug({ projectPath, filePath, size: content.length }, 'File content read');
      return content;
    } catch (error) {
      logger.error({ error, projectPath, filePath }, 'Failed to read file content');
      throw error;
    }
  }

  /**
   * Read multiple files content from the repository (batch)
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param filePaths - Array of file paths within repository
   * @param ref - Branch/tag/commit reference (defaults to main/master)
   * @returns Map of path -> content (only successful reads included)
   */
  async getFilesContent(
    projectPath: string,
    filePaths: string[],
    ref?: string
  ): Promise<Map<string, string>> {
    logger.debug({ projectPath, fileCount: filePaths.length, ref }, 'Reading multiple files content');

    const results = new Map<string, string>();

    // GitLab doesn't have a batch file read API, so we fetch in parallel
    const promises = filePaths.map(async (filePath) => {
      try {
        const content = await this.getFileContent(projectPath, filePath, ref);
        return { filePath, content, success: true as const };
      } catch (error) {
        logger.warn({ error, projectPath, filePath }, 'Failed to read file in batch');
        return { filePath, content: '', success: false as const };
      }
    });

    const settled = await Promise.all(promises);

    for (const result of settled) {
      if (result.success) {
        results.set(result.filePath, result.content);
      }
    }

    logger.debug(
      { projectPath, requested: filePaths.length, read: results.size },
      'Multiple files content read'
    );

    return results;
  }

  /**
   * Get merged merge requests targeting a specific branch
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param options - Query options (state, targetBranch, perPage, etc.)
   */
  async getMergeRequests(
    projectPath: string,
    options: MergeRequestOptions
  ): Promise<MergeRequestInfo[]> {
    logger.debug({ projectPath, options }, 'Getting merge requests');

    try {
      const mrs = await this.api.MergeRequests.all({
        projectId: projectPath,
        state: options.state,
        targetBranch: options.targetBranch,
        perPage: options.perPage ?? 20,
        orderBy: options.orderBy ?? 'updated_at',
        sort: options.sort ?? 'desc',
        maxPages: 1, // Only fetch first page
      });

      const results: MergeRequestInfo[] = mrs.map((mr) => {
        const mergeUser = mr.merge_user as { username?: string } | null | undefined;
        return {
          id: mr.id,
          iid: mr.iid,
          title: String(mr.title ?? ''),
          mergedAt: String(mr.merged_at ?? ''),
          mergeCommitSha: mr.merge_commit_sha ? String(mr.merge_commit_sha) : null,
          squashCommitSha: mr.squash_commit_sha ? String(mr.squash_commit_sha) : null,
          sha: String(mr.sha ?? ''),
          mergeUser: mergeUser ? { username: String(mergeUser.username ?? 'unknown') } : null,
        };
      });

      logger.debug({ projectPath, mrCount: results.length }, 'Merge requests fetched');
      return results;
    } catch (error) {
      logger.error({ error, projectPath }, 'Failed to get merge requests');
      throw error;
    }
  }

  /**
   * Get pipelines for a specific commit SHA
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param sha - Commit SHA to find pipelines for
   */
  async getPipelinesBySha(projectPath: string, sha: string): Promise<PipelineInfo[]> {
    logger.debug({ projectPath, sha }, 'Getting pipelines by SHA');

    try {
      const pipelines = await this.api.Pipelines.all(projectPath, {
        sha,
        perPage: 10, // Usually only need a few
        maxPages: 1,
      });

      const results: PipelineInfo[] = pipelines.map((p) => ({
        id: p.id,
        ref: String(p.ref ?? ''),
        status: p.status as PipelineInfo['status'],
        duration: typeof p.duration === 'number' ? p.duration : null,
        createdAt: String(p.created_at ?? ''),
        webUrl: String(p.web_url ?? ''),
      }));

      logger.debug({ projectPath, sha, pipelineCount: results.length }, 'Pipelines by SHA fetched');
      return results;
    } catch (error) {
      logger.error({ error, projectPath, sha }, 'Failed to get pipelines by SHA');
      throw error;
    }
  }

  /**
   * Get single pipeline details (includes duration)
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param pipelineId - Pipeline ID to get details for
   */
  async getPipeline(projectPath: string, pipelineId: number): Promise<PipelineInfo> {
    logger.debug({ projectPath, pipelineId }, 'Getting pipeline details');

    try {
      const p = await this.api.Pipelines.show(projectPath, pipelineId);

      const result: PipelineInfo = {
        id: p.id,
        ref: String(p.ref ?? ''),
        status: p.status as PipelineInfo['status'],
        duration: typeof p.duration === 'number' ? p.duration : null,
        createdAt: String(p.created_at ?? ''),
        webUrl: String(p.web_url ?? ''),
      };

      logger.debug({ projectPath, pipelineId, duration: result.duration }, 'Pipeline details fetched');
      return result;
    } catch (error) {
      logger.error({ error, projectPath, pipelineId }, 'Failed to get pipeline details');
      throw error;
    }
  }

  /**
   * Get jobs for a specific pipeline
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param pipelineId - Pipeline ID to get jobs for
   */
  async getPipelineJobs(projectPath: string, pipelineId: number): Promise<PipelineJobInfo[]> {
    logger.debug({ projectPath, pipelineId }, 'Getting pipeline jobs');

    try {
      const jobs = await this.api.Jobs.all(projectPath, {
        pipelineId,
        perPage: 100, // Pipelines can have many jobs
        maxPages: 1,
      });

      const results: PipelineJobInfo[] = jobs.map((j) => ({
        id: j.id,
        name: String(j.name ?? ''),
        status: String(j.status ?? ''),
        retried: Boolean((j as { retried?: boolean }).retried ?? false),
        stageName: (j as { stage?: string }).stage ?? null,
      }));

      logger.debug({ projectPath, pipelineId, jobCount: results.length }, 'Pipeline jobs fetched');
      return results;
    } catch (error) {
      logger.error({ error, projectPath, pipelineId }, 'Failed to get pipeline jobs');
      throw error;
    }
  }

  // ============================================================
  // GraphQL Methods (Optimized for CI Data Collection)
  // ============================================================

  /**
   * Execute a raw GraphQL query against GitLab API
   * @param query - GraphQL query string
   * @param variables - Optional variables for the query
   */
  async graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    const endpoint = `${this.baseUrl}/api/graphql`;
    
    logger.debug({ endpoint, hasVariables: !!variables }, 'Executing GraphQL query');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GITLAB_REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`,
        },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`GraphQL request failed: ${response.status} ${response.statusText}`);
      }

      const json = await response.json() as { data?: T; errors?: Array<{ message: string }> };
      
      if (json.errors && json.errors.length > 0) {
        const errorMessages = json.errors.map(e => e.message).join('; ');
        throw new Error(`GraphQL errors: ${errorMessages}`);
      }

      if (!json.data) {
        throw new Error('GraphQL response missing data field');
      }

      logger.debug({ endpoint }, 'GraphQL query successful');
      return json.data;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`GitLab GraphQL request timed out after ${GITLAB_REQUEST_TIMEOUT_MS}ms`);
      }
      logger.error({ err: error, endpoint }, 'GraphQL query failed');
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Fetch CI data (MRs + project info) via GraphQL - single query
   * 
   * This replaces getProject() + getMergeRequests() with one GraphQL call.
   * Returns merge requests with their mergeCommitSha for pipeline lookup.
   * 
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param windowSize - Number of merge requests to fetch (default 15)
   */
  async getCIDataGraphQL(
    projectPath: string,
    windowSize: number = 15
  ): Promise<{ defaultBranch: string; mergeRequests: GraphQLMergeRequestNode[] }> {
    logger.debug({ projectPath, windowSize }, 'Getting CI data via GraphQL');

    const query = `
      query GetCIData($projectPath: ID!, $first: Int!) {
        project(fullPath: $projectPath) {
          repository {
            rootRef
          }
          mergeRequests(
            state: merged
            first: $first
            sort: MERGED_AT_DESC
          ) {
            nodes {
              iid
              title
              mergedAt
              mergeCommitSha
              diffHeadSha
              mergeUser {
                username
              }
            }
          }
        }
      }
    `;

    const data = await this.graphql<GraphQLCIDataResponse>(query, {
      projectPath,
      first: windowSize,
    });

    // Handle null project (project not found or no access)
    if (!data.project) {
      throw new Error(`Project not found or no access: ${projectPath}`);
    }

    // Handle null repository (empty repo or no default branch)
    if (!data.project.repository) {
      throw new Error(`Repository not accessible (empty or no default branch): ${projectPath}`);
    }

    const defaultBranch = data.project.repository.rootRef;
    const mergeRequests = data.project.mergeRequests?.nodes ?? [];

    logger.debug(
      { projectPath, defaultBranch, mrCount: mergeRequests.length },
      'CI data fetched via GraphQL'
    );

    return { defaultBranch, mergeRequests };
  }

  /**
   * Fetch pipelines for multiple SHAs in a single GraphQL query using aliases
   * 
   * This replaces N calls to getPipelinesBySha() with one batched GraphQL call.
   * Returns a map of SHA -> pipelines for filtering.
   * 
   * @param projectPath - GitLab project path (e.g., 'group/project')
   * @param shas - Array of commit SHAs to fetch pipelines for
   */
  async getPipelinesByShasBatchGraphQL(
    projectPath: string,
    shas: string[]
  ): Promise<Map<string, GraphQLPipelineNode[]>> {
    if (shas.length === 0) {
      return new Map();
    }

    // Dedupe input SHAs to avoid redundant queries
    const uniqueShas = [...new Set(shas)];

    logger.debug({ projectPath, shaCount: uniqueShas.length }, 'Getting pipelines batch via GraphQL');

    // GitLab has query complexity limits (~250).
    // Each pipeline lookup adds ~19 complexity points.
    // Batch in chunks of 7 to stay safely under the limit (7 * 19 = 133).
    const BATCH_SIZE = 7;
    const result = new Map<string, GraphQLPipelineNode[]>();

    // Process SHAs in batches
    for (let i = 0; i < uniqueShas.length; i += BATCH_SIZE) {
      const batchShas = uniqueShas.slice(i, i + BATCH_SIZE);
      const batchResult = await this.fetchPipelineBatchChunk(projectPath, batchShas, i);
      
      // Merge batch results into main result
      for (const [sha, pipelines] of batchResult) {
        result.set(sha, pipelines);
      }
    }

    logger.debug(
      { projectPath, shaCount: uniqueShas.length, totalPipelines: Array.from(result.values()).flat().length },
      'Pipelines batch fetched via GraphQL'
    );

    return result;
  }

  /**
   * Fetch a single chunk of pipeline lookups
   * @private
   */
  private async fetchPipelineBatchChunk(
    projectPath: string,
    shas: string[],
    startIndex: number
  ): Promise<Map<string, GraphQLPipelineNode[]>> {
    // Build dynamic query with aliases for each SHA
    const pipelineFields = `
      nodes {
        id
        ref
        status
        duration
        createdAt
        sha
        path
        jobs {
          nodes {
            name
            retried
            stage { name }
          }
        }
      }
    `;

    const aliasedQueries = shas.map((sha, index) => {
      // Use global index-based alias to avoid collisions
      const alias = `sha_${startIndex + index}`;
      return `${alias}: pipelines(sha: "${sha}", first: 5) { ${pipelineFields} }`;
    }).join('\n      ');

    const query = `
      query GetPipelinesBatch($projectPath: ID!) {
        project(fullPath: $projectPath) {
          ${aliasedQueries}
        }
      }
    `;

    const data = await this.graphql<GraphQLPipelinesBatchResponse>(query, {
      projectPath,
    });

    // Map results back to original SHAs
    const result = new Map<string, GraphQLPipelineNode[]>();
    shas.forEach((sha, index) => {
      const alias = `sha_${startIndex + index}`;
      const pipelines = data.project[alias]?.nodes ?? [];
      result.set(sha, pipelines);
    });

    return result;
  }

  /**
   * Transform GraphQL pipeline node to PipelineInfo format
   * 
   * Handles:
   * - GID to numeric ID conversion
   * - Status lowercase conversion (GraphQL returns uppercase)
   * - Duration null handling
   * - webUrl construction from path
   */
  transformGraphQLPipeline(node: GraphQLPipelineNode): PipelineInfo {
    return {
      id: parseGitLabGID(node.id),
      ref: node.ref,
      status: node.status.toLowerCase() as PipelineInfo['status'],
      duration: node.duration ?? null,
      createdAt: node.createdAt,
      webUrl: `${this.baseUrl}${node.path}`,
    };
  }

  /**
   * Transform GraphQL pipeline node to include job info for flakiness detection
   */
  transformGraphQLPipelineWithJobs(node: GraphQLPipelineNode): PipelineInfo & { jobs: PipelineJobInfo[] } {
    return {
      ...this.transformGraphQLPipeline(node),
      jobs: node.jobs.nodes.map((j, idx) => ({
        id: idx, // GraphQL doesn't return job ID, use index
        name: j.name,
        status: '', // Not needed for flakiness detection
        retried: j.retried,
        stageName: j.stage?.name ?? null,
      })),
    };
  }
}
