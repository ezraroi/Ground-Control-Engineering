// apps/api/src/engine/registries/collector-registry.ts
// Universal collection runner - executes all collectors in parallel

import type { ServiceIdentity } from '../../domain/entities/service.js';
import type { Collector } from '../../domain/interfaces/collector.js';
import { ContextRegistry } from '../contexts/context-registry.js';
import { createLogger } from '../../lib/logger.js';
import { collectorOutcome, collectorDuration } from '../../lib/metrics.js';

const logger = createLogger('collector-registry');

/**
 * CollectorRegistry - runs all registered collectors and produces EvaluationContext
 * 
 * Key behaviors:
 * - Executes collectors via Promise.allSettled (universal collection)
 * - One collector failure never blocks others
 * - Records failures and N/A into _errors
 */
export class CollectorRegistry {
  private readonly collectors = new Map<string, Collector>();

  /**
   * Register a collector
   */
  register<T>(collector: Collector<T>): void {
    if (this.collectors.has(collector.key)) {
      throw new Error(`Collector with key "${collector.key}" already registered`);
    }
    this.collectors.set(collector.key, collector);
    logger.debug({ key: collector.key }, 'Registered collector');
  }

  /**
   * Build evaluation context by running all collectors
   * Never throws - always returns a context (potentially with errors)
   */
  async buildContext(service: ServiceIdentity): Promise<ContextRegistry> {
    const startTime = Date.now();
    const collectorCount = this.collectors.size;
    
    logger.info({ serviceId: service.id, collectorCount }, 'COLLECT: start');
    
    const ctx = new ContextRegistry(service);
    const collectorEntries = Array.from(this.collectors.entries());
    
    // Run all collectors in parallel with timing
    const results = await Promise.allSettled(
      collectorEntries.map(async ([key, collector]) => {
        const collectorStart = Date.now();
        const result = await collector.collect(service);
        const duration = Date.now() - collectorStart;
        return { key, result, duration };
      })
    );

    // Process results and record metrics
    let successCount = 0;
    let failCount = 0;
    
    for (const settled of results) {
      if (settled.status === 'fulfilled') {
        const { key, result, duration } = settled.value;
        
        // Record metrics
        collectorDuration.record(duration, { collector: key });
        
        if (result.success) {
          ctx.set(key, result.data);
          collectorOutcome.add(1, { collector: key, outcome: 'success' });
          successCount++;
        } else {
          ctx.setError(key, { kind: result.kind, message: result.message });
          collectorOutcome.add(1, { collector: key, outcome: result.kind.toLowerCase() });
          logger.warn({ key, kind: result.kind, message: result.message }, 'Collector failed');
          failCount++;
        }
      } else {
        // Promise rejected (unexpected error in collector)
        logger.error({ error: settled.reason }, 'Collector threw unexpected error');
        failCount++;
      }
    }

    const durationMs = Date.now() - startTime;
    logger.info({ 
      serviceId: service.id, 
      success: successCount, 
      failed: failCount, 
      durationMs,
    }, 'COLLECT: done');

    return ctx;
  }

  /**
   * Get all registered collector keys
   */
  getKeys(): string[] {
    return Array.from(this.collectors.keys());
  }
}
