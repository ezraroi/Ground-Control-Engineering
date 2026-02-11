// apps/api/src/engine/collectors/git/git-collector.ts
// Git collector - gathers repository data using provider registry

import type { ServiceIdentity } from '../../../domain/entities/service.js';
import type { Collector, CollectorResult } from '../../../domain/interfaces/collector.js';
import type { GitData } from './types.js';
import type { GitProviderRegistry } from './registry/git-provider-registry.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('git-collector');

/**
 * GitCollector - collects repository data for a service
 * 
 * Uses GitProviderRegistry to select the appropriate provider (GitLab, GitHub, etc.)
 * based on the service's repository URL.
 */
export class GitCollector implements Collector<GitData> {
  readonly key = 'git';
  readonly name = 'Git Repository Collector';

  constructor(private readonly providerRegistry: GitProviderRegistry) {
    logger.debug('GitCollector initialized with provider registry');
  }

  async collect(service: ServiceIdentity): Promise<CollectorResult<GitData>> {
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
    const provider = this.providerRegistry.resolve(repoUrl);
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
        'Collecting git data'
      );

      // Fetch files and metadata in parallel
      const [files, metadata] = await Promise.all([
        provider.listFiles(repoUrl),
        provider.getMetadata(repoUrl),
      ]);

      // Detect common configurations from file list
      const config = this.detectConfigurations(files);

      // Fetch README and CI config content in parallel
      const [readme, ciConfig] = await Promise.all([
        this.fetchReadmeContent(provider, repoUrl, files),
        this.fetchCiConfigContent(provider, repoUrl, files),
      ]);

      const data: GitData = {
        files,
        metadata,
        config,
        readme,
        ciConfig,
      };

      logger.info(
        { serviceId: service.id, fileCount: files.length, providerId: provider.id },
        'Git data collected successfully'
      );

      return { success: true, data };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error(
        { error, serviceId: service.id, repoUrl, providerId: provider.id },
        'Git collection failed'
      );

      return {
        success: false,
        kind: 'COLLECTOR_FAILED',
        message: `Git collection failed: ${message}`,
      };
    }
  }

  /**
   * Detect common configurations from file list
   */
  private detectConfigurations(files: string[]): GitData['config'] {
    const fileSet = new Set(files.map((f) => f.toLowerCase()));

    return {
      hasGitOps: this.hasGitOpsConfig(fileSet),
      hasCodeowners: fileSet.has('codeowners') || fileSet.has('.github/codeowners'),
      hasCiConfig: this.hasCiConfig(fileSet),
    };
  }

  /**
   * Check for GitOps configuration files
   */
  private hasGitOpsConfig(files: Set<string>): boolean {
    const gitOpsIndicators = [
      'kustomization.yaml',
      'kustomization.yml',
      'helm/chart.yaml',
      'charts/',
      'argocd/',
      'flux/',
      'deploy/',
    ];

    return gitOpsIndicators.some((indicator) => {
      for (const file of files) {
        if (file.includes(indicator.toLowerCase())) {
          return true;
        }
      }
      return false;
    });
  }

  /**
   * Check for CI configuration files
   */
  private hasCiConfig(files: Set<string>): boolean {
    const ciIndicators = [
      '.gitlab-ci.yml',
      '.github/workflows/',
      'jenkinsfile',
      '.circleci/config.yml',
      '.travis.yml',
      'azure-pipelines.yml',
      '.drone.yml',
    ];

    return ciIndicators.some((indicator) => {
      for (const file of files) {
        if (file.toLowerCase().includes(indicator.toLowerCase())) {
          return true;
        }
      }
      return false;
    });
  }

  /**
   * Fetch README content for documentation checks
   * Tries common README variations (README.md, readme.md, README)
   */
  private async fetchReadmeContent(
    provider: import('./types.js').GitProvider,
    repoUrl: string,
    files: string[]
  ): Promise<GitData['readme']> {
    const readmeVariants = ['README.md', 'readme.md', 'README', 'Readme.md'];
    const filesLower = new Map(files.map((f) => [f.toLowerCase(), f]));

    // Find the first matching README file
    let readmePath: string | undefined;
    for (const variant of readmeVariants) {
      const actualPath = filesLower.get(variant.toLowerCase());
      if (actualPath) {
        readmePath = actualPath;
        break;
      }
    }

    if (!readmePath) {
      return { exists: false };
    }

    try {
      const content = await provider.readFile(repoUrl, readmePath);
      return { exists: true, content };
    } catch (error) {
      logger.warn(
        { error, repoUrl, readmePath },
        'Failed to fetch README content, marking as exists without content'
      );
      // File exists in tree but couldn't be read - still mark as exists
      return { exists: true };
    }
  }

  /**
   * Fetch CI config content (.gitlab-ci.yml) for pipeline checks
   */
  private async fetchCiConfigContent(
    provider: import('./types.js').GitProvider,
    repoUrl: string,
    files: string[]
  ): Promise<GitData['ciConfig']> {
    const ciConfigPath = '.gitlab-ci.yml';
    const filesLower = new Map(files.map((f) => [f.toLowerCase(), f]));
    const actualPath = filesLower.get(ciConfigPath.toLowerCase());

    if (!actualPath) {
      return { exists: false };
    }

    try {
      const content = await provider.readFile(repoUrl, actualPath);
      return { exists: true, content };
    } catch (error) {
      logger.warn(
        { error, repoUrl, ciConfigPath: actualPath },
        'Failed to fetch CI config content, marking as exists without content'
      );
      // File exists in tree but couldn't be read - still mark as exists
      return { exists: true };
    }
  }
}
