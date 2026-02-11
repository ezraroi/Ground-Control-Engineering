// apps/api/src/domain/interfaces/collector.ts
// Collector interfaces - the "reality" gatherers

import type { ServiceIdentity } from '../entities/service.js';
import type { ErrorKind } from './context.js';

/**
 * Result of a collector execution
 */
export type CollectorResult<T> =
  | { success: true; data: T }
  | { success: false; kind: ErrorKind; message: string };

/**
 * A plugin that gathers domain-specific "reality" for a service
 * 
 * T = type of context data returned
 */
export interface Collector<T = unknown> {
  /** Unique key for this collector (e.g., 'git', 'k8s', 'datadog') */
  key: string;
  
  /** Human-readable name */
  name: string;
  
  /** Collect data for a service - must never throw */
  collect(service: ServiceIdentity): Promise<CollectorResult<T>>;
}
