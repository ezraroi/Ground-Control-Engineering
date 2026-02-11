// apps/api/src/engine/collectors/gitops/parsers/k8s-manifest-parser.ts
// K8s manifest parser - extracts typed resources from raw YAML

import { createLogger } from '../../../../lib/logger.js';
import type {
  K8sResource,
  K8sResourceKind,
  K8sWorkloadManifest,
  K8sConfigMapManifest,
  K8sSecretManifest,
  K8sServiceManifest,
  ConfigMapReference,
  SecretReference,
  ContainerImageInfo,
  ContainerResources,
  ContainerResourceSpec,
} from '../types.js';

const logger = createLogger('k8s-manifest-parser');

/**
 * Regex to match commit SHA patterns (40 hex chars, typical git SHA)
 * Also matches short SHAs (7-10 chars) commonly used as tags
 */
const COMMIT_SHA_REGEX = /^[a-f0-9]{7,40}$/i;

/**
 * Parse a container image string into its components
 * 
 * Image formats:
 * - registry/repo:tag
 * - registry/repo@sha256:digest
 * - repo:tag (docker.io implied)
 * - repo@sha256:digest
 */
export function parseContainerImage(containerName: string, imageString: string): ContainerImageInfo {
  const image = imageString.trim();
  
  let registry: string | undefined;
  let repository: string;
  let tag: string | undefined;
  let digest: string | undefined;

  // Check for digest-based image (@sha256:...)
  const digestIndex = image.indexOf('@');
  if (digestIndex !== -1) {
    const imagePart = image.slice(0, digestIndex);
    digest = image.slice(digestIndex + 1); // includes 'sha256:'
    
    // Parse registry/repo from image part
    const parts = imagePart.split('/');
    if (parts.length >= 2 && (parts[0].includes('.') || parts[0].includes(':'))) {
      registry = parts[0];
      repository = parts.slice(1).join('/');
    } else {
      repository = imagePart;
    }
  } else {
    // Tag-based image (registry/repo:tag)
    const colonIndex = image.lastIndexOf(':');
    let imagePart: string;
    
    if (colonIndex !== -1) {
      // Check if the colon is part of a port (registry:port/repo)
      const slashAfterColon = image.indexOf('/', colonIndex);
      if (slashAfterColon !== -1) {
        // Colon is part of registry port, no tag
        imagePart = image;
        tag = 'latest'; // implicit
      } else {
        imagePart = image.slice(0, colonIndex);
        tag = image.slice(colonIndex + 1);
      }
    } else {
      imagePart = image;
      tag = 'latest'; // implicit
    }
    
    // Parse registry/repo from image part
    const parts = imagePart.split('/');
    if (parts.length >= 2 && (parts[0].includes('.') || parts[0].includes(':'))) {
      registry = parts[0];
      repository = parts.slice(1).join('/');
    } else {
      repository = imagePart;
    }
  }

  // Determine if this is tag-based vs commit SHA
  const isDigest = digest !== undefined;
  const isCommitSha = !isDigest && tag !== undefined && COMMIT_SHA_REGEX.test(tag);
  const isTagBased = !isDigest && !isCommitSha;

  return {
    containerName,
    image,
    registry,
    repository,
    tag,
    digest,
    isTagBased,
    isCommitSha,
  };
}

/**
 * Known workload kinds that contain pod templates
 */
const WORKLOAD_KINDS = ['Deployment', 'Rollout'];

/**
 * Check if an object looks like a K8s resource
 */
function isK8sResource(doc: unknown): doc is Record<string, unknown> {
  if (typeof doc !== 'object' || doc === null) return false;
  const obj = doc as Record<string, unknown>;
  return (
    typeof obj.apiVersion === 'string' &&
    typeof obj.kind === 'string' &&
    typeof obj.metadata === 'object' &&
    obj.metadata !== null
  );
}

/**
 * Extract resource metadata from a K8s resource
 */
