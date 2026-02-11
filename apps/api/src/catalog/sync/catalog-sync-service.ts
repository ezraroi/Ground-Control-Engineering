// apps/api/src/catalog/sync/catalog-sync-service.ts
// Catalog sync orchestrator - ETL from Backstage to local DB

import type { BackstageCatalogClient } from '../clients/backstage-client.js';
import type { CatalogRepository, GroupInput, ServiceInput } from '../repository/catalog-repository.js';
import { createLogger } from '../../lib/logger.js';

const logger = createLogger('catalog-sync');

/**
 * Sync statistics
 */
export interface CatalogSyncStats {
  startedAt: Date;
  completedAt: Date;
  duration: number;
  groups: { added: number; updated: number; deactivated: number };
  services: { added: number; updated: number; deactivated: number };
  status: 'OK' | 'FAILED';
  error?: string;
}

/**
 * Sync configuration
 */
export interface CatalogSyncConfig {
  intervalMs?: number;      // Default: 60 minutes
  syncOnStartup?: boolean;  // Default: true
  timeoutMs?: number;       // Default: 5 minutes
}

/**
 * Catalog health status
 */
export interface CatalogHealth {
  lastSyncAt: Date | null;
  lastSyncDuration: number | null;
  servicesCount: number;
  teamsCount: number;
  groupsCount: number;
  syncStatus: 'OK' | 'STALE' | 'FAILED' | 'UNKNOWN';
}

/**
 * CatalogSyncService - Orchestrates sync from Backstage to local DB
 *
 * Flow:
 * 1. Fetch groups (type=group) from Backstage
 * 2. Fetch teams (type=team) from Backstage
 * 3. Fetch services from Backstage
 * 4. Filter services:
 *    - Only keep those with k8s cluster annotation (real deployable services)
 *    - Exclude services with lifecycle: 'deprecated'
 * 5. Compute ownerGroupId (team's parent)
 * 6. Upsert to DB via repository
 * 7. Soft-delete missing/filtered entities
 */
export class CatalogSyncService {
  private readonly client: BackstageCatalogClient;
  private readonly repository: CatalogRepository;
  private readonly config: Required<CatalogSyncConfig>;
  private intervalHandle?: NodeJS.Timeout;
  private lastSyncStats?: CatalogSyncStats;

  constructor(
    client: BackstageCatalogClient,
    repository: CatalogRepository,
    config?: CatalogSyncConfig
  ) {
    this.client = client;
    this.repository = repository;
    this.config = {
      intervalMs: config?.intervalMs ?? 60 * 60 * 1000,
      syncOnStartup: config?.syncOnStartup ?? true,
      timeoutMs: config?.timeoutMs ?? 5 * 60 * 1000,
    };
  }

  /**
   * Start sync service
   */
  async start(): Promise<void> {
    logger.info({ config: this.config }, 'Starting catalog sync service');

    if (this.config.syncOnStartup) {
      logger.info('Running initial catalog sync...');
      await this.sync();
    }

    this.intervalHandle = setInterval(async () => {
      try {
        await this.sync();
      } catch (error) {
        logger.error({ error }, 'Periodic sync failed');
      }
    }, this.config.intervalMs);

    logger.info({ intervalMs: this.config.intervalMs }, 'Catalog sync scheduled');
  }

