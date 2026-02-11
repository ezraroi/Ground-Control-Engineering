// apps/api/src/engine/collectors/datadog/datadog-collector.ts
// Datadog runtime metrics collector - gathers stability signals for a service

import type { ServiceIdentity } from '../../../domain/entities/service.js';
import type { Collector, CollectorResult } from '../../../domain/interfaces/collector.js';
import type {
  DatadogData,
  DatadogCollectorConfig,
  RestartMetrics,
  OomMetrics,
  CrashLoopMetrics,
  FleetContext,
  K8sMetricScope,
  TimeSeries,
  ResourceEfficiencyData,
  ResourceEfficiencyMetric,
  CpuThrottlingMetric,
  ResourceScope,
  ServiceDependenciesData,
  HttpContext,
  AggregatedHttpContext,
} from './types.js';
import { DATADOG_METRICS, DATADOG_TAGS } from './types.js';
import {
  DatadogClient,
  DatadogApiError,
  hoursAgoTimestamp,
  nowTimestamp,
  timestampToDate,
} from './datadog-client.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('datadog-collector');

// ============================================================
// HTTP Context Tracking (for Evidence V2)
// ============================================================

/**
 * HTTP call tracker for collecting HTTP context during data collection
 */
class HttpCallTracker {
  private readonly calls: Array<{ label: string } & HttpContext> = [];

  /**
   * Track an async operation that makes HTTP calls
   * Infers HTTP status from success/error
   */
  async track<T>(
    label: string,
    operation: () => Promise<T>,
    endpoint?: string
  ): Promise<T> {
    try {
      const result = await operation();
      
      this.calls.push({
        label,
        statusCode: 200,
        ...(endpoint && { url: endpoint }),
      });
      
      return result;
    } catch (error) {
      // Extract HTTP status from DatadogApiError if available
      const statusCode = error instanceof DatadogApiError ? error.statusCode : 0;
      const statusText = error instanceof Error ? error.message : 'Unknown error';
      
      this.calls.push({
        label,
        statusCode,
        statusText,
        ...(endpoint && { url: endpoint }),
      });
      
      throw error;
    }
  }

  /**
   * Get aggregated HTTP context from all tracked calls
   */
  getAggregatedContext(): AggregatedHttpContext {
    const allSuccessful = this.calls.every(c => c.statusCode >= 200 && c.statusCode < 300);
    
    return {
      calls: this.calls,
      allSuccessful,
    };
  }
}

/** Default window duration in hours */
const DEFAULT_WINDOW_HOURS = 24;

/** 
 * Note: Container filtering (kube_container_name) is intentionally NOT used.
 * Many Datadog K8s metrics don't populate this tag consistently, and 
 * service-level aggregation across all containers is typically desired.
 */

/**
 * DatadogCollector - Collects runtime stability signals from Datadog
 * 
 * Collects:
 * - Container restarts (from kubernetes.containers.restarts)
 * - OOM kills (from kubernetes_state.container.terminated with reason:OOMKilled)
 * - CrashLoopBackOff events (from kubernetes_state.container.waiting)
 * - Desired replicas (for scale-aware normalization)
 * 
 * Window: Rolling 24 hours (configurable)
 * 
 * Returns NOT_APPLICABLE when:
 * - Datadog is not configured (no API keys)
 * - Service has no k8s metadata (no cluster)
 * 
 * Returns COLLECTOR_FAILED on:
 * - API errors
 * - Timeout
 * - Missing required metrics
 */
export class DatadogCollector implements Collector<DatadogData> {
  readonly key = 'datadog';
  readonly name = 'Datadog Runtime Metrics Collector';

  private readonly client: DatadogClient;
  private readonly windowHours: number;
  private readonly apmEnv: string;

  constructor(config: DatadogCollectorConfig) {
    this.client = new DatadogClient(config.client);
    this.windowHours = config.windowHours ?? DEFAULT_WINDOW_HOURS;
    this.apmEnv = config.apmEnv ?? 'prod';

    logger.debug(
      { windowHours: this.windowHours, apmEnv: this.apmEnv },
      'DatadogCollector initialized'
    );
  }

