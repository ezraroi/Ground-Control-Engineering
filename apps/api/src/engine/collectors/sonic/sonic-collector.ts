// apps/api/src/engine/collectors/sonic/sonic-collector.ts
// Sonic collector - gathers Sonic namespace configuration and dependency data

import type { ServiceIdentity } from '../../../domain/entities/service.js';
import type { Collector, CollectorResult } from '../../../domain/interfaces/collector.js';
import type { SonicData, SonicDependency } from './types.js';
import type { GitProviderRegistry } from '../git/registry/git-provider-registry.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('sonic-collector');

/** Path to Sonic namespace config in repo */
const SONIC_CONFIG_PATH = '.af/namespaces/default.json';

/**
 * Regex patterns to extract dependency info from join URLs
 * 
 * URL formats:
 * - Services: .../namespaces/services/{name}/default.json
 * - Resources: .../namespaces/resources/{name}/default.json
 */
const DEPENDENCY_PATTERNS = {
  service: /namespaces\/services\/([^/]+)\/[^/]+\.json$/,
  resource: /namespaces\/resources\/([^/]+)\/[^/]+\.json$/,
};

/**
 * SonicCollector - collects Sonic namespace configuration for a service
 * 
 * Parses .af/namespaces/default.json to extract:
 * - Basic config (team, namespace, envType)
 * - Dependency analysis from join array
 * - Vulnerability score calculation
 */
export class SonicCollector implements Collector<SonicData> {
  readonly key = 'sonic';
  readonly name = 'Sonic Namespace Collector';

  constructor(private readonly gitProviderRegistry: GitProviderRegistry) {
    logger.debug('SonicCollector initialized');
  }

  async collect(service: ServiceIdentity): Promise<CollectorResult<SonicData>> {
    const { repoUrl } = service;

    // Check if repo URL is configured
    if (!repoUrl) {
      logger.debug({ serviceId: service.id }, 'Service has no repository URL');
      return {
        success: false,
        kind: 'NOT_APPLICABLE',
        message: 'Service has no repository URL configured',
      };
    }

    // Find a provider that can handle this URL
    const provider = this.gitProviderRegistry.resolve(repoUrl);
    if (!provider) {
      logger.debug({ serviceId: service.id, repoUrl }, 'No git provider found for URL');
      return {
        success: false,
        kind: 'NOT_APPLICABLE',
        message: `No git provider configured for repository URL: ${repoUrl}`,
      };
    }

    try {
      logger.debug(
        { serviceId: service.id, repoUrl, providerId: provider.id },
        'Collecting Sonic namespace data'
      );

      // Try to read the Sonic config file
      let configContent: string;
      try {
        configContent = await provider.readFile(repoUrl, SONIC_CONFIG_PATH);
      } catch {
        // File doesn't exist - service has no Sonic namespace config
        // Return NOT_APPLICABLE so telemetry shows as missing (not fake zeros)
        logger.debug(
          { serviceId: service.id, repoUrl },
          'Sonic namespace config not found - service has no Sonic configured'
        );
        return {
          success: false,
          kind: 'NOT_APPLICABLE',
          message: 'Sonic namespace config not found (.af/namespaces/default.json)',
        };
      }

      // Parse the config
      const config = this.parseConfig(configContent);
      if (!config) {
        logger.warn(
          { serviceId: service.id, repoUrl },
          'Failed to parse Sonic namespace config'
        );
        return {
          success: false,
          kind: 'COLLECTOR_FAILED',
          message: 'Failed to parse Sonic namespace config (invalid JSON)',
        };
      }

      // Extract dependencies from join array (with type guard)
      const joinArray = Array.isArray(config.join) ? config.join : [];
      const dependencies = this.extractDependencies(joinArray);

      // Calculate vulnerability score
      const vulnerabilityScore = this.calculateVulnerabilityScore(dependencies);

      const data: SonicData = {
        hasNamespaceConfig: true,
        namespace: typeof config.namespace === 'string' ? config.namespace : undefined,
        team: typeof config.team === 'string' ? config.team : undefined,
        envType: typeof config.envType === 'string' ? config.envType : undefined,
        dependencies,
        vulnerabilityScore,
      };

      logger.info(
        {
          serviceId: service.id,
          dependencyCount: dependencies.total,
          vulnerabilityScore,
        },
        'Sonic data collected successfully'
      );

      return { success: true, data };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error(
        { error, serviceId: service.id, repoUrl },
        'Sonic collection failed'
      );

      return {
        success: false,
        kind: 'COLLECTOR_FAILED',
        message: `Sonic collection failed: ${message}`,
      };
    }
  }

  /**
   * Parse Sonic config JSON
   * Returns null if parsing fails
   */
  private parseConfig(content: string): Record<string, unknown> | null {
    try {
      return JSON.parse(content) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  /**
   * Extract dependencies from join array
   */
  private extractDependencies(joinUrls: unknown[]): SonicData['dependencies'] {
    const services: SonicDependency[] = [];
    const resources: SonicDependency[] = [];

    for (const url of joinUrls) {
      if (typeof url !== 'string') continue;

      const dependency = this.parseDependencyUrl(url);
      if (dependency) {
        if (dependency.type === 'service') {
          services.push(dependency);
        } else {
          resources.push(dependency);
        }
      }
    }

    return {
      services,
      resources,
      total: services.length + resources.length,
      serviceCount: services.length,
      resourceCount: resources.length,
    };
  }

  /**
   * Parse a join URL to extract dependency info
   */
  private parseDependencyUrl(url: string): SonicDependency | null {
    // Try service pattern first
    const serviceMatch = url.match(DEPENDENCY_PATTERNS.service);
    if (serviceMatch) {
      return {
        name: serviceMatch[1],
        type: 'service',
        url,
      };
    }

    // Try resource pattern
    const resourceMatch = url.match(DEPENDENCY_PATTERNS.resource);
    if (resourceMatch) {
      return {
        name: resourceMatch[1],
        type: 'resource',
        url,
      };
    }

    // Unknown URL format - log and skip
    logger.debug({ url }, 'Unknown dependency URL format, skipping');
    return null;
  }

  /**
   * Calculate vulnerability score using Sonic's formula
   * 
   * Formula: (direct_services × 3) + (direct_resources × 2)
   * 
   * Note: We only calculate based on direct dependencies since
   * fetching indirect deps would require recursive API calls.
   */
  private calculateVulnerabilityScore(deps: SonicData['dependencies']): number {
    return (deps.serviceCount * 3) + (deps.resourceCount * 2);
  }
}
