// apps/api/src/engine/collectors/git/providers/gitlab/index.ts
// GitLab provider module exports

export { GitLabProvider } from './gitlab-provider.js';
export { GitLabClient, parseProjectPath } from './gitlab-client.js';
export type { TreeItem, ProjectInfo, CommitInfo } from './gitlab-client.js';