  async collect(service: ServiceIdentity): Promise<CollectorResult<DatadogData>> {
    // Check if service has k8s cluster metadata
    if (!service.cluster) {
      logger.debug(
        { serviceId: service.id },
        'Service has no cluster metadata - Datadog not applicable'
      );
      return {
        success: false,
        kind: 'NOT_APPLICABLE',
        message: 'Service has no Kubernetes cluster metadata',
      };
    }

    // Build metric scope from service identity
    const scope = this.buildScope(service);
    if (!scope) {
      return {
        success: false,
        kind: 'NOT_APPLICABLE',
        message: 'Cannot determine metric scope for service',
      };
    }

    // Calculate time window
    const to = nowTimestamp();
    const from = hoursAgoTimestamp(this.windowHours);
    const windowStart = timestampToDate(from).toISOString();
    const windowEnd = timestampToDate(to).toISOString();

    logger.debug(
      { serviceId: service.id, scope, from: windowStart, to: windowEnd },
      'Collecting Datadog metrics'
    );

    // Initialize HTTP call tracker for evidence
    const httpTracker = new HttpCallTracker();

    try {
      // Collect all signals in parallel with HTTP tracking
      const [restarts, oomKills, crashLoops, fleet, resources, dependencies] = await Promise.all([
        httpTracker.track('restarts', () => this.collectRestarts(scope, from, to), '/api/v1/query'),
        httpTracker.track('oomKills', () => this.collectOomKills(scope, from, to), '/api/v1/query'),
        httpTracker.track('crashLoops', () => this.collectCrashLoops(scope, from, to), '/api/v1/query'),
        httpTracker.track('fleet', () => this.collectFleetContext(scope, from, to), '/api/v1/query'),
        httpTracker.track('resources', () => this.collectResourceEfficiency(service.id, scope, from, to), '/api/v1/query'),
        httpTracker.track('dependencies', () => this.collectServiceDependencies(service), '/api/v1/service_dependencies'),
      ]);

      const data: DatadogData = {
        windowStart,
        windowEnd,
        windowHours: this.windowHours,
        restarts,
        oomKills,
        crashLoops,
        fleet,
        resources,
        dependencies,
        collectedAt: new Date().toISOString(),
        // Include HTTP context for evidence
        _httpContext: httpTracker.getAggregatedContext(),
      };

      logger.info(
        {
          serviceId: service.id,
          totalRestarts: restarts.total,
          oomKills: oomKills.total,
          crashLoops: crashLoops.total,
          desiredReplicas: fleet.desiredReplicas,
          outboundDeps: dependencies?.calls.length ?? 0,
        },
        'Datadog metrics collected successfully'
      );

      return { success: true, data };
    } catch (error) {
      const message = error instanceof DatadogApiError
        ? `Datadog API error: ${error.message}`
        : `Datadog collection failed: ${error instanceof Error ? error.message : 'Unknown error'}`;

      logger.error({ error, serviceId: service.id }, 'Datadog collection failed');

      return {
        success: false,
        kind: 'COLLECTOR_FAILED',
        message,
      };
    }
  }

  /**
   * Build K8s metric scope from service identity
   * 
   * In this K8s setup, the namespace equals the service name (e.g., "af-domain-iam-default").
   * This is different from the Backstage namespace (which is typically "default").
   * 
   * Note: Container filtering is NOT applied - we aggregate across all containers
   * for service-level metrics (kube_container_name tag is unreliable in many setups).
   */
  private buildScope(service: ServiceIdentity): K8sMetricScope | null {
    // Workload name is the service ID (the stable identifier, e.g., "af-domain-iam-default")
    const workload = service.id;
    
    // In this K8s setup, namespace = service id (not Backstage namespace)
    // e.g., service "af-domain-iam-default" runs in namespace "af-domain-iam-default"
    const namespace = workload;

    return {
      cluster: service.cluster!,
      namespace,
      workload,
      // container is intentionally undefined - aggregate across all containers
    };
  }

