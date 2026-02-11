// apps/api/src/domain/interfaces/context.ts
// Evaluation context interfaces

import type { ServiceIdentity } from '../entities/service.js';

/**
 * Error metadata for collector failures
 */
export type ErrorKind = 'COLLECTOR_FAILED' | 'NOT_APPLICABLE';

export interface ContextError {
  kind: ErrorKind;
  message: string;
}

/**
 * Universal evaluation context - the "reality" collected for a service
 * 
 * Usage: ctx.get<GitData>('git')
 */
export interface EvaluationContext {
  service: ServiceIdentity;
  timestamp: Date;

  /**
   * Get typed context data by key
   * Returns undefined if not available (check _errors for reason)
   */
  get<T>(key: string): T | undefined;

  /**
   * Check if a context key exists
   */
  has(key: string): boolean;

  /**
   * Resilience metadata - explains why contexts are missing
   */
  readonly _errors: Record<string, ContextError>;
}
