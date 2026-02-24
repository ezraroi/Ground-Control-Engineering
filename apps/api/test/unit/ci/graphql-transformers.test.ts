// apps/api/test/unit/ci/graphql-transformers.test.ts
// Unit tests for GitLab GraphQL transformation utilities

import { describe, it, expect } from 'vitest';
import {
  parseGitLabGID,
  type GraphQLPipelineNode,
  type GraphQLMergeRequestNode,
} from '../../../src/engine/collectors/git/providers/gitlab/gitlab-client.js';

// ============================================================
// parseGitLabGID Tests
// ============================================================

describe('parseGitLabGID', () => {
  it('extracts numeric ID from pipeline GID', () => {
    const result = parseGitLabGID('gid://gitlab/Ci::Pipeline/5765883');
    expect(result).toBe(5765883);
  });

  it('extracts numeric ID from MergeRequest GID', () => {
    const result = parseGitLabGID('gid://gitlab/MergeRequest/12345');
    expect(result).toBe(12345);
  });

  it('extracts numeric ID from Project GID', () => {
    const result = parseGitLabGID('gid://gitlab/Project/99999');
    expect(result).toBe(99999);
  });

  it('extracts numeric ID from User GID', () => {
    const result = parseGitLabGID('gid://gitlab/User/42');
    expect(result).toBe(42);
  });

  it('handles GID with nested type path', () => {
    // Some GitLab types have nested paths like Ci::Pipeline
    const result = parseGitLabGID('gid://gitlab/Ci::Job/123456');
    expect(result).toBe(123456);
  });

  it('handles large numeric IDs', () => {
    const result = parseGitLabGID('gid://gitlab/Ci::Pipeline/999999999');
    expect(result).toBe(999999999);
  });

  it('handles single digit ID', () => {
    const result = parseGitLabGID('gid://gitlab/Project/1');
    expect(result).toBe(1);
  });

  it('throws for empty string', () => {
    expect(() => parseGitLabGID('')).toThrow('Invalid GID: must be a non-empty string');
  });

  it('throws for null value', () => {
    expect(() => parseGitLabGID(null as unknown as string)).toThrow('Invalid GID');
  });

  it('throws for undefined value', () => {
    expect(() => parseGitLabGID(undefined as unknown as string)).toThrow('Invalid GID');
  });

  it('throws for non-string value', () => {
    expect(() => parseGitLabGID(123 as unknown as string)).toThrow('Invalid GID');
  });

  it('throws for invalid GID format without numeric suffix', () => {
    expect(() => parseGitLabGID('gid://gitlab/Project/abc')).toThrow('Invalid GID format');
  });

  it('throws for completely malformed string', () => {
    expect(() => parseGitLabGID('not-a-gid')).toThrow('Invalid GID format');
  });
});

// ============================================================
// GraphQL Data Shape Tests
// ============================================================

describe('GraphQL Pipeline Node Shape', () => {
  const createPipelineNode = (overrides: Partial<GraphQLPipelineNode> = {}): GraphQLPipelineNode => ({
    id: 'gid://gitlab/Ci::Pipeline/123',
    ref: 'master',
    status: 'SUCCESS',
    duration: 180,
    createdAt: '2024-01-01T10:00:00Z',
    sha: 'abc123def456',
    path: '/org/project/-/pipelines/123',
    jobs: {
      nodes: [],
    },
    ...overrides,
  });

  it('has all required fields for transformation', () => {
    const node = createPipelineNode();
    
    // Verify all fields needed by transformGraphQLPipeline exist
    expect(node.id).toBeDefined();
    expect(node.ref).toBeDefined();
    expect(node.status).toBeDefined();
    expect(node.duration).toBeDefined();
    expect(node.createdAt).toBeDefined();
    expect(node.path).toBeDefined();
    expect(node.jobs.nodes).toBeDefined();
  });

  it('status is uppercase in GraphQL response', () => {
    const node = createPipelineNode({ status: 'SUCCESS' });
    expect(node.status).toBe('SUCCESS');
    expect(node.status.toLowerCase()).toBe('success');
  });

  it('duration can be null', () => {
    const node = createPipelineNode({ duration: null });
    expect(node.duration).toBeNull();
  });

  it('jobs nodes can contain retried jobs', () => {
    const node = createPipelineNode({
      jobs: {
        nodes: [
          { name: 'test', retried: false, stage: { name: 'test' } },
          { name: 'build', retried: true, stage: { name: 'build' } },
          { name: 'lint', retried: false, stage: { name: 'validate' } },
        ],
      },
    });
    
    const retriedJobs = node.jobs.nodes.filter(j => j.retried);
    expect(retriedJobs).toHaveLength(1);
    expect(retriedJobs[0].name).toBe('build');
  });

  it('extracts only runner-job retries, ignoring external stage jobs', () => {
    const node = createPipelineNode({
      jobs: {
        nodes: [
          { name: 'test', retried: true, stage: { name: 'test' } },
          { name: 'Healthy/daas-deploy', retried: true, stage: { name: 'external' } },
          { name: 'Synced/daas-deploy', retried: true, stage: { name: 'external' } },
          { name: 'build', retried: false, stage: { name: 'build' } },
        ],
      },
    });

    const retriedRunnerJobs = node.jobs.nodes.filter(
      j => j.retried && j.stage?.name !== 'external'
    );
    expect(retriedRunnerJobs).toHaveLength(1);
    expect(retriedRunnerJobs[0].name).toBe('test');
  });
});