  /**
   * Collect container restart metrics
   * 
   * Note: kubernetes.containers.restarts uses `container_name` tag (not `kube_container_name`),
   * and in many environments this tag is set to "N/A". Therefore, we don't filter by container
   * for this metric to ensure we capture all restarts for the workload.
   */
  private async collectRestarts(
    scope: K8sMetricScope,
    from: number,
    to: number
  ): Promise<RestartMetrics> {
    // Build query WITHOUT container filter (container_name is often N/A for this metric)
    const scopeWithoutContainer = { ...scope, container: undefined };
    const query = this.client.buildDiffQuery(
      DATADOG_METRICS.CONTAINER_RESTARTS,
      scopeWithoutContainer,
      [DATADOG_TAGS.POD]
    );

    const response = await this.client.queryTimeSeries({ query, from, to });

    // Aggregate results per pod
    const perPodBreakdown = this.aggregatePerPod(response.series);
    
    const total = perPodBreakdown.reduce((sum, p) => sum + p.count, 0);
    const podsAffected = perPodBreakdown.filter(p => p.count > 0).length;
    const maxPerPod = perPodBreakdown.length > 0
      ? Math.max(...perPodBreakdown.map(p => p.count))
      : 0;

    return {
      total,
      podsAffected,
      maxPerPod,
      perPodBreakdown,
    };
  }

  /**
   * Collect OOM kill metrics
   * 
   * Note: We don't filter by container for consistency with restarts.
   * If container filtering is needed later, verify the correct tag name.
   */
  private async collectOomKills(
    scope: K8sMetricScope,
    from: number,
    to: number
  ): Promise<OomMetrics> {
    // Build query for OOM kills WITHOUT container filter
    const scopeWithoutContainer = { ...scope, container: undefined };
    const query = this.client.buildFilteredQuery(
      DATADOG_METRICS.CONTAINER_TERMINATED,
      scopeWithoutContainer,
      { [DATADOG_TAGS.REASON]: 'OOMKilled' },
      'sum'
    );

    const response = await this.client.queryTimeSeries({ query, from, to });

    // Sum all OOM events
    const total = this.sumSeriesValues(response.series);
    
    // For OOM, each event typically means one pod was affected
    // More accurate would be to group by pod, but this is a reasonable estimate
    const podsAffected = total > 0 ? Math.min(total, 10) : 0; // Cap at reasonable estimate

    return { total, podsAffected };
  }

  /**
   * Collect CrashLoopBackOff metrics
   * 
   * Note: We don't filter by container for consistency with restarts.
   */
  private async collectCrashLoops(
    scope: K8sMetricScope,
    from: number,
    to: number
  ): Promise<CrashLoopMetrics> {
    // Build query for CrashLoopBackOff WITHOUT container filter
    const scopeWithoutContainer = { ...scope, container: undefined };
    const query = this.client.buildFilteredQuery(
      DATADOG_METRICS.CONTAINER_WAITING,
      scopeWithoutContainer,
      { [DATADOG_TAGS.REASON]: 'CrashLoopBackOff' },
      'sum'
    );

    const response = await this.client.queryTimeSeries({ query, from, to });

    // Sum all crashloop events
    const total = this.sumSeriesValues(response.series);
    const podsAffected = total > 0 ? Math.min(total, 10) : 0;

    return { total, podsAffected };
  }

  /**
   * Collect fleet context (desired replicas, etc.)
   */
  private async collectFleetContext(
    scope: K8sMetricScope,
    from: number,
    to: number
  ): Promise<FleetContext> {
    // Get desired replicas (use latest value)
    const scopeWithoutContainer = { ...scope, container: undefined };
    const query = this.client.buildScopedQuery(
      DATADOG_METRICS.DEPLOYMENT_REPLICAS_DESIRED,
      scopeWithoutContainer,
      'avg'
    );

    const response = await this.client.queryTimeSeries({ query, from, to });

    // Get the latest non-null value
    const desiredReplicas = this.getLatestValue(response.series) ?? 1;

    return {
      desiredReplicas: Math.max(1, Math.round(desiredReplicas)), // At least 1
      namespace: scope.namespace,
      cluster: scope.cluster,
      workloadName: scope.workload,
    };
  }

