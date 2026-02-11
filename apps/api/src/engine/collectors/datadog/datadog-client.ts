// apps/api/src/engine/collectors/datadog/datadog-client.ts
// Thin wrapper around Datadog Metrics API

import type {
  DatadogClientConfig,
  TimeSeriesQuery,
  TimeSeriesResponse,
  K8sMetricScope,
} from './types.js';
import { DATADOG_TAGS } from './types.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('datadog-client');

/** Default request timeout (30 seconds) */
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * DatadogClient - Thin wrapper around Datadog Metrics API
 * 
 * Responsibilities:
 * - Build scoped metric query strings
 * - Execute time series queries with auth
 * - Normalize API responses
 * 
 * Does NOT:
 * - Interpret metric values
 * - Apply business logic
 * - Cache results
 */
export class DatadogClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly appKey: string;
  private readonly timeout: number;

  constructor(private readonly config: DatadogClientConfig) {
    this.baseUrl = `https://api.${config.site}`;
    this.apiKey = config.apiKey;
    this.appKey = config.appKey;
    this.timeout = config.timeout ?? DEFAULT_TIMEOUT_MS;

    logger.debug({ site: config.site }, 'DatadogClient initialized');
  }

  /**
   * Query time series metrics
   * 
   * @param query - Time series query with from/to timestamps
   * @returns Time series response with data points
   */
  async queryTimeSeries(query: TimeSeriesQuery): Promise<TimeSeriesResponse> {
    const endpoint = '/api/v1/query';
    const params = new URLSearchParams({
      query: query.query,
      from: String(query.from),
      to: String(query.to),
    });

    const url = `${this.baseUrl}${endpoint}?${params}`;

    logger.debug(
      { query: query.query, from: query.from, to: query.to },
      'Executing Datadog query'
    );

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'DD-API-KEY': this.apiKey,
          'DD-APPLICATION-KEY': this.appKey,
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        logger.error(
          { status: response.status, error: errorText },
          'Datadog API error'
        );
        throw new DatadogApiError(
          `Datadog API error: ${response.status}`,
          response.status,
          errorText
        );
      }

      const data = await response.json() as DatadogRawResponse;

      return this.normalizeResponse(data, query);
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof DatadogApiError) {
        throw error;
      }

      if (error instanceof Error && error.name === 'AbortError') {
        throw new DatadogApiError(
          `Datadog API timeout after ${this.timeout}ms`,
          0,
          'Request aborted due to timeout'
        );
      }

      throw new DatadogApiError(
        `Datadog API request failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        0
      );
    }
  }

  /**
   * Query service dependencies from APM
   * 
   * Uses the /api/v1/service_dependencies/{service} endpoint
   * Returns immediate upstream and downstream services
   * 
   * @param serviceName - The canonical service name (without deployment unit suffix)
   * @param env - APM environment (e.g., 'prod')
   * @returns Raw service dependencies response
   */
  async queryServiceDependencies(
    serviceName: string,
    env: string
  ): Promise<ServiceDependenciesResponse> {
    const endpoint = `/api/v1/service_dependencies/${encodeURIComponent(serviceName)}`;
    const params = new URLSearchParams({ env });

    const url = `${this.baseUrl}${endpoint}?${params}`;

    logger.debug(
      { serviceName, env },
      'Querying service dependencies'
    );

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'DD-API-KEY': this.apiKey,
          'DD-APPLICATION-KEY': this.appKey,
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        logger.error(
          { status: response.status, error: errorText, serviceName },
          'Service dependencies API error'
        );
        throw new DatadogApiError(
          `Service dependencies API error: ${response.status}`,
          response.status,
          errorText
        );
      }

      const data = await response.json() as ServiceDependenciesResponse;

      logger.debug(
        { serviceName, calls: data.calls?.length ?? 0, calledBy: data.called_by?.length ?? 0 },
        'Service dependencies fetched'
      );

      return data;
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof DatadogApiError) {
        throw error;
      }

      if (error instanceof Error && error.name === 'AbortError') {
        throw new DatadogApiError(
          `Service dependencies API timeout after ${this.timeout}ms`,
          0,
          'Request aborted due to timeout'
        );
      }

      throw new DatadogApiError(
        `Service dependencies API request failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        0
      );
    }
  }

  /**
   * Build a scoped metric query string
   * 
   * @param metric - Metric name (e.g., 'kubernetes.containers.restarts')
   * @param scope - K8s scoping dimensions
   * @param aggregation - Aggregation function (e.g., 'sum', 'max', 'avg')
   * @param groupBy - Optional group by tags
   * @returns Datadog query string
   */
  buildScopedQuery(
    metric: string,
    scope: K8sMetricScope,
    aggregation: 'sum' | 'max' | 'avg' | 'count' = 'sum',
    groupBy?: string[]
  ): string {
    const filters = this.buildScopeFilters(scope);
    const filterStr = filters.join(',');

    let query = `${aggregation}:${metric}{${filterStr}}`;

    if (groupBy && groupBy.length > 0) {
      query += ` by {${groupBy.join(',')}}`;
    }

    return query;
  }

  /**
   * Build a diff query for counter metrics (restarts)
   * 
   * Counter metrics in Datadog are cumulative. To get the count in a window,
   * we need to use diff() or calculate delta ourselves.
   * 
   * @param metric - Counter metric name
   * @param scope - K8s scoping dimensions
   * @param groupBy - Tags to group by
   */
  buildDiffQuery(
    metric: string,
    scope: K8sMetricScope,
    groupBy?: string[]
  ): string {
    const filters = this.buildScopeFilters(scope);
    const filterStr = filters.join(',');

    // Build base query with scope
    let query = `sum:${metric}{${filterStr}}`;

    // Add group by clause BEFORE .as_count()
    if (groupBy && groupBy.length > 0) {
      query += ` by {${groupBy.join(',')}}`;
    }

    // .as_count() must come AFTER group by
    query += '.as_count()';

    return query;
  }

  /**
   * Build a filtered query for events/states (OOM, CrashLoopBackOff)
   * 
   * @param metric - Metric name
   * @param scope - K8s scoping dimensions
   * @param additionalFilters - Extra filters (e.g., reason:OOMKilled)
   * @param aggregation - Aggregation function
   */
  buildFilteredQuery(
    metric: string,
    scope: K8sMetricScope,
    additionalFilters: Record<string, string>,
    aggregation: 'sum' | 'max' | 'avg' | 'count' = 'sum'
  ): string {
    const filters = this.buildScopeFilters(scope);

    // Add additional filters
    for (const [key, value] of Object.entries(additionalFilters)) {
      filters.push(`${key}:${value}`);
    }

    const filterStr = filters.join(',');
    return `${aggregation}:${metric}{${filterStr}}`;
  }

  /**
   * Build scope filter strings from K8sMetricScope
   * Uses kube_deployment for Deployments and kube_argo_rollout for Rollouts
   */
  private buildScopeFilters(scope: K8sMetricScope): string[] {
    // Select the correct workload tag based on workloadType
    const workloadTag = scope.workloadType === 'rollout'
      ? DATADOG_TAGS.ARGO_ROLLOUT
      : DATADOG_TAGS.DEPLOYMENT;

    // Only use cluster + workload tags (no namespace - not reliably available on all metrics)
    const filters: string[] = [
      `${DATADOG_TAGS.CLUSTER}:${escapeTagValue(scope.cluster)}`,
      `${workloadTag}:${escapeTagValue(scope.workload)}`,
    ];

    if (scope.container) {
      filters.push(`${DATADOG_TAGS.CONTAINER}:${escapeTagValue(scope.container)}`);
    }

    return filters;
  }

  /**
   * Normalize raw Datadog API response
   */
  private normalizeResponse(
    raw: DatadogRawResponse,
    query: TimeSeriesQuery
  ): TimeSeriesResponse {
    return {
      status: raw.status ?? 'unknown',
      query: query.query,
      fromDate: query.from,
      toDate: query.to,
      series: (raw.series ?? []).map(s => ({
        metric: s.metric ?? '',
        tagSet: s.tag_set ?? [],
        pointlist: s.pointlist ?? [],
        displayName: s.display_name,
        scope: s.scope,
      })),
      error: raw.error,
    };
  }
}

