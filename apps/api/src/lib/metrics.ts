// apps/api/src/lib/metrics.ts
// Metric definitions for Ground Control API
// 
// Philosophy: High-signal, low-cardinality metrics only
// - API health (latency, errors)
// - Collector reliability (outcomes, duration)
// - Scan pipeline throughput (per-service duration, outcomes)

import { meter } from './instrumentation.js';

// ============================================================
// HTTP API Metrics
// ============================================================

/**
 * HTTP request duration histogram (milliseconds)
 * Tags: route, method, status_code
 */
export const httpRequestDuration = meter.createHistogram('http.server.request.duration', {
  description: 'HTTP request duration in milliseconds',
  unit: 'ms',
});

/**
 * Active HTTP requests gauge
 * No tags - just current in-flight count
 */
export const httpActiveRequests = meter.createUpDownCounter('http.server.active_requests', {
  description: 'Number of active HTTP requests',
});

// ============================================================
// Collector Metrics
// ============================================================

/**
 * Collector outcome counter
 * Tags: collector (git, datadog, ci, sonic, gitops), outcome (success, collector_failed, not_applicable)
 */
export const collectorOutcome = meter.createCounter('gc.collector.outcome', {
  description: 'Collector execution outcomes',
});

/**
 * Collector duration histogram (milliseconds)
 * Tags: collector
 */
export const collectorDuration = meter.createHistogram('gc.collector.duration', {
  description: 'Collector execution duration in milliseconds',
  unit: 'ms',
});

// ============================================================
// Scan Pipeline Metrics (per-service granularity)
// ============================================================

/**
 * Per-service scan duration histogram (milliseconds)
 * Each BullMQ job evaluates one service.
 */
export const scanDuration = meter.createHistogram('gc.scan.duration', {
  description: 'Per-service scan duration in milliseconds',
  unit: 'ms',
});

/**
 * Per-service scan outcome counter
 * Tags: status (completed, failed)
 */
export const scanOutcome = meter.createCounter('gc.scan.outcome', {
  description: 'Per-service scan outcomes',
});

// ============================================================
// Helpers
// ============================================================

/**
 * Normalize route for metrics (remove dynamic segments)
 * e.g., /services/abc-123/snapshot -> /services/:id/snapshot
 */
export function normalizeRoute(url: string): string {
  return url
    .replace(/\/services\/[^/]+/, '/services/:id')
    .replace(/\/teams\/[^/]+/, '/teams/:id');
}
