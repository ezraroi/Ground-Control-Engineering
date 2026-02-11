// apps/api/src/engine/collectors/datadog/types.ts
// Datadog collector types for runtime stability metrics

// ============================================================
// Client Configuration
// ============================================================

/**
 * Datadog client configuration
 * 
 * Environment variables:
 * - DD_API_KEY: Datadog API key
 * - DD_APP_KEY: Datadog Application key
 * - DD_SITE: Datadog site (default: 'datadoghq.eu')
 */
export interface DatadogClientConfig {
  /** Datadog API key */
  apiKey: string;
  /** Datadog Application key */
  appKey: string;
  /** Datadog site (e.g., 'datadoghq.com', 'datadoghq.eu') */
  site: string;
  /** Request timeout in ms (default: 30000) */
  timeout?: number;
}

/**
 * Datadog collector configuration
 */
export interface DatadogCollectorConfig {
  /** Client configuration */
  client: DatadogClientConfig;
  /** Window duration in hours (default: 24) */
  windowHours?: number;
  /** APM environment for service dependencies API (default: 'prod') */
  apmEnv?: string;
  /** 
   * @deprecated Container filtering is no longer used - metrics are aggregated 
   * across all containers for service-level views. This field is ignored.
   */
  mainContainerName?: string;
}

// ============================================================
// Metric Scoping
// ============================================================

/**
 * Scope for Kubernetes metrics queries
 * Used to filter metrics to a specific service workload
 */
export interface K8sMetricScope {
  /** Kubernetes cluster name */
  cluster: string;
  /** Kubernetes namespace */
  namespace: string;
  /** Workload identifier (deployment, rollout, etc.) */
  workload: string;
  /** Container name filter (usually 'main') */
  container?: string;
  /** Workload type for tag selection (default: 'deployment') */
  workloadType?: 'deployment' | 'rollout';
}

// ============================================================
// API Request/Response Types
// ============================================================

/**
 * Time series query request
 */
export interface TimeSeriesQuery {
  /** Datadog metric query string */
  query: string;
  /** Start time (Unix timestamp in seconds) */
  from: number;
  /** End time (Unix timestamp in seconds) */
  to: number;
}

/**
 * Single time series from Datadog
 */
export interface TimeSeries {
  /** Metric name */
  metric: string;
  /** Tag set for this series */
  tagSet: string[];
  /** Data points: [timestamp_ms, value] */
  pointlist: Array<[number, number | null]>;
  /** Display name */
  displayName?: string;
  /** Scope (tags as string) */
  scope?: string;
}

/**
 * Time series query response
 */
export interface TimeSeriesResponse {
  /** Status of the query */
  status: string;
  /** Query string used */
  query: string;
  /** Start time */
  fromDate: number;
  /** End time */
  toDate: number;
  /** Time series results */
  series: TimeSeries[];
  /** Error message if status is not 'ok' */
  error?: string;
}

// ============================================================
// Runtime Stability Data (Collector Output)
// ============================================================

/**
 * Per-pod restart breakdown
 */
export interface PodRestartInfo {
  /** Pod name */
  pod: string;
  /** Number of restarts in window */
  count: number;
}

/**
 * Restart metrics aggregated from Datadog
 */
export interface RestartMetrics {
  /** Total restarts across all pods in window */
  total: number;
  /** Number of unique pods that had restarts */
  podsAffected: number;
  /** Maximum restarts in any single pod */
  maxPerPod: number;
  /** Per-pod breakdown (for explainability) */
  perPodBreakdown: PodRestartInfo[];
}

/**
 * OOM kill metrics
 */
export interface OomMetrics {
  /** Total OOM kills in window */
  total: number;
  /** Number of unique pods with OOM kills */
  podsAffected: number;
}

/**
 * CrashLoopBackOff metrics
 */
export interface CrashLoopMetrics {
  /** Total crash loop events in window */
  total: number;
  /** Number of unique pods in crash loop */
  podsAffected: number;
}

/**
 * Fleet context for scale-aware normalization
 */
export interface FleetContext {
  /** Desired replica count (from kube_deployment_spec_replicas) */
  desiredReplicas: number;
  /** Namespace */
  namespace: string;
  /** Cluster */
  cluster: string;
  /** Workload name (deployment, rollout, etc.) */
  workloadName: string;
}

// ============================================================
// Resource Efficiency Data (for Resource Tuning rulepack)
// ============================================================

/**
 * Resource efficiency metric for CPU or Memory
 * Compares actual usage (P90) against configured requests
 */
export interface ResourceEfficiencyMetric {
  /** Average request value (cores for CPU, bytes for memory) */
  requestAvg: number;
  /** P90 usage value (cores for CPU, bytes for memory) */
  usageP90: number;
  /** Efficiency percentage: 100 * usageP90 / requestAvg */
  efficiencyPct: number;
}

/**
 * CPU throttling metrics from CFS scheduler
 * Indicates when containers are being CPU-limited
 */
export interface CpuThrottlingMetric {
  /** Total throttled seconds in the 24h window */
  throttledSeconds24h: number;
  /** Total throttled periods in the 24h window */
  throttledPeriods24h: number;
  /** Total CFS periods in the 24h window */
  periods24h: number;
  /** Throttled periods percentage: 100 * throttledPeriods / periods */
  throttledPeriodsPct: number;
}

