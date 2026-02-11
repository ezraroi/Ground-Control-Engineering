// apps/api/src/engine/checks/common/evidence-links.ts
// Shared helper for building GitLab evidence links in checks.
// Reads defaultBranch from the git collector context (source of truth).

import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { GitData } from '../../collectors/git/types.js';

const DEFAULT_BRANCH = 'master';

export interface GitLabContext {
  gitlabUrl: string;
  projectPath: string;
  branch: string;
}

/**
 * Resolve GitLab context for evidence link building.
 * Reads defaultBranch from the git collector context (source of truth).
 * Returns null if GitLab URL or projectPath is unavailable.
 */
export function resolveGitLabContext(context: EvaluationContext): GitLabContext | null {
  const gitlabUrl = process.env.GITLAB_URL?.replace(/\/$/, '');
  const projectPath = context.service.serviceMetadata?.projectPath;

  if (!gitlabUrl || !projectPath) return null;

  const branch = context.get<GitData>('git')?.metadata.defaultBranch ?? DEFAULT_BRANCH;

  return { gitlabUrl, projectPath, branch };
}
