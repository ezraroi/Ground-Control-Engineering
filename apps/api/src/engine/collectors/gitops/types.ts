// apps/api/src/engine/collectors/gitops/types.ts
// GitOps collector types

/**
 * Supported K8s resource kinds that we parse
 */
export type K8sResourceKind =
  | 'Deployment'
  | 'Rollout'          // Argo Rollouts
  | 'ConfigMap'
  | 'Secret'
  | 'Service'
  | 'ServiceAccount'
  | 'HorizontalPodAutoscaler'
  | 'ScaledObject'     // KEDA
  | 'DatadogMetric'
  | 'Unknown';

/**
 * Base K8s resource metadata (common to all resources)
 */
export interface K8sResourceMeta {
  apiVersion: string;
  kind: string;
  name: string;
  namespace?: string;
}

/**
 * Generic K8s resource from manifest
 */
export interface K8sResource extends K8sResourceMeta {
  /** Full parsed spec (untyped) */
  spec?: unknown;
  /** Full parsed data (for ConfigMaps/Secrets) */
  data?: Record<string, string>;
}

/**
 * Container image info extracted from workload
 */
export interface ContainerImageInfo {
  /** Container name */
  containerName: string;
  /** Full image string (registry/repo:tag or registry/repo@sha256:...) */
  image: string;
  /** Parsed registry (e.g., docker.io, gcr.io) */
  registry?: string;
  /** Parsed repository (e.g., library/nginx) */
  repository?: string;
  /** Parsed tag (e.g., v1.2.3, latest) - mutually exclusive with digest */
  tag?: string;
  /** Parsed digest (e.g., sha256:abc123...) - mutually exclusive with tag */
  digest?: string;
  /** Whether image uses a semantic version tag (not SHA, not digest) */
  isTagBased: boolean;
  /** Whether image appears to use a commit SHA as tag */
  isCommitSha: boolean;
}

/**
 * How a ConfigMap is referenced in a workload
 */
export interface ConfigMapReference {
  configMapName: string;
  usage: 'envFrom' | 'volume' | 'envValueFrom';
  containerName: string;
}

/**
 * How a Secret is referenced in a workload
 */
export interface SecretReference {
  secretName: string;
  usage: 'envFrom' | 'volume' | 'envValueFrom';
  containerName: string;
}

/**
 * K8s resource request/limit spec (cpu, memory)
 */
export interface ContainerResourceSpec {
  /** CPU request/limit (e.g., "500m", "1", "2000m") */
  cpu?: string;
  /** Memory request/limit (e.g., "512Mi", "1Gi", "2048Mi") */
  memory?: string;
}

/**
 * Container resource configuration extracted from workload manifest
 */
export interface ContainerResources {
  /** Container name */
  containerName: string;
  /** Resource requests (guaranteed allocation) */
  requests?: ContainerResourceSpec;
  /** Resource limits (maximum allowed) */
  limits?: ContainerResourceSpec;
}

/**
 * Workload resource (Deployment or Rollout) with extracted references
 */
export interface K8sWorkloadManifest extends K8sResourceMeta {
  kind: 'Deployment' | 'Rollout';
  /** ConfigMaps referenced by this workload */
  configMapRefs: ConfigMapReference[];
  /** Secrets referenced by this workload */
  secretRefs: SecretReference[];
  /** Container names in this workload */
  containerNames: string[];
  /** Container image info (for all containers) */
  containerImages: ContainerImageInfo[];
  /** Container resource requests/limits (for all containers) */
  containerResources: ContainerResources[];
  /** Whether probes are defined */
  hasReadinessProbe: boolean;
  hasLivenessProbe: boolean;
}

/**
 * ConfigMap manifest
 */
export interface K8sConfigMapManifest extends K8sResourceMeta {
  kind: 'ConfigMap';
  /** Keys defined in the ConfigMap */
  keys: string[];
}

/**
 * Secret manifest (metadata only, not actual values)
 */
export interface K8sSecretManifest extends K8sResourceMeta {
  kind: 'Secret';
  /** Keys defined in the Secret */
  keys: string[];
  /** Secret type (e.g., Opaque, kubernetes.io/tls) */
  type?: string;
}