/**
 * Scope information for resource queries
 * Tracks which workload types were queried (Deployment vs Rollout)
 */
export interface ResourceScope {
  /** Whether Deployment scope returned data */
  usedDeploymentScope: boolean;
  /** Whether Argo Rollout scope returned data */
  usedRolloutScope: boolean;
  /** Resolved tags used for queries */
  tags: string[];
}

/**
 * Complete resource efficiency data
 * Optional section in DatadogData for resource tuning checks
 */
export interface ResourceEfficiencyData {
  /** CPU efficiency metrics */
  cpu: ResourceEfficiencyMetric;
  /** Memory efficiency metrics */
  memory: ResourceEfficiencyMetric;
  /** CPU throttling evidence */
  cpuThrottling: CpuThrottlingMetric;
  /** Scope information for debugging/explainability */
  scope: ResourceScope;
}

// ============================================================
// Service Dependencies Data (for Service Coupling rulepack)
// ============================================================

/**
 * Raw service dependencies data from DataDog APM
 * 
 * This is raw facts only - NO scoring, NO risk levels, NO thresholds.
 * The check layer is responsible for evaluation against thresholds.
 * 
 * Note: Uses the canonical service name (projectName) without deployment unit suffix,
 * as DataDog APM identifies services by their base name.
 */
export interface ServiceDependenciesData {
  /** Services this service depends on (outbound calls) */
  calls: string[];
  /** Services that depend on this service (inbound calls) */
  calledBy: string[];
  /** The canonical service name used for the query */
  serviceName: string;
  /** Environment queried (e.g., 'prod') */
  env: string;
  /** Collection timestamp */
  collectedAt: string;
}

// ============================================================
// HTTP Evidence Context (re-export from shared module)
// ============================================================

// Import shared HTTP evidence types
import type { 
  HttpEvidenceContext as HttpContext, 
  AggregatedHttpEvidenceContext as AggregatedHttpContext 
} from '../../checks/common/http-evidence.js';

// Re-export with collector-specific names for backward compatibility
export type { HttpContext, AggregatedHttpContext };

/**
 * Complete runtime stability data from Datadog
 * This is what the DatadogCollector returns
 */
export interface DatadogData {
  /** Window start (ISO timestamp) */
  windowStart: string;
  /** Window end (ISO timestamp) */
  windowEnd: string;
  /** Window duration in hours */
  windowHours: number;

  /** Container restart metrics */
  restarts: RestartMetrics;

  /** OOM kill metrics */
  oomKills: OomMetrics;

  /** CrashLoopBackOff metrics */
  crashLoops: CrashLoopMetrics;

  /** Fleet context for normalization */
  fleet: FleetContext;

  /** Resource efficiency data (optional, for resource tuning checks) */
  resources?: ResourceEfficiencyData;

  /** Service dependencies data (optional, for service coupling checks) */
  dependencies?: ServiceDependenciesData;

  /** Collection timestamp */
  collectedAt: string;

  /**
   * HTTP context from upstream API calls (for evidence/debugging)
   * Contains status codes and latencies from Datadog API requests
   */
  _httpContext?: AggregatedHttpContext;
}

// ============================================================
// Metric Names (Constants)
// ============================================================

/**
 * Datadog metric names for runtime stability
 */
export const DATADOG_METRICS = {
  /** Container restarts (counter, use diff) */
  CONTAINER_RESTARTS: 'kubernetes.containers.restarts',
  
  /** Container terminated events (requires reason filter) */
  CONTAINER_TERMINATED: 'kubernetes_state.container.terminated',
  
  /** Container waiting state (for CrashLoopBackOff) */
  CONTAINER_WAITING: 'kubernetes_state.container.waiting',
  
  /** Deployment desired replicas */
  DEPLOYMENT_REPLICAS_DESIRED: 'kubernetes_state.deployment.replicas_desired',
  
  /** Deployment available replicas */
  DEPLOYMENT_REPLICAS_AVAILABLE: 'kubernetes_state.deployment.replicas_available',

  // Resource efficiency metrics
  /** CPU requests (cores) */
  CPU_REQUESTS: 'kubernetes.cpu.requests',
  /** CPU usage total (nanocores) - divide by 1e9 for cores */
  CPU_USAGE_TOTAL: 'kubernetes.cpu.usage.total',
  /** Memory requests (bytes) */
  MEMORY_REQUESTS: 'kubernetes.memory.requests',
  /** Memory working set (bytes) - OOM-relevant footprint */
  MEMORY_WORKING_SET: 'kubernetes.memory.working_set',
  /** CPU CFS throttled seconds */
  CPU_CFS_THROTTLED_SECONDS: 'kubernetes.cpu.cfs.throttled.seconds',
  /** CPU CFS throttled periods */
  CPU_CFS_THROTTLED_PERIODS: 'kubernetes.cpu.cfs.throttled.periods',
  /** CPU CFS total periods */
  CPU_CFS_PERIODS: 'kubernetes.cpu.cfs.periods',
} as const;

/**
 * Common Datadog tag names
 */
export const DATADOG_TAGS = {
  CLUSTER: 'kube_cluster_name',
  NAMESPACE: 'kube_namespace',
  DEPLOYMENT: 'kube_deployment',
  ARGO_ROLLOUT: 'kube_argo_rollout',
  CONTAINER: 'kube_container_name',
  POD: 'pod_name',
  REASON: 'reason',
} as const;
