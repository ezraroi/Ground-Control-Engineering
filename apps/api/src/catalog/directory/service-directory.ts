// apps/api/src/catalog/directory/service-directory.ts
// Read-only service directory for scan workers and API

import type { PrismaClient } from '../../db/prisma.js';

/**
 * Service identity returned by directory (matches domain model)
 */
export interface ServiceIdentity {
  id: string;
  displayName: string;
  namespace: string;
  description: string | null;
  ownerTeamId: string;
  ownerGroupId: string | null;
  systemRef: string | null;
  repoRef: string | null;
  lifecycle: string | null;
  language: string | null;
  serviceMetadata: Record<string, string> | null;
}

/**
 * Team identity
 */
export interface TeamIdentity {
  id: string;
  displayName: string;
  parentId: string | null;
}

/**
 * Group identity
 */
export interface GroupIdentity {
  id: string;
  displayName: string;
  parentId: string | null;
}

/**
 * Filter options for listing services
 */
export interface ListServicesFilter {
  teamId?: string;
  groupId?: string;
  lifecycle?: string;
  language?: string;
  limit?: number;
  offset?: number;
}

/**
 * ServiceDirectory - Read-only resolver for catalog entities
 *
 * Used by:
 * - Scan workers (get service metadata for context building)
 * - API controllers (list/get services and teams)
 */
export class ServiceDirectory {
  constructor(private readonly db: PrismaClient) {}

  /**
   * Get service by ID
   */
  async getService(serviceId: string): Promise<ServiceIdentity | null> {
    const service = await this.db.service.findUnique({
      where: { id: serviceId },
    });

    if (!service || !service.isActive) {
      return null;
    }

    return this.mapService(service);
  }

  /**
   * Get service by ID, throw if not found
   */
  async getServiceOrThrow(serviceId: string): Promise<ServiceIdentity> {
    const service = await this.getService(serviceId);
    if (!service) {
      throw new ServiceNotFoundError(serviceId);
    }
    return service;
  }

  /**
   * List services with filters
   */
  async listServices(filter?: ListServicesFilter): Promise<ServiceIdentity[]> {
    const services = await this.db.service.findMany({
      where: {
        isActive: true,
        ownerTeamId: filter?.teamId,
        ownerGroupId: filter?.groupId,
        lifecycle: filter?.lifecycle,
        language: filter?.language,
      },
      take: filter?.limit ?? 100,
      skip: filter?.offset ?? 0,
      orderBy: { displayName: 'asc' },
    });

    return services.map(s => this.mapService(s));
  }

  /**
   * Count services matching filter
   */
  async countServices(filter?: ListServicesFilter): Promise<number> {
    return this.db.service.count({
      where: {
        isActive: true,
        ownerTeamId: filter?.teamId,
        ownerGroupId: filter?.groupId,
        lifecycle: filter?.lifecycle,
        language: filter?.language,
      },
    });
  }

  /**
   * Count teams that own at least one active service.
   * This is the honest count — teams Ground Control can actually "see".
   */
  async countTeamsWithActiveServices(): Promise<number> {
    const groups = await this.db.service.groupBy({
      by: ['ownerTeamId'],
      where: { isActive: true },
      _count: { id: true },
    });
    // groupBy returns null ownerTeamId rows — exclude them
    return groups.filter(g => g.ownerTeamId !== null).length;
  }

  /**
   * Count active services grouped by owning team (single query).
   * Used as the honest denominator for coverage and momentum calculations.
   */
  async countServicesByTeam(): Promise<Map<string, number>> {
    const groups = await this.db.service.groupBy({
      by: ['ownerTeamId'],
      where: { isActive: true },
      _count: { id: true },
    });

    const map = new Map<string, number>();
    for (const g of groups) {
      if (g.ownerTeamId) {
        map.set(g.ownerTeamId, g._count.id);
      }
    }
    return map;
  }

  /**
   * Get all active service IDs (for bulk scan scheduling)
   */
  async getAllServiceIds(): Promise<string[]> {
    const services = await this.db.service.findMany({
      where: { isActive: true },
      select: { id: true },
    });
    return services.map(s => s.id);
  }

  /**
   * Get team by ID
   */
  async getTeam(teamId: string): Promise<TeamIdentity | null> {
    const team = await this.db.group.findUnique({
      where: { id: teamId },
    });

    if (!team || !team.isActive || team.kindType !== 'TEAM') {
      return null;
    }

    return {
      id: team.id,
      displayName: team.displayName,
      parentId: team.parentId,
    };
  }

  /**
   * List all active teams
   */
  async listTeams(): Promise<TeamIdentity[]> {
    const teams = await this.db.group.findMany({
      where: { isActive: true, kindType: 'TEAM' },
      orderBy: { displayName: 'asc' },
    });

    return teams.map(t => ({
      id: t.id,
      displayName: t.displayName,
      parentId: t.parentId,
    }));
  }

  /**
   * Get group by ID
   */
  async getGroup(groupId: string): Promise<GroupIdentity | null> {
    const group = await this.db.group.findUnique({
      where: { id: groupId },
    });

    if (!group || !group.isActive || group.kindType !== 'GROUP') {
      return null;
    }

    return {
      id: group.id,
      displayName: group.displayName,
      parentId: group.parentId,
    };
  }

  /**
   * List all active groups
   */
  async listGroups(): Promise<GroupIdentity[]> {
    const groups = await this.db.group.findMany({
      where: { isActive: true, kindType: 'GROUP' },
      orderBy: { displayName: 'asc' },
    });

    return groups.map(g => ({
      id: g.id,
      displayName: g.displayName,
      parentId: g.parentId,
    }));
  }

  /**
   * Get services by team
   */
  async getServicesByTeam(teamId: string): Promise<ServiceIdentity[]> {
    return this.listServices({ teamId });
  }

  /**
   * Get services by group
   */
  async getServicesByGroup(groupId: string): Promise<ServiceIdentity[]> {
    return this.listServices({ groupId });
  }

  /**
   * Map DB service to ServiceIdentity
   */
  private mapService(service: {
    id: string;
    displayName: string;
    namespace: string;
    description: string | null;
    ownerTeamId: string;
    ownerGroupId: string | null;
    systemRef: string | null;
    repoRef: string | null;
    lifecycle: string | null;
    language: string | null;
    serviceMetadata: unknown;
  }): ServiceIdentity {
    return {
      id: service.id,
      displayName: service.displayName,
      namespace: service.namespace,
      description: service.description,
      ownerTeamId: service.ownerTeamId,
      ownerGroupId: service.ownerGroupId,
      systemRef: service.systemRef,
      repoRef: service.repoRef,
      lifecycle: service.lifecycle,
      language: service.language,
      serviceMetadata: service.serviceMetadata as Record<string, string> | null,
    };
  }
}

/**
 * Error thrown when service not found
 */
export class ServiceNotFoundError extends Error {
  constructor(public readonly serviceId: string) {
    super(`Service not found: ${serviceId}`);
    this.name = 'ServiceNotFoundError';
  }
}
