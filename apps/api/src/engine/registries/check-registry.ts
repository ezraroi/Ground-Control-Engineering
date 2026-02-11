// apps/api/src/engine/registries/check-registry.ts
// Check registry - dispatch table for YAML rulepacks

import type { DefinedCheck } from '../../domain/interfaces/check.js';
import { createLogger } from '../../lib/logger.js';

const logger = createLogger('check-registry');

/**
 * CheckRegistry - runtime mapping of checkId -> DefinedCheck
 * 
 * Key behaviors:
 * - Fast lookup (Map)
 * - Ensures uniqueness of check IDs (fail-fast at startup)
 * - New checks are register-only (OCP)
 */
export class CheckRegistry {
  private readonly checks = new Map<string, DefinedCheck>();

  /**
   * Register a check
   */
  register(check: DefinedCheck): void {
    if (this.checks.has(check.id)) {
      throw new Error(`Check with id "${check.id}" already registered`);
    }
    this.checks.set(check.id, check);
    logger.debug({ id: check.id, name: check.name }, 'Registered check');
  }

  /**
   * Get a check by ID
   */
  get(id: string): DefinedCheck | undefined {
    return this.checks.get(id);
  }

  /**
   * Check if a check ID exists
   */
  has(id: string): boolean {
    return this.checks.has(id);
  }

  /**
   * Get all registered check IDs
   */
  getIds(): string[] {
    return Array.from(this.checks.keys());
  }

  /**
   * Validate that all check IDs referenced in config exist
   */
  validateConfig(checkIds: string[]): { valid: boolean; missing: string[] } {
    const missing = checkIds.filter(id => !this.checks.has(id));
    return { valid: missing.length === 0, missing };
  }
}