  /**
   * Aggregate time series data per pod
   * 
   * For cumulative counter metrics like kubernetes.containers.restarts,
   * we calculate the DELTA (max - min) in the window to get actual restarts,
   * not the sum of all data points (which would multiply the cumulative count).
   */
  private aggregatePerPod(series: TimeSeries[]): Array<{ pod: string; count: number }> {
    const podMap = new Map<string, number>();

    for (const s of series) {
      // Extract pod name from tag set
      const podTag = s.tagSet.find(t => t.startsWith(`${DATADOG_TAGS.POD}:`));
      const podName = podTag ? podTag.split(':')[1] : 'unknown';

      // Get non-null values from the time series
      const values = s.pointlist
        .map(([, value]) => value)
        .filter((v): v is number => v !== null);

      if (values.length === 0) {
        continue;
      }

      // For cumulative counters, calculate DELTA (max - min) to get restarts in window
      // This handles counter resets gracefully (min would be 0 after reset)
      const maxVal = Math.max(...values);
      const minVal = Math.min(...values);
      const delta = maxVal - minVal;
      
      podMap.set(podName, (podMap.get(podName) ?? 0) + delta);
    }

    return Array.from(podMap.entries())
      .map(([pod, count]) => ({ pod, count: Math.round(count) }))
      .filter(p => p.count > 0)
      .sort((a, b) => b.count - a.count);
  }

  /**
   * Sum all values across all series
   */
  private sumSeriesValues(series: TimeSeries[]): number {
    let total = 0;
    for (const s of series) {
      for (const [, value] of s.pointlist) {
        total += value ?? 0;
      }
    }
    return Math.round(total);
  }

  /**
   * Get the latest non-null value from series
   */
  private getLatestValue(series: TimeSeries[]): number | null {
    if (series.length === 0) return null;

    // Combine all points from all series
    const allPoints: Array<[number, number | null]> = series.flatMap(s => s.pointlist);
    
    // Sort by timestamp descending
    allPoints.sort((a, b) => b[0] - a[0]);

    // Find first non-null value
    for (const [, value] of allPoints) {
      if (value !== null) return value;
    }

    return null;
  }

  // ============================================================
  // Resource Efficiency Collection (for Resource Tuning rulepack)
  // ============================================================

  /**
   * Collect resource efficiency metrics using dual-scope strategy
   * Queries both Deployment and Argo Rollout scopes, merges results
   * 
   * Returns undefined if no resource data is available (graceful degradation)
   */
  private async collectResourceEfficiency(
    serviceName: string,
    baseScope: K8sMetricScope,
    from: number,
    to: number
  ): Promise<ResourceEfficiencyData | undefined> {
    try {
      // Build both scopes (Deployment and Rollout)
      const deploymentScope = { ...baseScope };
      const rolloutScope = this.buildRolloutScope(baseScope);

      // Query both scopes in parallel for all resource metrics
      const [
        cpuDeployment,
        cpuRollout,
        memDeployment,
        memRollout,
        throttlingDeployment,
        throttlingRollout,
      ] = await Promise.all([
        this.collectCpuEfficiency(deploymentScope, from, to),
        this.collectCpuEfficiency(rolloutScope, from, to),
        this.collectMemoryEfficiency(deploymentScope, from, to),
        this.collectMemoryEfficiency(rolloutScope, from, to),
        this.collectCpuThrottling(deploymentScope, from, to),
        this.collectCpuThrottling(rolloutScope, from, to),
      ]);

      // Merge results: prefer whichever has data, combine if both
      const cpu = this.mergeEfficiencyMetrics(cpuDeployment, cpuRollout);
      const memory = this.mergeEfficiencyMetrics(memDeployment, memRollout);
      const cpuThrottling = this.mergeThrottlingMetrics(throttlingDeployment, throttlingRollout);

      // Determine which scopes returned data
      const usedDeploymentScope = cpuDeployment !== null || memDeployment !== null;
      const usedRolloutScope = cpuRollout !== null || memRollout !== null;

      // If no data from either scope, return undefined (graceful degradation)
      if (!cpu && !memory) {
        logger.debug(
          { serviceName },
          'No resource efficiency data available from either scope'
        );
        return undefined;
      }

      // Build scope info for explainability
      const scope: ResourceScope = {
        usedDeploymentScope,
        usedRolloutScope,
        tags: this.buildScopeTags(baseScope, usedDeploymentScope, usedRolloutScope),
      };

      return {
        cpu: cpu ?? { requestAvg: 0, usageP90: 0, efficiencyPct: 0 },
        memory: memory ?? { requestAvg: 0, usageP90: 0, efficiencyPct: 0 },
        cpuThrottling: cpuThrottling ?? {
          throttledSeconds24h: 0,
          throttledPeriods24h: 0,
          periods24h: 0,
          throttledPeriodsPct: 0,
        },
        scope,
      };
    } catch (error) {
      logger.warn(
        { error, serviceName },
        'Resource efficiency collection failed - returning undefined'
      );
      return undefined;
    }
  }

