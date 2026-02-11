// apps/api/src/engine/collectors/git/types.ts
// Git collector types

/**
 * Git context data structure
 */
export interface GitData {
  /** List of file paths in the repository */
  files: string[];
  
  /** Repository metadata */
  metadata: {
    defaultBranch: string;
    lastCommitSha: string;
    lastCommitDate: string;
  };
  
  /** Detected configurations */
  config?: {
    hasGitOps: boolean;
    hasCodeowners: boolean;
    hasCiConfig: boolean;
  };

  /** Pre-fetched README content for documentation checks */
  readme?: {
    exists: boolean;
    content?: string;
  };

  /** Pre-fetched CI config content (.gitlab-ci.yml) for pipeline checks */
  ciConfig?: {
    exists: boolean;
    content?: string;
  };
}

/**
 * File content result from reading a file
 */
export interface FileContent {
  path: string;
  content: string;
  encoding: 'text' | 'base64';
}

/**
 * Git provider adapter interface
 */
export interface GitAdapter {
  /** List all files in repository (root, recursive) */
  listFiles(repoUrl: string): Promise<string[]>;

  /**
   * List files under a specific path
   * @param repoUrl - Repository URL
   * @param path - Path within repository (e.g., '.af/deployments/my-service')
   * @returns Array of file paths relative to repository root
   */
  listFilesInPath(repoUrl: string, path: string): Promise<string[]>;

  /**
   * Read a single file content from repository
   * Always reads from main/master branch (production config)
   * @param repoUrl - Repository URL
   * @param path - File path within repository
   * @returns File content as string
   */
  readFile(repoUrl: string, path: string): Promise<string>;

  /**
   * Read multiple files content from repository (batch)
   * Always reads from main/master branch (production config)
   * @param repoUrl - Repository URL
   * @param paths - Array of file paths within repository
   * @returns Map of path -> content
   */
  readFiles(repoUrl: string, paths: string[]): Promise<Map<string, string>>;

  /** Get repository metadata */
  getMetadata(repoUrl: string): Promise<GitData['metadata']>;
}

/**
 * Git provider interface - extends GitAdapter with provider identification
 * Used by GitProviderRegistry to select the appropriate provider for a repo URL
 */
export interface GitProvider extends GitAdapter {
  /** Provider identifier (e.g., 'gitlab', 'github') */
  readonly id: string;
  
  /** Human-readable provider name */
  readonly name: string;
  
  /** Check if this provider can handle the given repo URL */
  canHandle(repoUrl: string): boolean;
}

/**
 * Configuration for GitLab provider
 */
export interface GitLabConfig {
  /** Base URL of GitLab instance (e.g., https://gitlab.company.com) */
  url: string;
  
  /** Personal or Project Access Token with read_repository scope */
  token: string;
}