function extractMetadata(doc: Record<string, unknown>): K8sResource | null {
  const metadata = doc.metadata as Record<string, unknown>;
  const name = metadata?.name;

  if (typeof name !== 'string') {
    return null;
  }

  return {
    apiVersion: String(doc.apiVersion),
    kind: String(doc.kind),
    name,
    namespace: typeof metadata.namespace === 'string' ? metadata.namespace : undefined,
    spec: doc.spec,
    data: typeof doc.data === 'object' && doc.data !== null 
      ? doc.data as Record<string, string> 
      : undefined,
  };
}

/**
 * Normalize kind to our supported types
 */
function normalizeKind(kind: string): K8sResourceKind {
  switch (kind) {
    case 'Deployment':
      return 'Deployment';
    case 'Rollout':
      return 'Rollout';
    case 'ConfigMap':
      return 'ConfigMap';
    case 'Secret':
      return 'Secret';
    case 'Service':
      return 'Service';
    case 'ServiceAccount':
      return 'ServiceAccount';
    case 'HorizontalPodAutoscaler':
      return 'HorizontalPodAutoscaler';
    case 'ScaledObject':
      return 'ScaledObject';
    case 'DatadogMetric':
      return 'DatadogMetric';
    default:
      return 'Unknown';
  }
}

/**
 * Extract ConfigMap references from a container spec
 */
function extractConfigMapRefsFromContainer(
  container: Record<string, unknown>,
  containerName: string
): ConfigMapReference[] {
  const refs: ConfigMapReference[] = [];

  // Check envFrom for configMapRef
  const envFrom = container.envFrom as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(envFrom)) {
    for (const entry of envFrom) {
      const configMapRef = entry.configMapRef as Record<string, unknown> | undefined;
      if (configMapRef?.name && typeof configMapRef.name === 'string') {
        refs.push({
          configMapName: configMapRef.name,
          usage: 'envFrom',
          containerName,
        });
      }
    }
  }

  // Check env for valueFrom.configMapKeyRef
  const env = container.env as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(env)) {
    for (const entry of env) {
      const valueFrom = entry.valueFrom as Record<string, unknown> | undefined;
      const configMapKeyRef = valueFrom?.configMapKeyRef as Record<string, unknown> | undefined;
      if (configMapKeyRef?.name && typeof configMapKeyRef.name === 'string') {
        refs.push({
          configMapName: configMapKeyRef.name,
          usage: 'envValueFrom',
          containerName,
        });
      }
    }
  }

  return refs;
}

/**
 * Extract Secret references from a container spec
 */
function extractSecretRefsFromContainer(
  container: Record<string, unknown>,
  containerName: string
): SecretReference[] {
  const refs: SecretReference[] = [];

  // Check envFrom for secretRef
  const envFrom = container.envFrom as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(envFrom)) {
    for (const entry of envFrom) {
      const secretRef = entry.secretRef as Record<string, unknown> | undefined;
      if (secretRef?.name && typeof secretRef.name === 'string') {
        refs.push({
          secretName: secretRef.name,
          usage: 'envFrom',
          containerName,
        });
      }
    }
  }

  // Check env for valueFrom.secretKeyRef
  const env = container.env as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(env)) {
    for (const entry of env) {
      const valueFrom = entry.valueFrom as Record<string, unknown> | undefined;
      const secretKeyRef = valueFrom?.secretKeyRef as Record<string, unknown> | undefined;
      if (secretKeyRef?.name && typeof secretKeyRef.name === 'string') {
        refs.push({
          secretName: secretKeyRef.name,
          usage: 'envValueFrom',
          containerName,
        });
      }
    }
  }

  return refs;
}

/**
 * Extract ConfigMap references from volumes
 */
function extractConfigMapRefsFromVolumes(
  volumes: Array<Record<string, unknown>>
): ConfigMapReference[] {
  const refs: ConfigMapReference[] = [];

  for (const volume of volumes) {
    const configMap = volume.configMap as Record<string, unknown> | undefined;
    if (configMap?.name && typeof configMap.name === 'string') {
      refs.push({
        configMapName: configMap.name,
        usage: 'volume',
        containerName: '*', // Pod-level
      });
    }
  }

  return refs;
}

/**
 * Extract Secret references from volumes
 */
