// apps/api/src/catalog/clients/backstage-client.ts
// Backstage Catalog API client

import type { BackstageComponent, BackstageGroup } from './types.js';
import type { GroupInput, ServiceInput, ServiceMetadata } from '../repository/catalog-repository.js';
import { createLogger } from '../../lib/logger.js';

const logger = createLogger('backstage-client');

/**
 * Extract the simple name from a Backstage entity ref.
 * Examples:
 *   - "component:default/metadata-api" → "metadata-api"
 *   - "group:default/platform-team" → "platform-team"
 *   - "system:default/payments" → "payments"
 *   - "repository:default/repo" → "repo"
 *   - "plain-name" → "plain-name" (passthrough)
 */
function extractNameFromRef(ref: string | undefined): string | undefined {
  if (!ref) return undefined;
  const match = ref.match(/^(?:component|group|system|repository):[\w-]+\/(.+)$/);
  return match?.[1] ?? ref;
}

/**
 * Configuration for Backstage client
 */
export interface BackstageClientConfig {
  baseUrl: string;
  token?: string;
  timeout?: number;
}

/**
 * BackstageCatalogClient - Fetches and maps entities from Backstage Catalog API
 *
 * Endpoints used:
 * - /api/catalog/entities?filter=kind=Component,spec.type=service
 * - /api/catalog/entities?filter=kind=Group,spec.type=team
 * - /api/catalog/entities?filter=kind=Group,spec.type=group
 */
export class BackstageCatalogClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeout: number;

  constructor(config: BackstageClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.token = config.token ?? '';
    this.timeout = config.timeout ?? 30000;
  }

  /**
   * Fetch all services (Component, type=service)
   */
  async listServices(): Promise<ServiceInput[]> {
    const entities = await this.fetchEntities<BackstageComponent>('Component', 'service');
    return entities.map(e => this.mapComponentToService(e));
  }

  /**
   * Fetch all teams (Group, type=team)
   */
  async listTeams(): Promise<GroupInput[]> {
    const entities = await this.fetchEntities<BackstageGroup>('Group', 'team');
    return entities.map(e => this.mapGroupToInput(e, 'TEAM'));
  }

  /**
   * Fetch all org groups (Group, type=group)
   */
  async listOrgGroups(): Promise<GroupInput[]> {
    const entities = await this.fetchEntities<BackstageGroup>('Group', 'group');
    return entities.map(e => this.mapGroupToInput(e, 'GROUP'));
  }

  /**
   * Fetch entities from Backstage
   */
  private async fetchEntities<T>(kind: string, specType: string): Promise<T[]> {
    const filter = `kind=${kind},spec.type=${specType}`;
    const url = `${this.baseUrl}/api/catalog/entities?filter=${encodeURIComponent(filter)}`;

    logger.debug({ url, kind, specType }, 'Fetching from Backstage');

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      const response = await fetch(url, {
        headers: this.buildHeaders(),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Backstage API error: ${response.status} ${response.statusText}`);
      }

      const entities = await response.json() as T[];
      logger.info({ kind, specType, count: entities.length }, 'Fetched from Backstage');
      return entities;

    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Backstage request timed out');
      }
      logger.error({ error, url }, 'Failed to fetch from Backstage');
      throw error;
    }
  }

  /**
   * Map Backstage Component → ServiceInput
   * 
   * IDs are simplified to just the name (no "component:default/" prefix)
   * since all AppsFlyer services are in the default namespace.
   */
  private mapComponentToService(entity: BackstageComponent): ServiceInput {
    const namespace = entity.metadata.namespace ?? 'default';
    const annotations = entity.metadata.annotations ?? {};
    const labels = entity.metadata.labels ?? {};
    const relations = entity.relations ?? [];

    // Extract ownerTeamId from relations[ownedBy] - simplified to just name
    const ownerRelation = relations.find(r => r.type === 'ownedBy');
    const ownerTeamId = extractNameFromRef(ownerRelation?.targetRef) ?? entity.spec.owner;

    // Extract repoRef from relations[basedOn] - keep full ref for backwards compat
    const repoRelation = relations.find(r => r.type === 'basedOn' && r.targetRef.startsWith('repository:'));
    const repoRef = repoRelation?.targetRef ?? null;

    // Extract systemRef from spec.system - simplified to just name
    const systemRef = entity.spec.system ?? null;

    // Extract language from labels
    const language = labels['appsflyer.com/language'] ?? null;

    // Extract service metadata from annotations
    const serviceMetadata: ServiceMetadata = {};
    if (annotations['appsflyer.com/project-path']) {
      serviceMetadata.projectPath = annotations['appsflyer.com/project-path'];
    }
    if (annotations['appsflyer.com/project-id']) {
      serviceMetadata.projectId = annotations['appsflyer.com/project-id'];
    }
    if (annotations['appsflyer.com/project-name']) {
      // Canonical service name without deployment unit suffix (used by DataDog APM)
      serviceMetadata.projectName = annotations['appsflyer.com/project-name'];
    }
    if (annotations['kubernetes.appsflyer.com/cluster']) {
      serviceMetadata.k8sCluster = annotations['kubernetes.appsflyer.com/cluster'];
    }

    return {
      id: entity.metadata.name,  // Simplified: just the service name
      displayName: entity.metadata.title ?? entity.metadata.name,
      namespace,
      description: entity.metadata.description ?? null,
      ownerTeamId,
      ownerGroupId: null, // Computed by sync service
      systemRef,
      repoRef,
      lifecycle: entity.spec.lifecycle ?? null,
      language,
      serviceMetadata: Object.keys(serviceMetadata).length > 0 ? serviceMetadata : null,
    };
  }

  /**
   * Map Backstage Group → GroupInput
   * 
   * IDs are simplified to just the name (no "group:default/" prefix)
   * since all AppsFlyer teams/groups are in the default namespace.
   */
  private mapGroupToInput(entity: BackstageGroup, kindType: 'TEAM' | 'GROUP'): GroupInput {
    const relations = entity.relations ?? [];

    // Extract parentId from relations[childOf] or spec.parent - simplified to just name
    let parentId: string | null = null;
    const childOfRelation = relations.find(r => r.type === 'childOf');
    if (childOfRelation) {
      parentId = extractNameFromRef(childOfRelation.targetRef) ?? null;
    } else if (entity.spec.parent) {
      parentId = entity.spec.parent;
    }

    // For display name: prefer profile.displayName, then title, then name
    const displayName = entity.spec.profile?.displayName
      ?? entity.metadata.title
      ?? entity.metadata.name;

    return {
      id: entity.metadata.name,  // Simplified: just the team/group name
      kindType,
      displayName,
      parentId,
    };
  }

  /**
   * Build HTTP headers
   */
  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = { 'Accept': 'application/json' };
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    return headers;
  }

  /**
   * Health check
   */
  async healthCheck(): Promise<boolean> {
    try {
      const url = `${this.baseUrl}/api/catalog/entities?filter=kind=Component&limit=1`;
      const response = await fetch(url, {
        headers: this.buildHeaders(),
        signal: AbortSignal.timeout(5000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