/**
 * Service manifest
 */
export interface K8sServiceManifest extends K8sResourceMeta {
  kind: 'Service';
  /** Service type (ClusterIP, LoadBalancer, etc.) */
  serviceType?: string;
  /** Exposed ports */
  ports: Array<{ port: number; targetPort?: number | string; protocol?: string }>;
}

/**
 * Workload type detected in GitOps manifests
 */
export type WorkloadType = 'Deployment' | 'Rollout' | 'none';

/**
 * Autoscaler type detected in GitOps manifests
 */
export type AutoscalerType = 'HorizontalPodAutoscaler' | 'ScaledObject' | 'none';

/**
 * Pre-computed analysis of GitOps manifests
 */
export interface GitOpsAnalysis {
  /** Type of workload found (Deployment, Rollout, or none) */
  workloadType: WorkloadType;
  /** Name of the primary workload */
  workloadName: string | null;
  /** ConfigMaps defined in manifests */
  configMapsDefined: string[];
  /** ConfigMaps referenced by workloads */
  configMapsReferenced: string[];
  /** ConfigMaps defined but not referenced */
  configMapsOrphaned: string[];
  /** ConfigMaps referenced but not defined (external) */
  configMapsExternal: string[];
  /** Secrets defined in manifests */
  secretsDefined: string[];
  /** Secrets referenced by workloads */
  secretsReferenced: string[];
  /** Whether workload uses externalized config (ConfigMaps or Secrets) */
  hasExternalizedConfig: boolean;
  /** Whether workload has readiness probe */
  hasReadinessProbe: boolean;
  /** Whether workload has liveness probe */
  hasLivenessProbe: boolean;
  /** Whether an autoscaler (HPA or KEDA ScaledObject) is configured */
  hasAutoscaler: boolean;
  /** Type of autoscaler found (HPA, ScaledObject, or none) */
  autoscalerType: AutoscalerType;
  /** Name of the autoscaler resource */
  autoscalerName: string | null;
  /** Whether the workload has a container named "main" */
  hasMainContainer: boolean;
  /** Image info for the "main" container (if exists) */
  mainContainerImage: ContainerImageInfo | null;
  /** All container images in the primary workload */
  containerImages: ContainerImageInfo[];
  /** Resource configuration for the "main" container (if exists) */
  mainContainerResources: ContainerResources | null;
  /** Whether main container has CPU requests configured */
  hasMainCpuRequest: boolean;
  /** Whether main container has memory requests configured */
  hasMainMemoryRequest: boolean;
}

/**
 * GitOps context data for checks
 */
export interface GitOpsData {
  /** Base path where manifests were found */
  basePath: string;
  /** Environment (e.g., production) */
  environment: string;
  /** Region (e.g., euw1) */
  region: string;
  /** Timestamp of collection */
  collectedAt: string;

  /** All parsed K8s resources */
  resources: K8sResource[];
  /** Workload manifests (Deployments/Rollouts) */
  workloads: K8sWorkloadManifest[];
  /** ConfigMap manifests */
  configMaps: K8sConfigMapManifest[];
  /** Secret manifests */
  secrets: K8sSecretManifest[];
  /** Service manifests */
  services: K8sServiceManifest[];

  /** Pre-computed analysis for checks */
  analysis: GitOpsAnalysis;

  /** Files that were parsed */
  manifestFiles: string[];
  /** Files that failed to parse */
  parseErrors: Array<{ file: string; error: string }>;
}

/**
 * Configuration for GitOps collector
 */
export interface GitOpsCollectorConfig {
  /** Base path pattern for GitOps manifests */
  basePath: string;
  /** Environment to check (default: production) */
  environment: string;
  /** Region to check (default: euw1) */
  region: string;
}

/**
 * Default GitOps collector configuration
 */
export const DEFAULT_GITOPS_CONFIG: GitOpsCollectorConfig = {
  basePath: '.af/deployments',
  environment: 'production',
  region: 'euw1',
};