  /**
   * Stop sync service
   */
  stop(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = undefined;
      logger.info('Catalog sync service stopped');
    }
  }

  /**
   * Run a single sync
   */
  async sync(): Promise<CatalogSyncStats> {
    const startedAt = new Date();
    const stats: CatalogSyncStats = {
      startedAt,
      completedAt: startedAt,
      duration: 0,
      groups: { added: 0, updated: 0, deactivated: 0 },
      services: { added: 0, updated: 0, deactivated: 0 },
      status: 'OK',
    };

    try {
      logger.info('Starting catalog sync');

      // 1. Fetch from Backstage
      const [orgGroups, teams, rawServices] = await Promise.all([
        this.client.listOrgGroups(),
        this.client.listTeams(),
        this.client.listServices(),
      ]);

      // 2. Filter services:
      // - Must have k8s cluster annotation (real deployable services)
      // - Must not have deprecated lifecycle (services to be removed)
      const services = rawServices.filter(s => 
        s.serviceMetadata?.k8sCluster && 
        s.lifecycle !== 'deprecated'
      );

      const filteredByK8s = rawServices.filter(s => !s.serviceMetadata?.k8sCluster).length;
      const filteredByDeprecated = rawServices.filter(s => 
        s.serviceMetadata?.k8sCluster && s.lifecycle === 'deprecated'
      ).length;

      if (filteredByK8s > 0 || filteredByDeprecated > 0) {
        logger.info(
          { 
            total: rawServices.length, 
            filteredByK8s, 
            filteredByDeprecated, 
            kept: services.length 
          },
          'Filtered services'
        );
      }

      logger.info(
        { orgGroups: orgGroups.length, teams: teams.length, services: services.length },
        'Fetched entities from Backstage'
      );

      // 3. Combine groups and teams
      const allGroups: GroupInput[] = [...orgGroups, ...teams];

      // 4. Build team → parent lookup for ownerGroupId computation
      const teamParentMap = new Map<string, string | null>();
      for (const team of teams) {
        teamParentMap.set(team.id, team.parentId);
      }

      // 5. Enrich services with ownerGroupId
      const enrichedServices: ServiceInput[] = services.map(service => ({
        ...service,
        ownerGroupId: teamParentMap.get(service.ownerTeamId) ?? null,
      }));

      // 6. Upsert groups (order matters: groups first, then teams for FK)
      // First upsert org groups (they may be parents)
      const groupResult = await this.repository.upsertGroups(orgGroups);
      // Then upsert teams (they reference org groups)
      const teamResult = await this.repository.upsertGroups(teams);

      stats.groups.added = groupResult.added + teamResult.added;
      stats.groups.updated = groupResult.updated + teamResult.updated;

      // 7. Upsert services
      const serviceResult = await this.repository.upsertServices(enrichedServices);
      stats.services.added = serviceResult.added;
      stats.services.updated = serviceResult.updated;

      // 8. Deactivate missing/filtered entities
      const activeGroupIds = allGroups.map(g => g.id);
      const activeServiceIds = services.map(s => s.id);

      stats.groups.deactivated = await this.repository.deactivateMissingGroups(activeGroupIds);
      stats.services.deactivated = await this.repository.deactivateMissingServices(activeServiceIds);

      stats.completedAt = new Date();
      stats.duration = stats.completedAt.getTime() - startedAt.getTime();

      logger.info({ stats }, 'Catalog sync completed');

    } catch (error) {
      stats.status = 'FAILED';
      stats.error = error instanceof Error ? error.message : String(error);
      stats.completedAt = new Date();
      stats.duration = stats.completedAt.getTime() - startedAt.getTime();

      logger.error({ error, stats }, 'Catalog sync failed');
    }

    this.lastSyncStats = stats;
    return stats;
  }

  /**
   * Get last sync stats
   */
  getLastSyncStats(): CatalogSyncStats | undefined {
    return this.lastSyncStats;
  }

  /**
   * Get catalog health
   */
  getHealth(): CatalogHealth {
    const stats = this.lastSyncStats;

    if (!stats) {
      return {
        lastSyncAt: null,
        lastSyncDuration: null,
        servicesCount: 0,
        teamsCount: 0,
        groupsCount: 0,
        syncStatus: 'UNKNOWN',
      };
    }

    const staleThreshold = this.config.intervalMs * 2;
    const timeSinceSync = Date.now() - stats.completedAt.getTime();

    let syncStatus: CatalogHealth['syncStatus'];
    if (stats.status === 'FAILED') {
      syncStatus = 'FAILED';
    } else if (timeSinceSync > staleThreshold) {
      syncStatus = 'STALE';
    } else {
      syncStatus = 'OK';
    }

    return {
      lastSyncAt: stats.completedAt,
      lastSyncDuration: stats.duration,
      servicesCount: stats.services.added + stats.services.updated,
      teamsCount: stats.groups.added + stats.groups.updated, // Approximation
      groupsCount: stats.groups.added + stats.groups.updated,
      syncStatus,
    };
  }
}
