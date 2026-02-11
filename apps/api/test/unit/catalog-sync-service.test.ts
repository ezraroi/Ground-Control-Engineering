// apps/api/test/unit/catalog-sync-service.test.ts
// Unit tests for CatalogSyncService - tests sync logic in isolation

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CatalogSyncService } from '../../src/catalog/sync/catalog-sync-service.js';
import type { BackstageCatalogClient } from '../../src/catalog/clients/backstage-client.js';
import type { CatalogRepository, GroupInput, ServiceInput } from '../../src/catalog/repository/catalog-repository.js';

// ============================================================
// Mock Factories - create test data for sync scenarios
// ============================================================

function createMockTeam(overrides: Partial<GroupInput> = {}): GroupInput {
  const id = overrides.id ?? `team-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    kindType: 'TEAM',
    displayName: overrides.displayName ?? `Team ${id}`,
    parentId: overrides.parentId ?? null,
  };
}

function createMockGroup(overrides: Partial<GroupInput> = {}): GroupInput {
  const id = overrides.id ?? `group-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    kindType: 'GROUP',
    displayName: overrides.displayName ?? `Group ${id}`,
    parentId: overrides.parentId ?? null,
  };
}

function createMockService(overrides: Partial<ServiceInput> = {}): ServiceInput {
  const id = overrides.id ?? `svc-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    displayName: overrides.displayName ?? `Service ${id}`,
    namespace: overrides.namespace ?? 'default',
    description: overrides.description ?? null,
    ownerTeamId: overrides.ownerTeamId ?? 'team-1',
    ownerGroupId: overrides.ownerGroupId ?? null,
    systemRef: overrides.systemRef ?? null,
    repoRef: overrides.repoRef ?? null,
    lifecycle: overrides.lifecycle ?? 'production',
    language: overrides.language ?? null,
    serviceMetadata: overrides.serviceMetadata ?? null,
  };
}

// ============================================================
// Mock Helpers
// ============================================================

function createMockClient(): BackstageCatalogClient {
  return {
    listOrgGroups: vi.fn().mockResolvedValue([]),
    listTeams: vi.fn().mockResolvedValue([]),
    listServices: vi.fn().mockResolvedValue([]),
    healthCheck: vi.fn().mockResolvedValue(true),
  } as unknown as BackstageCatalogClient;
}

function createMockRepository(): CatalogRepository {
  return {
    upsertGroups: vi.fn().mockResolvedValue({ added: 0, updated: 0 }),
    upsertServices: vi.fn().mockResolvedValue({ added: 0, updated: 0 }),
    deactivateMissingGroups: vi.fn().mockResolvedValue(0),
    deactivateMissingServices: vi.fn().mockResolvedValue(0),
  } as unknown as CatalogRepository;
}

// ============================================================
// Tests
// ============================================================

describe('CatalogSyncService', () => {
  let mockClient: ReturnType<typeof createMockClient>;
  let mockRepository: ReturnType<typeof createMockRepository>;
  let syncService: CatalogSyncService;

  beforeEach(() => {
    mockClient = createMockClient();
    mockRepository = createMockRepository();
    syncService = new CatalogSyncService(mockClient, mockRepository, {
      intervalMs: 0,
      syncOnStartup: false,
    });
  });

  // ============================================================
  // Filtering: k8s cluster annotation
  // ============================================================
  describe('service filtering (k8s cluster annotation)', () => {
    it('filters out services without k8s cluster annotation', async () => {
      // Arrange: 2 services - one with k8s annotation, one without
      const team = createMockTeam({ id: 'team-1' });
      const serviceWithK8s = createMockService({
        id: 'real-service',
        ownerTeamId: team.id,
        serviceMetadata: { k8sCluster: 'prod-cluster' },
      });
      const serviceWithoutK8s = createMockService({
        id: 'garbage-service',
        ownerTeamId: team.id,
        serviceMetadata: null, // No k8s annotation
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([serviceWithK8s, serviceWithoutK8s]);

      // Act
      const stats = await syncService.sync();

      // Assert: Only the service WITH k8s annotation should be upserted
      expect(mockRepository.upsertServices).toHaveBeenCalledTimes(1);
      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(1);
      expect(upsertedServices[0].id).toBe('real-service');
    });

    it('filters out services with empty serviceMetadata', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const serviceWithEmptyMetadata = createMockService({
        ownerTeamId: team.id,
        serviceMetadata: {}, // Empty object - no k8sCluster key
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([serviceWithEmptyMetadata]);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(0);
    });

    it('keeps services with k8s cluster annotation', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const validServices = [
        createMockService({
          id: 'svc-1',
          ownerTeamId: team.id,
          serviceMetadata: { k8sCluster: 'cluster-a' },
        }),
        createMockService({
          id: 'svc-2',
          ownerTeamId: team.id,
          serviceMetadata: { k8sCluster: 'cluster-b', projectId: '123' },
        }),
      ];

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue(validServices);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(2);
    });

    it('deactivates filtered services (not in activeIds)', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const realService = createMockService({
        id: 'real-svc',
        ownerTeamId: team.id,
        serviceMetadata: { k8sCluster: 'prod' },
      });
      const garbageService = createMockService({
        id: 'garbage-svc',
        ownerTeamId: team.id,
        serviceMetadata: null,
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([realService, garbageService]);

      await syncService.sync();

      // deactivateMissingServices should be called with only the real service ID
      const activeIds = vi.mocked(mockRepository.deactivateMissingServices).mock.calls[0][0];
      expect(activeIds).toEqual(['real-svc']);
      // garbage-svc is NOT in activeIds, so it will be deactivated
    });
  });

  // ============================================================
  // Filtering: deprecated lifecycle
  // ============================================================
  describe('service filtering (deprecated lifecycle)', () => {
    it('filters out services with deprecated lifecycle', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const deprecatedService = createMockService({
        id: 'old-service',
        ownerTeamId: team.id,
        lifecycle: 'deprecated',
        serviceMetadata: { k8sCluster: 'prod' },
      });
      const activeService = createMockService({
        id: 'active-service',
        ownerTeamId: team.id,
        lifecycle: 'production',
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([deprecatedService, activeService]);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(1);
      expect(upsertedServices[0].id).toBe('active-service');
    });

    it('keeps services with production lifecycle', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const service = createMockService({
        id: 'prod-service',
        ownerTeamId: team.id,
        lifecycle: 'production',
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([service]);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(1);
      expect(upsertedServices[0].id).toBe('prod-service');
    });

    it('keeps services with experimental lifecycle', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const service = createMockService({
        id: 'exp-service',
        ownerTeamId: team.id,
        lifecycle: 'experimental',
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([service]);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(1);
      expect(upsertedServices[0].id).toBe('exp-service');
    });

    it('keeps services with null lifecycle', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const service = createMockService({
        id: 'null-lifecycle-service',
        ownerTeamId: team.id,
        lifecycle: null,
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([service]);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(1);
      expect(upsertedServices[0].id).toBe('null-lifecycle-service');
    });

    it('deactivates deprecated services (not in activeIds)', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const activeService = createMockService({
        id: 'active-svc',
        ownerTeamId: team.id,
        lifecycle: 'production',
        serviceMetadata: { k8sCluster: 'prod' },
      });
      const deprecatedService = createMockService({
        id: 'deprecated-svc',
        ownerTeamId: team.id,
        lifecycle: 'deprecated',
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([activeService, deprecatedService]);

      await syncService.sync();

      // deactivateMissingServices should be called with only the active service ID
      const activeIds = vi.mocked(mockRepository.deactivateMissingServices).mock.calls[0][0];
      expect(activeIds).toEqual(['active-svc']);
      // deprecated-svc is NOT in activeIds, so it will be deactivated
    });

    it('filters deprecated service even with k8s annotation (combined filters)', async () => {
      const team = createMockTeam({ id: 'team-1' });
      const services = [
        createMockService({
          id: 'no-k8s',
          ownerTeamId: team.id,
          lifecycle: 'production',
          serviceMetadata: null, // Filtered by k8s rule
        }),
        createMockService({
          id: 'deprecated-with-k8s',
          ownerTeamId: team.id,
          lifecycle: 'deprecated',
          serviceMetadata: { k8sCluster: 'prod' }, // Filtered by deprecated rule
        }),
        createMockService({
          id: 'valid-service',
          ownerTeamId: team.id,
          lifecycle: 'production',
          serviceMetadata: { k8sCluster: 'prod' }, // Kept
        }),
      ];

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue(services);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(1);
      expect(upsertedServices[0].id).toBe('valid-service');
    });

    it('is case-sensitive for deprecated lifecycle', async () => {
      // Backstage uses lowercase 'deprecated', so 'Deprecated' should NOT be filtered
      const team = createMockTeam({ id: 'team-1' });
      const service = createMockService({
        id: 'wrongcase-service',
        ownerTeamId: team.id,
        lifecycle: 'Deprecated', // Wrong case - should NOT be filtered
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([service]);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices).toHaveLength(1);
      expect(upsertedServices[0].id).toBe('wrongcase-service');
    });
  });

  // ============================================================
  // Enrichment: ownerGroupId computation
  // ============================================================
  describe('ownerGroupId enrichment', () => {
    it('computes ownerGroupId from team parent', async () => {
      const parentGroup = createMockGroup({ id: 'engineering' });
      const team = createMockTeam({
        id: 'team-1',
        parentId: parentGroup.id,
      });
      const service = createMockService({
        ownerTeamId: team.id,
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listOrgGroups).mockResolvedValue([parentGroup]);
      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([service]);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices[0].ownerGroupId).toBe('engineering');
    });

    it('sets ownerGroupId to null when team has no parent', async () => {
      const team = createMockTeam({
        id: 'team-orphan',
        parentId: null,
      });
      const service = createMockService({
        ownerTeamId: team.id,
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([service]);

      await syncService.sync();

      const upsertedServices = vi.mocked(mockRepository.upsertServices).mock.calls[0][0];
      expect(upsertedServices[0].ownerGroupId).toBeNull();
    });
  });

  // ============================================================
  // Stats and status
  // ============================================================
  describe('sync stats', () => {
    it('returns OK status on success', async () => {
      vi.mocked(mockRepository.upsertGroups).mockResolvedValue({ added: 2, updated: 1 });
      vi.mocked(mockRepository.upsertServices).mockResolvedValue({ added: 5, updated: 3 });
      vi.mocked(mockRepository.deactivateMissingServices).mockResolvedValue(1);

      const stats = await syncService.sync();

      expect(stats.status).toBe('OK');
      expect(stats.services.added).toBe(5);
      expect(stats.services.updated).toBe(3);
      expect(stats.services.deactivated).toBe(1);
      expect(stats.duration).toBeGreaterThanOrEqual(0);
    });

    it('returns FAILED status on client error', async () => {
      vi.mocked(mockClient.listServices).mockRejectedValue(new Error('Backstage timeout'));

      const stats = await syncService.sync();

      expect(stats.status).toBe('FAILED');
      expect(stats.error).toContain('Backstage timeout');
    });

    it('returns FAILED status on repository error', async () => {
      const team = createMockTeam();
      const service = createMockService({
        ownerTeamId: team.id,
        serviceMetadata: { k8sCluster: 'prod' },
      });

      vi.mocked(mockClient.listTeams).mockResolvedValue([team]);
      vi.mocked(mockClient.listServices).mockResolvedValue([service]);
      vi.mocked(mockRepository.upsertServices).mockRejectedValue(new Error('DB connection lost'));

      const stats = await syncService.sync();

      expect(stats.status).toBe('FAILED');
      expect(stats.error).toContain('DB connection lost');
    });
  });

  // ============================================================
  // Repository call ordering
  // ============================================================
  describe('repository call ordering', () => {
    it('upserts groups before services (FK constraint)', async () => {
      const callOrder: string[] = [];

      vi.mocked(mockRepository.upsertGroups).mockImplementation(async () => {
        callOrder.push('upsertGroups');
        return { added: 0, updated: 0 };
      });
      vi.mocked(mockRepository.upsertServices).mockImplementation(async () => {
        callOrder.push('upsertServices');
        return { added: 0, updated: 0 };
      });

      await syncService.sync();

      const groupsIndex = callOrder.indexOf('upsertGroups');
      const servicesIndex = callOrder.indexOf('upsertServices');
      expect(groupsIndex).toBeLessThan(servicesIndex);
    });
  });
});
