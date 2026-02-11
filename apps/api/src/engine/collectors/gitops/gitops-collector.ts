// apps/api/src/engine/collectors/gitops/gitops-collector.ts
// GitOps collector - parses K8s manifests from Git repository

import type { ServiceIdentity } from '../../../domain/entities/service.js';
import type { Collector, CollectorResult } from '../../../domain/interfaces/collector.js';
import type { GitProviderRegistry } from '../git/registry/git-provider-registry.js';
import type {
  GitOpsData,
  GitOpsCollectorConfig,
  GitOpsAnalysis,
  K8sResource,
  K8sWorkloadManifest,
  K8sConfigMapManifest,
  K8sSecretManifest,
  WorkloadType,
  AutoscalerType,
  ContainerImageInfo,
  ContainerResources,
} from './types.js';
import { DEFAULT_GITOPS_CONFIG } from './types.js';
import { parseYamlMultiDoc } from './parsers/yaml-parser.js';
import { parseK8sResources, categorizeResources } from './parsers/k8s-manifest-parser.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('gitops-collector');

/**
 * Result of manifest path discovery
 */
type ManifestDiscoveryResult =
  | {
      found: true;
      searchBase: string;
      basePath: string;
      environment: string;
      region: string;
      message: string;
    }
  | {
      found: false;
      searchBase: string;
      message: string;
    };

/**
 * GitOpsCollector - collects and parses K8s manifests from Git repository
 *
 * Discovers manifest files using the GitOps convention:
 * .af/deployments/{service.name}/environments/{env}/{region}/*.yaml
 *
 * Automatically discovers available environments/regions - no hardcoded paths.
 */
export class GitOpsCollector implements Collector<GitOpsData> {
  readonly key = 'gitops';
  readonly name = 'GitOps Manifest Collector';

  private readonly config: GitOpsCollectorConfig;

  constructor(
    private readonly providerRegistry: GitProviderRegistry,
    config?: Partial<GitOpsCollectorConfig>
  ) {
    this.config = { ...DEFAULT_GITOPS_CONFIG, ...config };
    logger.debug({ config: this.config }, 'GitOpsCollector initialized');
  }

  async collect(service: ServiceIdentity): Promise<CollectorResult<GitOpsData>> {
    const { repoUrl, id: serviceId } = service;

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
    const provider = this.providerRegistry.resolve(repoUrl);
    if (!provider) {
      logger.debug({ serviceId: service.id, repoUrl }, 'No git provider found for URL');
      return {
        success: false,
        kind: 'NOT_APPLICABLE',
        message: `No git provider configured for repository URL: ${repoUrl}`,
      };
    }

    // Discover the manifest path (environment/region) dynamically
    const discoveryResult = await this.discoverManifestPath(provider, repoUrl, serviceId);

    if (!discoveryResult.found) {
      logger.debug(
        { serviceId: service.id, searchBase: discoveryResult.searchBase },
        'No GitOps manifest path discovered'
      );
      return {
        success: false,
        kind: 'NOT_APPLICABLE',
        message: discoveryResult.message,
      };
    }

    const { basePath, environment, region } = discoveryResult;

    try {
      logger.debug(
        { serviceId: service.id, repoUrl, basePath, environment, region, providerId: provider.id },
        'Collecting GitOps manifests from discovered path'
      );

      // List files in the discovered manifest directory
      let files: string[];
      try {
        files = await provider.listFilesInPath(repoUrl, basePath);
      } catch (error) {
        // Directory might not exist (race condition or permission issue)
        logger.debug({ error, basePath }, 'Failed to list manifest directory');
        return {
          success: false,
          kind: 'NOT_APPLICABLE',
          message: `GitOps manifest directory not found: ${basePath}`,
        };
      }

      // Filter to YAML files only
      const yamlFiles = files.filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'));

      if (yamlFiles.length === 0) {
        logger.debug({ basePath }, 'No YAML files found in manifest directory');
        return {
          success: false,
          kind: 'NOT_APPLICABLE',
          message: `No YAML manifests found in: ${basePath}`,
        };
      }

      // Read all YAML files
      const fileContents = await provider.readFiles(repoUrl, yamlFiles);

      // Parse all manifests
      const { resources, parseErrors } = this.parseAllManifests(fileContents);

      // Categorize resources by kind
      const { workloads, configMaps, secrets, services } = categorizeResources(resources);

      // Build analysis
      const analysis = this.buildAnalysis(workloads, configMaps, secrets, resources);

      const data: GitOpsData = {
        basePath,
        environment,
        region,
        collectedAt: new Date().toISOString(),
        resources,
        workloads,
        configMaps,
        secrets,
        services,
        analysis,
        manifestFiles: yamlFiles,
        parseErrors,
      };

      logger.info(
        {
          serviceId: service.id,
          manifestCount: yamlFiles.length,
          resourceCount: resources.length,
          workloadType: analysis.workloadType,
        },
        'GitOps manifests collected successfully'
      );

      return { success: true, data };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error({ error, serviceId: service.id, repoUrl, basePath }, 'GitOps collection failed');

      return {
        success: false,
        kind: 'COLLECTOR_FAILED',
        message: `GitOps collection failed: ${message}`,
      };
    }
  }