// ============================================================
// Service Dependencies Response Type
// ============================================================

/**
 * Raw response from DataDog service dependencies API
 */
export interface ServiceDependenciesResponse {
  /** Name of the APM service */
  name: string;
  /** List of service names called by this service (outbound) */
  calls?: string[];
  /** List of service names that call this service (inbound) */
  called_by?: string[];
}

// ============================================================
// Helper Functions
// ============================================================

/**
 * Escape special characters in tag values
 * Datadog tag values with special chars need escaping
 */
export function escapeTagValue(value: string): string {
  // If value contains special chars, wrap in quotes
  if (/[,{}]/.test(value)) {
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  return value;
}

/**
 * Parse Unix timestamp to Date
 */
export function timestampToDate(timestamp: number): Date {
  return new Date(timestamp * 1000);
}

/**
 * Get current time as Unix timestamp (seconds)
 */
export function nowTimestamp(): number {
  return Math.floor(Date.now() / 1000);
}

/**
 * Get timestamp for N hours ago
 */
export function hoursAgoTimestamp(hours: number): number {
  return nowTimestamp() - (hours * 60 * 60);
}

// ============================================================
// Types (Internal)
// ============================================================

/**
 * Raw Datadog API response shape
 */
interface DatadogRawResponse {
  status?: string;
  series?: Array<{
    metric?: string;
    tag_set?: string[];
    pointlist?: Array<[number, number | null]>;
    display_name?: string;
    scope?: string;
  }>;
  error?: string;
}

// ============================================================
// Error Types
// ============================================================

/**
 * Datadog API error
 */
export class DatadogApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly responseBody?: string
  ) {
    super(message);
    this.name = 'DatadogApiError';
  }
}