function extractSecretRefsFromVolumes(
  volumes: Array<Record<string, unknown>>
): SecretReference[] {
  const refs: SecretReference[] = [];

  for (const volume of volumes) {
    const secret = volume.secret as Record<string, unknown> | undefined;
    if (secret?.secretName && typeof secret.secretName === 'string') {
      refs.push({
        secretName: secret.secretName,
        usage: 'volume',
        containerName: '*', // Pod-level
      });
    }
  }

  return refs;
}

/**
 * Check if any container has a specific probe
 */
function hasProbe(
  containers: Array<Record<string, unknown>>,
  probeType: 'readinessProbe' | 'livenessProbe'
): boolean {
  return containers.some(
    (container) => container[probeType] !== undefined && container[probeType] !== null
  );
}

/**
 * Extract resource spec (cpu/memory) from a resources object
 */
function extractResourceSpec(
  resourceObj: Record<string, unknown> | undefined
): ContainerResourceSpec | undefined {
  if (!resourceObj || typeof resourceObj !== 'object') {
    return undefined;
  }

  const cpu = typeof resourceObj.cpu === 'string' ? resourceObj.cpu : undefined;
  const memory = typeof resourceObj.memory === 'string' ? resourceObj.memory : undefined;

  if (!cpu && !memory) {
    return undefined;
  }

  return { cpu, memory };
}

/**
 * Extract container resources (requests/limits) from a container spec
 */
function extractContainerResources(
  container: Record<string, unknown>,
  containerName: string
): ContainerResources {
  const resources = container.resources as Record<string, unknown> | undefined;

  const requests = extractResourceSpec(
    resources?.requests as Record<string, unknown> | undefined
  );
  const limits = extractResourceSpec(
    resources?.limits as Record<string, unknown> | undefined
  );

  return {
    containerName,
    requests,
    limits,
  };
}

/**
 * Get pod spec from a workload (handles both Deployment and Rollout)
 */
function getPodSpec(resource: K8sResource): Record<string, unknown> | null {
  const spec = resource.spec as Record<string, unknown> | undefined;
  if (!spec) return null;

  // Both Deployment and Rollout use spec.template.spec
  const template = spec.template as Record<string, unknown> | undefined;
  const podSpec = template?.spec as Record<string, unknown> | undefined;

  return podSpec ?? null;
}

/**
 * Parse a workload resource (Deployment or Rollout)
 */
export function parseWorkload(resource: K8sResource): K8sWorkloadManifest | null {
  if (!WORKLOAD_KINDS.includes(resource.kind)) {
    return null;
  }

  const podSpec = getPodSpec(resource);
  if (!podSpec) {
    logger.warn({ kind: resource.kind, name: resource.name }, 'Workload has no pod spec');
    return null;
  }

  const containers = (podSpec.containers ?? []) as Array<Record<string, unknown>>;
  const initContainers = (podSpec.initContainers ?? []) as Array<Record<string, unknown>>;
  const volumes = (podSpec.volumes ?? []) as Array<Record<string, unknown>>;

  const allContainers = [...containers, ...initContainers];

  // Extract references, image info, and resources from all containers
  const configMapRefs: ConfigMapReference[] = [];
  const secretRefs: SecretReference[] = [];
  const containerNames: string[] = [];
  const containerImages: ContainerImageInfo[] = [];
  const containerResources: ContainerResources[] = [];

  for (const container of allContainers) {
    const containerName = String(container.name ?? 'unknown');
    containerNames.push(containerName);

    configMapRefs.push(...extractConfigMapRefsFromContainer(container, containerName));
    secretRefs.push(...extractSecretRefsFromContainer(container, containerName));

    // Extract image info
    const imageString = container.image;
    if (typeof imageString === 'string') {
      containerImages.push(parseContainerImage(containerName, imageString));
    }

    // Extract resource requests/limits
    containerResources.push(extractContainerResources(container, containerName));
  }

  // Extract references from volumes
  configMapRefs.push(...extractConfigMapRefsFromVolumes(volumes));
  secretRefs.push(...extractSecretRefsFromVolumes(volumes));

  return {
    apiVersion: resource.apiVersion,
    kind: resource.kind as 'Deployment' | 'Rollout',
    name: resource.name,
    namespace: resource.namespace,
    configMapRefs,
    secretRefs,
    containerNames,
    containerImages,
    containerResources,
    hasReadinessProbe: hasProbe(containers, 'readinessProbe'),
    hasLivenessProbe: hasProbe(containers, 'livenessProbe'),
  };
}