  /**
   * Discover the manifest path by exploring the directory structure.
   *
   * Searches: .af/deployments/{serviceId}/environments/{env}/{region}
   *
   * Strategy:
   * 1. List available environments under .af/deployments/{serviceId}/environments/
   * 2. Prioritize configured environment (default: production), fallback to first available
   * 3. Within chosen environment, find first available region
   *
   * This allows services on different environments (platform, staging, etc.)
   * to be discovered without hardcoding paths.
   */
  private async discoverManifestPath(
    provider: { listFilesInPath: (repoUrl: string, path: string) => Promise<string[]> },
    repoUrl: string,
    serviceId: string
  ): Promise<ManifestDiscoveryResult> {
    const serviceEnvsPath = `${this.config.basePath}/${serviceId}/environments`;

    try {
      // List all files under the environments directory to discover structure
      const allFiles = await provider.listFilesInPath(repoUrl, serviceEnvsPath);

      if (allFiles.length === 0) {
        return {
          found: false,
          searchBase: serviceEnvsPath,
          message: `No environments found at: ${serviceEnvsPath}`,
        };
      }

      // Extract unique environment/region combinations from file paths
      // File paths look like: .af/deployments/svc/environments/production/euw1/deployment.yaml
      const envRegions = this.extractEnvRegions(allFiles, serviceEnvsPath);

      if (envRegions.length === 0) {
        return {
          found: false,
          searchBase: serviceEnvsPath,
          message: `No valid environment/region structure found under: ${serviceEnvsPath}`,
        };
      }

      // Select best match: prefer configured environment, else first available
      const selected = this.selectEnvRegion(envRegions);

      logger.debug(
        { serviceId, available: envRegions, selected },
        'Discovered GitOps environments'
      );

      return {
        found: true,
        searchBase: serviceEnvsPath,
        basePath: `${serviceEnvsPath}/${selected.environment}/${selected.region}`,
        environment: selected.environment,
        region: selected.region,
        message: 'ok',
      };
    } catch (error) {
      // Directory doesn't exist at all
      logger.debug({ error, serviceEnvsPath }, 'Failed to discover environments');
      return {
        found: false,
        searchBase: serviceEnvsPath,
        message: `GitOps environments directory not found: ${serviceEnvsPath}`,
      };
    }
  }

  /**
   * Extract unique environment/region pairs from file paths
   */
  private extractEnvRegions(
    files: string[],
    basePrefix: string
  ): Array<{ environment: string; region: string }> {
    const seen = new Set<string>();
    const results: Array<{ environment: string; region: string }> = [];

    for (const file of files) {
      // Remove base prefix to get relative path: production/euw1/deployment.yaml
      const relative = file.startsWith(basePrefix + '/')
        ? file.slice(basePrefix.length + 1)
        : file.slice(basePrefix.length);

      const parts = relative.split('/');
      // Need at least: environment/region/file.yaml
      if (parts.length >= 3) {
        const environment = parts[0];
        const region = parts[1];
        const key = `${environment}/${region}`;

        if (!seen.has(key)) {
          seen.add(key);
          results.push({ environment, region });
        }
      }
    }

    return results;
  }

  /**
   * Select the best environment/region pair
   *
   * Priority:
   * 1. Matches configured environment (e.g., production)
   * 2. First available otherwise
   */
  private selectEnvRegion(
    options: Array<{ environment: string; region: string }>
  ): { environment: string; region: string } {
    // Try to find configured environment
    const preferred = options.find((o) => o.environment === this.config.environment);
    if (preferred) {
      return preferred;
    }

    // Fallback to first available
    return options[0];
  }

  /**
   * Parse all manifest files and collect resources
   */
  private parseAllManifests(fileContents: Map<string, string>): {
    resources: K8sResource[];
    parseErrors: Array<{ file: string; error: string }>;
  } {
    const allResources: K8sResource[] = [];
    const parseErrors: Array<{ file: string; error: string }> = [];

    for (const [filePath, content] of fileContents) {
      const result = parseYamlMultiDoc(content, filePath);

      if (!result.success) {
        parseErrors.push({ file: filePath, error: result.error ?? 'Parse failed' });
        continue;
      }

      const resources = parseK8sResources(result.documents);
      allResources.push(...resources);

      logger.debug(
        { filePath, documentCount: result.documents.length, resourceCount: resources.length },
        'Parsed manifest file'
      );
    }

    return { resources: allResources, parseErrors };
  }

