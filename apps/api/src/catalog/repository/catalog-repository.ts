// apps/api/src/catalog/repository/catalog-repository.ts
// Persistence layer for catalog entities (groups, services)

import type { PrismaClient } from '../../db/prisma.js';
import { createLogger } from '../../lib/logger.js';

const logger = createLogger('catalog-repository');

/**
 * Group input for upsert (teams and groups)
 */
export interface GroupInput {
  id: string;          // Simplified: "team-name" (no "group:default/" prefix)
  kindType: 'TEAM' | 'GROUP';
  displayName: string; // Human-readable name (from spec.profile.displayName or metadata.title)
  parentId: string | null;
}

/**
 * Service input for upsert
 */
export interface ServiceInput {
  id: string;           // Simplified: "service-name" (no "component:default/" prefix)
  displayName: string;  // Human-readable name (from metadata.title or metadata.name)
  namespace: string;
  description: string | null;
  ownerTeamId: string;  // Simplified: "team-name"
  ownerGroupId: string | null;
  systemRef: string | null;  // Simplified: "system-name"
  repoRef: string | null;
  lifecycle: string | null;
  language: string | null;
  serviceMetadata: ServiceMetadata | null;
}

/**
 * Service metadata stored as JSONB
 */
export interface ServiceMetadata {
  projectPath?: string;  // GitLab project path
  projectId?: string;    // GitLab project ID
  projectName?: string;  // Canonical service name without deployment unit (used by DataDog APM)
  k8sCluster?: string;   // Kubernetes cluster name
  [key: string]: string | undefined; // Index signature for Prisma JSON compatibility
}

/**
 * CatalogRepository - Database operations for catalog sync
 *
 * Responsibilities:
 * - Upsert groups (teams + groups)
 * - Upsert services
 * - Mark missing entities as inactive (soft delete)
 */
export class CatalogRepository {
  constructor(private readonly db: PrismaClient) {}

  /**
   * Upsert groups (both teams and groups in single table)
   * Uses native Prisma upsert in a batch transaction.
   */
  async upsertGroups(groups: GroupInput[]): Promise<{ added: number; updated: number }> {
    if (groups.length === 0) {
      return { added: 0, updated: 0 };
    }

    await this.db.$transaction(
      groups.map(group =>
        this.db.group.upsert({
          where: { id: group.id },
          create: {
            id: group.id,
            kindType: group.kindType,
            displayName: group.displayName,
            parentId: group.parentId,
            isActive: true,
          },
          update: {
            kindType: group.kindType,
            displayName: group.displayName,
            parentId: group.parentId,
            isActive: true,
          },
        }),
      ),
    );

    logger.debug({ count: groups.length }, 'Upserted groups');
    return { added: groups.length, updated: 0 };
  }

  /**
   * Upsert services
   * Uses native Prisma upsert in a batch transaction.
   */
  async upsertServices(services: ServiceInput[]): Promise<{ added: number; updated: number }> {
    if (services.length === 0) {
      return { added: 0, updated: 0 };
    }

    const serviceData = (service: ServiceInput) => ({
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
      serviceMetadata: service.serviceMetadata ?? undefined,
      isActive: true,
    });

    await this.db.$transaction(
      services.map(service =>
        this.db.service.upsert({
          where: { id: service.id },
          create: serviceData(service),
          update: serviceData(service),
        }),
      ),
    );

    logger.debug({ count: services.length }, 'Upserted services');
    return { added: services.length, updated: 0 };
  }

  /**
   * Mark groups not in the active set as inactive
   */
  async deactivateMissingGroups(activeIds: string[]): Promise<number> {
    const result = await this.db.group.updateMany({
      where: {
        id: { notIn: activeIds },
        isActive: true,
      },
      data: { isActive: false },
    });

    if (result.count > 0) {
      logger.info({ count: result.count }, 'Deactivated missing groups');
    }
    return result.count;
  }

  /**
   * Mark services not in the active set as inactive
   */
  async deactivateMissingServices(activeIds: string[]): Promise<number> {
    const result = await this.db.service.updateMany({
      where: {
        id: { notIn: activeIds },
        isActive: true,
      },
      data: { isActive: false },
    });

    if (result.count > 0) {
      logger.info({ count: result.count }, 'Deactivated missing services');
    }
    return result.count;
  }
}