  /**
   * Build Argo Rollout scope (uses kube_argo_rollout tag instead of kube_deployment)
   */
  private buildRolloutScope(baseScope: K8sMetricScope): K8sMetricScope {
    return {
      ...baseScope,
      workloadType: 'rollout',
    };
  }

  /**
   * Collect CPU efficiency metrics for a scope
   */
  private async collectCpuEfficiency(
    scope: K8sMetricScope,
    from: number,
    to: number
  ): Promise<ResourceEfficiencyMetric | null> {
    try {
      // Query CPU requests (avg over window)
      const requestQuery = this.client.buildScopedQuery(
        DATADOG_METRICS.CPU_REQUESTS,
        { ...scope, container: undefined },
        'avg'
      );
      const requestResponse = await this.client.queryTimeSeries({ query: requestQuery, from, to });
      const requestAvg = this.getAverageValue(requestResponse.series);

      if (requestAvg === null || requestAvg === 0) {
        return null;
      }

      // Query CPU usage as timeseries with 5-min rollup, then compute P90 locally
      // Note: p90: aggregator doesn't work for GAUGE metrics, so we fetch avg rollup and compute P90
      const usageQuery = `avg:${DATADOG_METRICS.CPU_USAGE_TOTAL}{${this.buildScopeFilterString(scope)}}.rollup(avg, 300)`;
      const usageResponse = await this.client.queryTimeSeries({ query: usageQuery, from, to });
      const usageP90Nanocores = this.getP90Value(usageResponse.series);

      if (usageP90Nanocores === null) {
        return null;
      }

      // Convert nanocores to cores
      const usageP90 = usageP90Nanocores / 1e9;

      // Calculate efficiency percentage
      const efficiencyPct = (usageP90 / requestAvg) * 100;

      return {
        requestAvg,
        usageP90,
        efficiencyPct,
      };
    } catch (error) {
      logger.debug({ error, scope }, 'CPU efficiency collection failed for scope');
      return null;
    }
  }

  /**
   * Collect memory efficiency metrics for a scope
   */
  private async collectMemoryEfficiency(
    scope: K8sMetricScope,
    from: number,
    to: number
  ): Promise<ResourceEfficiencyMetric | null> {
    try {
      // Query memory requests (avg over window)
      const requestQuery = this.client.buildScopedQuery(
        DATADOG_METRICS.MEMORY_REQUESTS,
        { ...scope, container: undefined },
        'avg'
      );
      const requestResponse = await this.client.queryTimeSeries({ query: requestQuery, from, to });
      const requestAvg = this.getAverageValue(requestResponse.series);

      if (requestAvg === null || requestAvg === 0) {
        return null;
      }

      // Query memory working set as timeseries with 5-min rollup, then compute P90 locally
      // Note: p90: aggregator doesn't work for GAUGE metrics, so we fetch avg rollup and compute P90
      const usageQuery = `avg:${DATADOG_METRICS.MEMORY_WORKING_SET}{${this.buildScopeFilterString(scope)}}.rollup(avg, 300)`;
      const usageResponse = await this.client.queryTimeSeries({ query: usageQuery, from, to });
      const usageP90 = this.getP90Value(usageResponse.series);

      if (usageP90 === null) {
        return null;
      }

      // Calculate efficiency percentage
      const efficiencyPct = (usageP90 / requestAvg) * 100;

      return {
        requestAvg,
        usageP90,
        efficiencyPct,
      };
    } catch (error) {
      logger.debug({ error, scope }, 'Memory efficiency collection failed for scope');
      return null;
    }
  }

