// apps/api/src/engine/contexts/context-registry.ts
// Typed context store - the only access point for checks

import type { ServiceIdentity } from '../../domain/entities/service.js';
import type { EvaluationContext, ContextError } from '../../domain/interfaces/context.js';

/**
 * Implementation of EvaluationContext
 * Provides typed access to collected data
 */
export class ContextRegistry implements EvaluationContext {
  readonly service: ServiceIdentity;
  readonly timestamp: Date;
  readonly _errors: Record<string, ContextError> = {};

  private readonly store = new Map<string, unknown>();

  constructor(service: ServiceIdentity, timestamp?: Date) {
    this.service = service;
    this.timestamp = timestamp ?? new Date();
  }

  /**
   * Get typed context data by key
   */
  get<T>(key: string): T | undefined {
    return this.store.get(key) as T | undefined;
  }

  /**
   * Check if a context key exists
   */
  has(key: string): boolean {
    return this.store.has(key);
  }

  /**
   * Set context data (used by collectors)
   * @internal
   */
  set<T>(key: string, data: T): void {
    this.store.set(key, data);
  }

  /**
   * Record an error for a context key
   * @internal
   */
  setError(key: string, error: ContextError): void {
    this._errors[key] = error;
  }
}
