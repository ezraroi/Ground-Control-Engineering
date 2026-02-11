// apps/api/src/engine/collectors/k8s/types.ts
// K8s collector types

/**
 * ConfigMap info from K8s Dashboard
 */
export interface K8sConfigMapInfo {
  name: string;
  namespace: string;
  creationTimestamp: string;
}

/**
 * How a ConfigMap is referenced in a deployment
 */
export interface ConfigMapRef {
  configMapName: string;
  usage: 'envFrom' | 'volume' | 'envValueFrom';
  containerName: string;
}

/**
 * Deployment info extracted from K8s Dashboard
 */
export interface K8sDeploymentInfo {
  name: string;
  namespace: string;
  deploymentType: string;
  configMapRefs: ConfigMapRef[];
}

/**
 * Workload type detected in namespace
 */
export type WorkloadType = 'deployment' | 'none';

/**
 * Pre-computed analysis for checks
 */
export interface K8sAnalysis {
  /** Number of ConfigMaps in namespace (excluding system ones) */
  configMapCount: number;
  /** Number of main deployments in namespace */
  deploymentCount: number;
  /** ConfigMaps referenced by any deployment */
  configMapsUsed: string[];
  /** ConfigMaps defined but not referenced */
  configMapsOrphaned: string[];
  /** Deployments that use ConfigMaps */
  deploymentsWithExternalConfig: string[];
  /** Deployments with only hardcoded env vars */
  deploymentsWithHardcodedConfig: string[];
}

/**
 * K8s context data for checks
 */
export interface K8sData {
  namespace: string;
  cluster: string;
  collectedAt: string;

  /** Detected workload type */
  workloadType: WorkloadType;

  /** ConfigMaps in namespace (filtered, no system ones) */
  configMaps: K8sConfigMapInfo[];

  /** Main deployments only */
  deployments: K8sDeploymentInfo[];

  /** Pre-computed analysis for checks */
  analysis: K8sAnalysis;
}

/**
 * Configuration for K8s collector
 */
export interface K8sCollectorConfig {
  /** Map of cluster ID to dashboard base URL */
  clusters: Record<string, string>;
  /** Request timeout in ms (default: 5000) */
  timeout?: number;
}

/**
 * System ConfigMaps to ignore during collection
 */
export const SYSTEM_CONFIGMAPS = ['kube-root-ca.crt'];

/**
 * Label key for deployment type filtering
 */
export const DEPLOYMENT_TYPE_LABEL = 'platform.appsflyer.com/deployment_type';

/**
 * Annotation key for last applied configuration
 */
export const LAST_APPLIED_CONFIG_ANNOTATION =
  'kubectl.kubernetes.io/last-applied-configuration';