/**
 * Parse a ConfigMap resource
 */
export function parseConfigMap(resource: K8sResource): K8sConfigMapManifest | null {
  if (resource.kind !== 'ConfigMap') {
    return null;
  }

  const data = resource.data ?? {};
  const keys = Object.keys(data);

  return {
    apiVersion: resource.apiVersion,
    kind: 'ConfigMap',
    name: resource.name,
    namespace: resource.namespace,
    keys,
  };
}

/**
 * Parse a Secret resource (metadata only)
 */
export function parseSecret(resource: K8sResource): K8sSecretManifest | null {
  if (resource.kind !== 'Secret') {
    return null;
  }

  const data = resource.data ?? {};
  const keys = Object.keys(data);
  const spec = resource.spec as Record<string, unknown> | undefined;

  return {
    apiVersion: resource.apiVersion,
    kind: 'Secret',
    name: resource.name,
    namespace: resource.namespace,
    keys,
    type: typeof spec?.type === 'string' ? spec.type : undefined,
  };
}

/**
 * Parse a Service resource
 */
export function parseService(resource: K8sResource): K8sServiceManifest | null {
  if (resource.kind !== 'Service') {
    return null;
  }

  const spec = resource.spec as Record<string, unknown> | undefined;
  const ports = (spec?.ports ?? []) as Array<Record<string, unknown>>;

  return {
    apiVersion: resource.apiVersion,
    kind: 'Service',
    name: resource.name,
    namespace: resource.namespace,
    serviceType: typeof spec?.type === 'string' ? spec.type : undefined,
    ports: ports.map((p) => ({
      port: typeof p.port === 'number' ? p.port : 0,
      targetPort: p.targetPort as number | string | undefined,
      protocol: typeof p.protocol === 'string' ? p.protocol : undefined,
    })),
  };
}

/**
 * Parse raw YAML documents into typed K8s resources
 */
export function parseK8sResources(documents: unknown[]): K8sResource[] {
  const resources: K8sResource[] = [];

  for (const doc of documents) {
    if (!isK8sResource(doc)) {
      logger.debug('Skipping non-K8s document');
      continue;
    }

    const resource = extractMetadata(doc);
    if (resource) {
      resources.push(resource);
      logger.debug({ kind: resource.kind, name: resource.name }, 'Parsed K8s resource');
    }
  }

  return resources;
}

/**
 * Categorize resources by kind
 */
export function categorizeResources(resources: K8sResource[]): {
  workloads: K8sWorkloadManifest[];
  configMaps: K8sConfigMapManifest[];
  secrets: K8sSecretManifest[];
  services: K8sServiceManifest[];
} {
  const workloads: K8sWorkloadManifest[] = [];
  const configMaps: K8sConfigMapManifest[] = [];
  const secrets: K8sSecretManifest[] = [];
  const services: K8sServiceManifest[] = [];

  for (const resource of resources) {
    const kind = normalizeKind(resource.kind);

    switch (kind) {
      case 'Deployment':
      case 'Rollout': {
        const workload = parseWorkload(resource);
        if (workload) workloads.push(workload);
        break;
      }
      case 'ConfigMap': {
        const configMap = parseConfigMap(resource);
        if (configMap) configMaps.push(configMap);
        break;
      }
      case 'Secret': {
        const secret = parseSecret(resource);
        if (secret) secrets.push(secret);
        break;
      }
      case 'Service': {
        const service = parseService(resource);
        if (service) services.push(service);
        break;
      }
      // Other kinds are stored in resources but not categorized further
    }
  }

  return { workloads, configMaps, secrets, services };
}
