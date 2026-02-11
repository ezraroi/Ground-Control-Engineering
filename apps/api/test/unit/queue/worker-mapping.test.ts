// apps/api/test/unit/queue/worker-mapping.test.ts
// Unit tests for mapToServiceIdentity - verifies serviceMetadata is passed through

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mapToServiceIdentity } from '../../../src/queue/worker.js';
import type { ServiceIdentity } from '../../../src/catalog/directory/service-directory.js';

describe('mapToServiceIdentity', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    process.env.GITLAB_URL = 'https://gitlab.example.com';
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('returns null when input is null', () => {
    const result = mapToServiceIdentity(null);
    expect(result).toBeNull();
  });

  it('maps basic service fields correctly', () => {
    const dbService: ServiceIdentity = {
      id: 'test-service',
      displayName: 'Test Service',
      namespace: 'default',
      description: null,
      ownerTeamId: 'team-1',
      ownerGroupId: null,
      systemRef: null,
      repoRef: null,
      lifecycle: 'production',
      language: 'Node',
      serviceMetadata: null,
    };

    const result = mapToServiceIdentity(dbService);

    expect(result).not.toBeNull();
    expect(result?.id).toBe('test-service');
    expect(result?.displayName).toBe('Test Service');
    expect(result?.teamId).toBe('team-1');
    expect(result?.groupId).toBeUndefined();
    expect(result?.lifecycle).toBe('production');
  });

  it('maps ownerGroupId to groupId when present', () => {
    const dbService: ServiceIdentity = {
      id: 'test-service',
      displayName: 'Test Service',
      namespace: 'default',
      description: null,
      ownerTeamId: 'team-1',
      ownerGroupId: 'engineering',
      systemRef: null,
      repoRef: null,
      lifecycle: 'production',
      language: 'Node',
      serviceMetadata: null,
    };

    const result = mapToServiceIdentity(dbService);

    expect(result).not.toBeNull();
    expect(result?.teamId).toBe('team-1');
    expect(result?.groupId).toBe('engineering');
  });

  it('constructs repoUrl from serviceMetadata.projectPath', () => {
    const dbService: ServiceIdentity = {
      id: 'test-service',
      displayName: 'Test Service',
      namespace: 'default',
      description: null,
      ownerTeamId: 'team-1',
      ownerGroupId: null,
      systemRef: null,
      repoRef: null,
      lifecycle: 'production',
      language: 'Node',
      serviceMetadata: {
        projectPath: 'domain/test-service',
      },
    };

    const result = mapToServiceIdentity(dbService);

    expect(result?.repoUrl).toBe('https://gitlab.example.com/domain/test-service');
  });

  it('extracts cluster from serviceMetadata.k8sCluster', () => {
    const dbService: ServiceIdentity = {
      id: 'test-service',
      displayName: 'Test Service',
      namespace: 'default',
      description: null,
      ownerTeamId: 'team-1',
      ownerGroupId: null,
      systemRef: null,
      repoRef: null,
      lifecycle: 'production',
      language: 'Node',
      serviceMetadata: {
        k8sCluster: 'prod-cluster',
      },
    };

    const result = mapToServiceIdentity(dbService);

    expect(result?.cluster).toBe('prod-cluster');
  });

  // THIS IS THE KEY TEST - verifies serviceMetadata is passed through
  it('includes serviceMetadata with projectName in mapped identity', () => {
    const dbService: ServiceIdentity = {
      id: 'af-domain-chat-api-default',
      displayName: 'AF Domain Chat API',
      namespace: 'default',
      description: null,
      ownerTeamId: 'team-1',
      ownerGroupId: null,
      systemRef: null,
      repoRef: null,
      lifecycle: 'production',
      language: 'Clojure',
      serviceMetadata: {
        projectPath: 'domain/af-domain-chat-api',
        projectId: '13005',
        projectName: 'af-domain-chat-api',  // This should be passed through!
        k8sCluster: 'eks-prdv2-euw1-dar-orange',
      },
    };

    const result = mapToServiceIdentity(dbService);

    // This test will FAIL until we fix the bug
    expect(result?.serviceMetadata).toBeDefined();
    expect(result?.serviceMetadata?.projectName).toBe('af-domain-chat-api');
    expect(result?.serviceMetadata?.projectId).toBe('13005');
    expect(result?.serviceMetadata?.projectPath).toBe('domain/af-domain-chat-api');
  });

  it('handles undefined serviceMetadata gracefully', () => {
    const dbService: ServiceIdentity = {
      id: 'test-service',
      displayName: 'Test Service',
      namespace: 'default',
      description: null,
      ownerTeamId: 'team-1',
      ownerGroupId: null,
      systemRef: null,
      repoRef: null,
      lifecycle: 'production',
      language: 'Node',
      serviceMetadata: null,
    };

    const result = mapToServiceIdentity(dbService);

    expect(result).not.toBeNull();
    expect(result?.serviceMetadata).toBeUndefined();
    expect(result?.cluster).toBeUndefined();
    expect(result?.repoUrl).toBeUndefined();
  });
});