  /**
   * Collect CPU throttling metrics for a scope
   */
  private async collectCpuThrottling(
    scope: K8sMetricScope,
    from: number,
    to: number
  ): Promise<CpuThrottlingMetric | null> {
    try {
      const scopeFilter = this.buildScopeFilterString(scope);

      // Query throttled seconds
      const throttledSecondsQuery = `sum:${DATADOG_METRICS.CPU_CFS_THROTTLED_SECONDS}{${scopeFilter}}.as_count()`;
      const throttledSecondsResponse = await this.client.queryTimeSeries({
        query: throttledSecondsQuery,
        from,
        to,
      });
      const throttledSeconds24h = this.sumSeriesValues(throttledSecondsResponse.series);

      // Query throttled periods
      const throttledPeriodsQuery = `sum:${DATADOG_METRICS.CPU_CFS_THROTTLED_PERIODS}{${scopeFilter}}.as_count()`;
      const throttledPeriodsResponse = await this.client.queryTimeSeries({
        query: throttledPeriodsQuery,
        from,
        to,
      });
      const throttledPeriods24h = this.sumSeriesValues(throttledPeriodsResponse.series);

      // Query total periods
      const periodsQuery = `sum:${DATADOG_METRICS.CPU_CFS_PERIODS}{${scopeFilter}}.as_count()`;
      const periodsResponse = await this.client.queryTimeSeries({
        query: periodsQuery,
        from,
        to,
      });
      const periods24h = this.sumSeriesValues(periodsResponse.series);

      // Calculate throttled percentage
      const throttledPeriodsPct = periods24h > 0
        ? (throttledPeriods24h / periods24h) * 100
        : 0;

      return {
        throttledSeconds24h,
        throttledPeriods24h,
        periods24h,
        throttledPeriodsPct,
      };
    } catch (error) {
      logger.debug({ error, scope }, 'CPU throttling collection failed for scope');
      return null;
    }
  }

  /**
   * Build scope filter string for queries
   * Uses kube_deployment for Deployments and kube_argo_rollout for Rollouts
   */
  private buildScopeFilterString(scope: K8sMetricScope): string {
    // Select the correct workload tag based on workloadType
    const workloadTag = scope.workloadType === 'rollout'
      ? DATADOG_TAGS.ARGO_ROLLOUT
      : DATADOG_TAGS.DEPLOYMENT;

    // Only use cluster + workload tags (no namespace - not reliably available on all metrics)
    const filters = [
      `${DATADOG_TAGS.CLUSTER}:${scope.cluster}`,
      `${workloadTag}:${scope.workload}`,
    ];

    if (scope.container) {
      filters.push(`${DATADOG_TAGS.CONTAINER}:${scope.container}`);
    }

    return filters.join(',');
  }

  /**
   * Build scope tags for explainability
   */
  private buildScopeTags(
    baseScope: K8sMetricScope,
    usedDeployment: boolean,
    usedRollout: boolean
  ): string[] {
    // Only cluster + workload tags (no namespace)
    const tags = [
      `${DATADOG_TAGS.CLUSTER}:${baseScope.cluster}`,
    ];

    if (usedDeployment) {
      tags.push(`${DATADOG_TAGS.DEPLOYMENT}:${baseScope.workload}`);
    }
    if (usedRollout) {
      tags.push(`${DATADOG_TAGS.ARGO_ROLLOUT}:${baseScope.workload}`);
    }

    return tags;
  }