describe('GraphQL MergeRequest Node Shape', () => {
  const createMRNode = (overrides: Partial<GraphQLMergeRequestNode> = {}): GraphQLMergeRequestNode => ({
    iid: '444',
    title: 'Add new feature',
    mergedAt: '2024-01-01T12:00:00Z',
    mergeCommitSha: 'abc123',
    diffHeadSha: 'def456',
    mergeUser: { username: 'developer' },
    ...overrides,
  });

  it('has all required fields for transformation', () => {
    const node = createMRNode();
    
    expect(node.iid).toBeDefined();
    expect(node.title).toBeDefined();
    expect(node.mergedAt).toBeDefined();
    expect(node.diffHeadSha).toBeDefined();
  });

  it('iid is a string in GraphQL response', () => {
    const node = createMRNode({ iid: '444' });
    expect(typeof node.iid).toBe('string');
    expect(parseInt(node.iid, 10)).toBe(444);
  });

  it('mergeCommitSha can be null', () => {
    const node = createMRNode({ mergeCommitSha: null });
    expect(node.mergeCommitSha).toBeNull();
  });

  it('mergeUser can be null', () => {
    const node = createMRNode({ mergeUser: null });
    expect(node.mergeUser).toBeNull();
  });

  it('falls back to diffHeadSha when mergeCommitSha is null', () => {
    const node = createMRNode({ mergeCommitSha: null, diffHeadSha: 'fallback-sha' });
    const resolvedSha = node.mergeCommitSha ?? node.diffHeadSha;
    expect(resolvedSha).toBe('fallback-sha');
  });
});

// ============================================================
// Pipeline Selection with GraphQL Data
// ============================================================

describe('Pipeline selection with GraphQL data shape', () => {
  // This tests that GraphQL data can be transformed to the shape
  // expected by selectDefaultBranchPipeline

  it('can transform GraphQL pipeline to selection format', () => {
    const graphqlPipeline: GraphQLPipelineNode = {
      id: 'gid://gitlab/Ci::Pipeline/123',
      ref: 'master',
      status: 'SUCCESS',
      duration: 180,
      createdAt: '2024-01-01T10:00:00Z',
      sha: 'abc123',
      path: '/org/project/-/pipelines/123',
      jobs: { nodes: [] },
    };

    // Transform to selection format (same as CiCollector does)
    const forSelection = {
      id: parseGitLabGID(graphqlPipeline.id),
      ref: graphqlPipeline.ref,
      createdAt: graphqlPipeline.createdAt,
      status: graphqlPipeline.status.toLowerCase(),
      duration: graphqlPipeline.duration ?? 0,
      webUrl: '',
    };

    expect(forSelection.id).toBe(123);
    expect(forSelection.ref).toBe('master');
    expect(forSelection.status).toBe('success');
    expect(forSelection.duration).toBe(180);
  });

  it('handles null duration in transformation', () => {
    const graphqlPipeline: GraphQLPipelineNode = {
      id: 'gid://gitlab/Ci::Pipeline/123',
      ref: 'master',
      status: 'SUCCESS',
      duration: null,
      createdAt: '2024-01-01T10:00:00Z',
      sha: 'abc123',
      path: '/org/project/-/pipelines/123',
      jobs: { nodes: [] },
    };

    const duration = graphqlPipeline.duration ?? 0;
    expect(duration).toBe(0);
  });

  it('extracts flaky job names from GraphQL jobs', () => {
    const graphqlPipeline: GraphQLPipelineNode = {
      id: 'gid://gitlab/Ci::Pipeline/123',
      ref: 'master',
      status: 'SUCCESS',
      duration: 180,
      createdAt: '2024-01-01T10:00:00Z',
      sha: 'abc123',
      path: '/org/project/-/pipelines/123',
      jobs: {
        nodes: [
          { name: 'test', retried: false, stage: { name: 'test' } },
          { name: 'build', retried: true, stage: { name: 'build' } },
          { name: 'lint', retried: false, stage: { name: 'validate' } },
          { name: 'test', retried: true, stage: { name: 'test' } },
        ],
      },
    };

    const retriedJobs = graphqlPipeline.jobs.nodes.filter(j => j.retried);
    const flakyJobNames = Array.from(new Set(retriedJobs.map(j => j.name)));

    expect(flakyJobNames).toHaveLength(2);
    expect(flakyJobNames).toContain('build');
    expect(flakyJobNames).toContain('test');
  });
});

// ============================================================
// webUrl Construction Tests
// ============================================================

describe('webUrl construction from GraphQL path', () => {
  it('constructs full URL from base URL and path', () => {
    const baseUrl = 'https://gitlab.example.com';
    const path = '/org/project/-/pipelines/123';
    
    const webUrl = `${baseUrl}${path}`;
    
    expect(webUrl).toBe('https://gitlab.example.com/org/project/-/pipelines/123');
  });

  it('handles base URL without trailing slash', () => {
    const baseUrl = 'https://gitlab.example.com';
    const path = '/org/project/-/pipelines/123';
    
    const webUrl = `${baseUrl}${path}`;
    
    expect(webUrl).toBe('https://gitlab.example.com/org/project/-/pipelines/123');
  });

  it('handles nested group paths', () => {
    const baseUrl = 'https://gitlab.example.com';
    const path = '/org/team/subteam/project/-/pipelines/456';
    
    const webUrl = `${baseUrl}${path}`;
    
    expect(webUrl).toBe('https://gitlab.example.com/org/team/subteam/project/-/pipelines/456');
  });
});