  /**
   * Build analysis from categorized resources
   */
  private buildAnalysis(
    workloads: K8sWorkloadManifest[],
    configMaps: K8sConfigMapManifest[],
    secrets: K8sSecretManifest[],
    resources: K8sResource[]
  ): GitOpsAnalysis {
    // Determine workload type
    let workloadType: WorkloadType = 'none';
    let workloadName: string | null = null;
    let hasReadinessProbe = false;
    let hasLivenessProbe = false;
    let containerImages: ContainerImageInfo[] = [];

    if (workloads.length > 0) {
      // Prefer Rollout over Deployment if both exist
      const rollout = workloads.find((w) => w.kind === 'Rollout');
      const deployment = workloads.find((w) => w.kind === 'Deployment');
      const primaryWorkload = rollout ?? deployment;

      if (primaryWorkload) {
        workloadType = primaryWorkload.kind;
        workloadName = primaryWorkload.name;
        hasReadinessProbe = primaryWorkload.hasReadinessProbe;
        hasLivenessProbe = primaryWorkload.hasLivenessProbe;
        containerImages = primaryWorkload.containerImages;
      }
    }

    // Detect main container and its image/resources
    const mainContainerImage = containerImages.find((c) => c.containerName === 'main') ?? null;
    const hasMainContainer = mainContainerImage !== null;

    // Get main container resources from primary workload
    let mainContainerResources: ContainerResources | null = null;
    let hasMainCpuRequest = false;
    let hasMainMemoryRequest = false;

    if (workloads.length > 0) {
      const rollout = workloads.find((w) => w.kind === 'Rollout');
      const deployment = workloads.find((w) => w.kind === 'Deployment');
      const primaryWorkload = rollout ?? deployment;

      if (primaryWorkload) {
        mainContainerResources = primaryWorkload.containerResources.find(
          (c) => c.containerName === 'main'
        ) ?? null;

        if (mainContainerResources) {
          hasMainCpuRequest = mainContainerResources.requests?.cpu !== undefined;
          hasMainMemoryRequest = mainContainerResources.requests?.memory !== undefined;
        }
      }
    }

    // Detect autoscaler (HPA or KEDA ScaledObject)
    let autoscalerType: AutoscalerType = 'none';
    let autoscalerName: string | null = null;

    // Prefer HPA over ScaledObject if both exist (HPA is standard K8s)
    const hpa = resources.find((r) => r.kind === 'HorizontalPodAutoscaler');
    const scaledObject = resources.find((r) => r.kind === 'ScaledObject');

    if (hpa) {
      autoscalerType = 'HorizontalPodAutoscaler';
      autoscalerName = hpa.name;
    } else if (scaledObject) {
      autoscalerType = 'ScaledObject';
      autoscalerName = scaledObject.name;
    }

    const hasAutoscaler = autoscalerType !== 'none';

    // Collect all ConfigMap and Secret names
    const configMapsDefined = configMaps.map((cm) => cm.name);
    const secretsDefined = secrets.map((s) => s.name);

    // Collect all references from workloads
    const configMapsReferenced = new Set<string>();
    const secretsReferenced = new Set<string>();

    for (const workload of workloads) {
      for (const ref of workload.configMapRefs) {
        configMapsReferenced.add(ref.configMapName);
      }
      for (const ref of workload.secretRefs) {
        secretsReferenced.add(ref.secretName);
      }
    }

    const configMapsReferencedArray = Array.from(configMapsReferenced);
    const secretsReferencedArray = Array.from(secretsReferenced);

    // Calculate orphaned and external
    const configMapDefinedSet = new Set(configMapsDefined);
    const _secretDefinedSet = new Set(secretsDefined);

    const configMapsOrphaned = configMapsDefined.filter((cm) => !configMapsReferenced.has(cm));
    const configMapsExternal = configMapsReferencedArray.filter((cm) => !configMapDefinedSet.has(cm));

    // Determine if config is externalized
    const hasExternalizedConfig =
      configMapsReferencedArray.length > 0 || secretsReferencedArray.length > 0;

    return {
      workloadType,
      workloadName,
      configMapsDefined,
      configMapsReferenced: configMapsReferencedArray,
      configMapsOrphaned,
      configMapsExternal,
      secretsDefined,
      secretsReferenced: secretsReferencedArray,
      hasExternalizedConfig,
      hasReadinessProbe,
      hasLivenessProbe,
      hasAutoscaler,
      autoscalerType,
      autoscalerName,
      hasMainContainer,
      mainContainerImage,
      containerImages,
      mainContainerResources,
      hasMainCpuRequest,
      hasMainMemoryRequest,
    };
  }
}