  /**
   * Merge efficiency metrics from two scopes
   * Uses whichever has data, or combines if both have data
   */
  private mergeEfficiencyMetrics(
    a: ResourceEfficiencyMetric | null,
    b: ResourceEfficiencyMetric | null
  ): ResourceEfficiencyMetric | null {
    if (a === null && b === null) return null;
    if (a === null) return b;
    if (b === null) return a;

    // Both have data - use weighted average based on request values
    const totalRequest = a.requestAvg + b.requestAvg;
    if (totalRequest === 0) return a;

    return {
      requestAvg: totalRequest,
      usageP90: a.usageP90 + b.usageP90,
      efficiencyPct: ((a.usageP90 + b.usageP90) / totalRequest) * 100,
    };
  }

  /**
   * Merge throttling metrics from two scopes
   */
  private mergeThrottlingMetrics(
    a: CpuThrottlingMetric | null,
    b: CpuThrottlingMetric | null
  ): CpuThrottlingMetric | null {
    if (a === null && b === null) return null;
    if (a === null) return b;
    if (b === null) return a;

    // Sum the values
    const throttledSeconds24h = a.throttledSeconds24h + b.throttledSeconds24h;
    const throttledPeriods24h = a.throttledPeriods24h + b.throttledPeriods24h;
    const periods24h = a.periods24h + b.periods24h;
    const throttledPeriodsPct = periods24h > 0
      ? (throttledPeriods24h / periods24h) * 100
      : 0;

    return {
      throttledSeconds24h,
      throttledPeriods24h,
      periods24h,
      throttledPeriodsPct,
    };
  }

  /**
   * Get average value from series
   */
  private getAverageValue(series: TimeSeries[]): number | null {
    if (series.length === 0) return null;

    let sum = 0;
    let count = 0;

    for (const s of series) {
      for (const [, value] of s.pointlist) {
        if (value !== null) {
          sum += value;
          count++;
        }
      }
    }

    return count > 0 ? sum / count : null;
  }

  /**
   * Get P90 value from series (approximate using sorted values)
   */
  private getP90Value(series: TimeSeries[]): number | null {
    if (series.length === 0) return null;

    const values: number[] = [];
    for (const s of series) {
      for (const [, value] of s.pointlist) {
        if (value !== null) {
          values.push(value);
        }
      }
    }

    if (values.length === 0) return null;

    // Sort and get P90
    values.sort((a, b) => a - b);
    const p90Index = Math.ceil(values.length * 0.9) - 1;
    return values[Math.max(0, p90Index)];
  }

  // ============================================================
  // Service Dependencies Collection (for Service Coupling rulepack)
  // ============================================================

  /**
   * Collect service dependencies from DataDog APM
   * 
   * Uses the canonical service name (projectName) from Backstage metadata,
   * as DataDog APM identifies services without the deployment unit suffix.
   * 
   * Returns raw facts only - NO scoring, NO risk levels.
   * Returns undefined if projectName is not available (graceful degradation).
   */
  private async collectServiceDependencies(
    service: ServiceIdentity
  ): Promise<ServiceDependenciesData | undefined> {
    // Get the canonical service name from metadata
    // DataDog APM uses the service name without deployment unit suffix
    const projectName = service.serviceMetadata?.projectName;

    if (!projectName) {
      logger.debug(
        { serviceId: service.id },
        'Service has no projectName - service dependencies not available'
      );
      return undefined;
    }

    try {
      const response = await this.client.queryServiceDependencies(projectName, this.apmEnv);

      // Return raw facts only - no interpretation
      const data: ServiceDependenciesData = {
        calls: response.calls ?? [],
        calledBy: response.called_by ?? [],
        serviceName: projectName,
        env: this.apmEnv,
        collectedAt: new Date().toISOString(),
      };

      logger.debug(
        {
          serviceId: service.id,
          projectName,
          outbound: data.calls.length,
          inbound: data.calledBy.length,
        },
        'Service dependencies collected'
      );

      return data;
    } catch (error) {
      // Graceful degradation - don't fail the entire collection
      logger.warn(
        { error, serviceId: service.id, projectName },
        'Service dependencies collection failed - returning undefined'
      );
      return undefined;
    }
  }
}
