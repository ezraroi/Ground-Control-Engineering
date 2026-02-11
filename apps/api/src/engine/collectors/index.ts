// apps/api/src/engine/collectors/index.ts
// Collector module exports and registration

import { CollectorRegistry } from '../registries/collector-registry.js';
import { GitCollector } from './git/git-collector.js';
import { GitProviderRegistry } from './git/registry/git-provider-registry.js';
import { GitLabProvider } from './git/providers/gitlab/gitlab-provider.js';
import { GitLabClient } from './git/providers/gitlab/gitlab-client.js';
import { GitOpsCollector } from './gitops/gitops-collector.js';
import { SonicCollector } from './sonic/sonic-collector.js';
import { DatadogCollector } from './datadog/datadog-collector.js';
import { CiCollector } from './ci/ci-collector.js';
import type { GitLabConfig } from './git/types.js';
import type { DatadogCollectorConfig, DatadogClientConfig } from './datadog/types.js';
import { createLogger } from '../../lib/logger.js';

export * from './git/index.js';
export * from './gitops/index.js';
export * from './sonic/index.js';
export * from './datadog/index.js';
export * from './ci/index.js';

const logger = createLogger('collectors');

/**
 * Git collector configuration from environment
 */
export interface GitCollectorConfig {
  gitlab?: GitLabConfig;
  // Future: github?: GitHubConfig;
}

/**
 * Build git collector configuration from environment variables
 */
export function buildGitCollectorConfig(): GitCollectorConfig {
  const config: GitCollectorConfig = {};

  // GitLab configuration
  const gitlabUrl = process.env.GITLAB_URL;
  const gitlabToken = process.env.GITLAB_TOKEN;

  if (gitlabUrl && gitlabToken) {
    config.gitlab = {
      url: gitlabUrl,
      token: gitlabToken,
    };
    logger.debug({ url: gitlabUrl }, 'GitLab configuration loaded');
  } else if (gitlabUrl || gitlabToken) {
    logger.warn('Partial GitLab configuration: both GITLAB_URL and GITLAB_TOKEN are required');
  }

  return config;
}

/**
 * Create GitProviderRegistry with configured providers
 */
export function createGitProviderRegistry(config: GitCollectorConfig): GitProviderRegistry {
  const registry = new GitProviderRegistry();

  // Register GitLab provider if configured
  if (config.gitlab) {
    registry.register(new GitLabProvider(config.gitlab));
    logger.info({ url: config.gitlab.url }, 'GitLab provider registered');
  }

  // Future: Register GitHub provider if configured
  // if (config.github) {
  //   registry.register(new GitHubProvider(config.github));
  // }

  if (!registry.hasProviders()) {
    logger.warn('No git providers configured - git collection will return NOT_APPLICABLE');
  }

  return registry;
}

/**
 * Build Datadog collector configuration from environment variables
 * 
 * Environment variables:
 * - DD_API_KEY: Datadog API key (required)
 * - DD_APP_KEY: Datadog Application key (required)
 * - DD_SITE: Datadog site (default: 'datadoghq.eu')
 * - DD_APM_ENV: APM environment for service dependencies API (default: 'prod')
 */
export function buildDatadogConfig(): DatadogCollectorConfig | null {
  const apiKey = process.env.DD_API_KEY;
  const appKey = process.env.DD_APP_KEY;
  const site = process.env.DD_SITE ?? 'datadoghq.eu';
  const apmEnv = process.env.DD_APM_ENV ?? 'prod';

  if (!apiKey || !appKey) {
    if (apiKey || appKey) {
      logger.warn('Partial Datadog configuration: both DD_API_KEY and DD_APP_KEY are required');
    }
    return null;
  }

  const clientConfig: DatadogClientConfig = {
    apiKey,
    appKey,
    site,
  };

  logger.debug({ site, apmEnv }, 'Datadog configuration loaded');

  return {
    client: clientConfig,
    windowHours: 24, // Default 24-hour window
    apmEnv,
    mainContainerName: 'main',
  };
}

/**
 * Register all built-in collectors
 */
export function registerBuiltinCollectors(registry: CollectorRegistry): void {
  // Build git collector with provider registry
  const gitConfig = buildGitCollectorConfig();
  const gitProviderRegistry = createGitProviderRegistry(gitConfig);

  // Register Git collector (file list, metadata)
  const gitCollector = new GitCollector(gitProviderRegistry);
  registry.register(gitCollector);

  // Register GitOps collector (K8s manifest parsing)
  const gitOpsCollector = new GitOpsCollector(gitProviderRegistry);
  registry.register(gitOpsCollector);

  // Register Sonic collector (namespace config and dependencies)
  const sonicCollector = new SonicCollector(gitProviderRegistry);
  registry.register(sonicCollector);

  // Register Datadog collector (runtime stability metrics)
  const datadogConfig = buildDatadogConfig();
  if (datadogConfig) {
    const datadogCollector = new DatadogCollector(datadogConfig);
    registry.register(datadogCollector);
    logger.info('Datadog collector registered');
  } else {
    logger.warn('Datadog collector not registered - missing configuration (DD_API_KEY, DD_APP_KEY)');
  }

  // Register CI collector (pipeline performance and stability)
  if (gitConfig.gitlab) {
    const gitlabClient = new GitLabClient(gitConfig.gitlab);
    const ciCollector = new CiCollector(gitlabClient);
    registry.register(ciCollector);
    logger.info('CI collector registered');
  } else {
    logger.warn('CI collector not registered - missing GitLab configuration');
  }
}
