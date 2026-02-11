// apps/api/src/engine/collectors/git/registry/git-provider-registry.ts
// Git provider registry - selects the appropriate provider for a repo URL

import type { GitProvider } from '../types.js';
import { createLogger } from '../../../../lib/logger.js';

const logger = createLogger('git-provider-registry');

/**
 * Registry for git providers
 * Selects the appropriate provider based on repository URL
 */
export class GitProviderRegistry {
  private readonly providers: GitProvider[] = [];

  /**
   * Register a git provider
   * Providers are checked in registration order (first match wins)
   */
  register(provider: GitProvider): void {
    // Check for duplicate provider IDs
    const existing = this.providers.find((p) => p.id === provider.id);
    if (existing) {
      throw new Error(`Provider with id "${provider.id}" is already registered`);
    }

    this.providers.push(provider);
    logger.info({ providerId: provider.id, providerName: provider.name }, 'Git provider registered');
  }

  /**
   * Resolve the appropriate provider for a repository URL
   * Returns undefined if no provider can handle the URL
   */
  resolve(repoUrl: string): GitProvider | undefined {
    for (const provider of this.providers) {
      if (provider.canHandle(repoUrl)) {
        logger.debug({ repoUrl, providerId: provider.id }, 'Provider resolved');
        return provider;
      }
    }

    logger.debug({ repoUrl }, 'No provider found for URL');
    return undefined;
  }

  /**
   * Get all registered providers
   */
  getProviders(): ReadonlyArray<GitProvider> {
    return this.providers;
  }

  /**
   * Check if any providers are registered
   */
  hasProviders(): boolean {
    return this.providers.length > 0;
  }
}
