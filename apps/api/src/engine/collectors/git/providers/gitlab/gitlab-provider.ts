// apps/api/src/engine/collectors/git/providers/gitlab/gitlab-provider.ts
// GitLab provider implementation

import type { GitProvider, GitData, GitLabConfig } from '../../types.js';
import { GitLabClient, parseProjectPath } from './gitlab-client.js';
import { createLogger } from '../../../../../lib/logger.js';

const logger = createLogger('gitlab-provider');

/**
 * GitLab provider - implements GitProvider for GitLab repositories
 * 
 * Caches project metadata (especially defaultBranch) per project
 * to avoid redundant API calls.
 */
export class GitLabProvider implements GitProvider {
  readonly id = 'gitlab';
  readonly name = 'GitLab';

  private readonly client: GitLabClient;
  private readonly hostPattern: RegExp;
  
  /** Cache: projectPath -> defaultBranch */
  private readonly branchCache = new Map<string, string>();

  constructor(config: GitLabConfig) {
    this.client = new GitLabClient(config);

    // Extract hostname from URL for matching
    const host = new URL(config.url).hostname;
    // Escape special regex chars and create pattern
    const escapedHost = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    this.hostPattern = new RegExp(escapedHost, 'i');

    logger.info({ host }, 'GitLab provider initialized');
  }
  
  /**
   * Get default branch for a project (cached)
   */
  private async getDefaultBranch(projectPath: string): Promise<string> {
    const cached = this.branchCache.get(projectPath);
    if (cached) {
      return cached;
    }
    
    const project = await this.client.getProject(projectPath);
    this.branchCache.set(projectPath, project.defaultBranch);
    return project.defaultBranch;
  }

  /**
   * Check if this provider can handle the given repo URL
   * Matches URLs containing the configured GitLab hostname
   */
  canHandle(repoUrl: string): boolean {
    // Handle SSH URLs (git@gitlab.example.com:...)
    if (repoUrl.startsWith('git@')) {
      const hostMatch = repoUrl.match(/^git@([^:]+):/);
      if (hostMatch) {
        return this.hostPattern.test(hostMatch[1]);
      }
      return false;
    }

    // Handle HTTPS URLs
    try {
      const url = new URL(repoUrl);
      return this.hostPattern.test(url.hostname);
    } catch {
      return false;
    }
  }

  /**
   * List all files in the repository
   */
  async listFiles(repoUrl: string): Promise<string[]> {
    const projectPath = parseProjectPath(repoUrl);
    logger.debug({ repoUrl, projectPath }, 'Listing files');

    const treeItems = await this.client.listRepositoryTree(projectPath);
    return treeItems.map((item) => item.path);
  }

  /**
   * List files under a specific path in the repository
   * Uses the project's default branch (cached)
   */
  async listFilesInPath(repoUrl: string, path: string): Promise<string[]> {
    const projectPath = parseProjectPath(repoUrl);
    const branch = await this.getDefaultBranch(projectPath);
    logger.debug({ repoUrl, projectPath, path, branch }, 'Listing files in path');

    const treeItems = await this.client.listRepositoryTreeInPath(projectPath, path, branch);
    return treeItems.map((item) => item.path);
  }

  /**
   * Read a single file content from the repository
   * Uses the project's default branch (cached)
   */
  async readFile(repoUrl: string, path: string): Promise<string> {
    const projectPath = parseProjectPath(repoUrl);
    const branch = await this.getDefaultBranch(projectPath);
    logger.debug({ repoUrl, projectPath, path, branch }, 'Reading file');

    return this.client.getFileContent(projectPath, path, branch);
  }

  /**
   * Read multiple files content from the repository (batch)
   * Uses the project's default branch (cached)
   */
  async readFiles(repoUrl: string, paths: string[]): Promise<Map<string, string>> {
    const projectPath = parseProjectPath(repoUrl);
    const branch = await this.getDefaultBranch(projectPath);
    logger.debug({ repoUrl, projectPath, branch, fileCount: paths.length }, 'Reading multiple files');

    return this.client.getFilesContent(projectPath, paths, branch);
  }

  /**
   * Get repository metadata
   * Note: We only fetch project info (default branch), not latest commit
   * because we don't use commit data yet. Avoids slow API calls.
   */
  async getMetadata(repoUrl: string): Promise<GitData['metadata']> {
    const projectPath = parseProjectPath(repoUrl);
    logger.debug({ repoUrl, projectPath }, 'Getting metadata');

    const defaultBranch = await this.getDefaultBranch(projectPath);

    // We don't fetch commit data - unused. Return empty placeholders.
    return {
      defaultBranch,
      lastCommitSha: '', // Not fetched - we don't use this yet
      lastCommitDate: '', // Not fetched - we don't use this yet
    };
  }
}
