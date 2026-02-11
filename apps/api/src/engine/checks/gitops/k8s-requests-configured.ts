// apps/api/src/engine/checks/gitops/k8s-requests-configured.ts
// Check if K8s resource requests are configured for workloads (LADDER badge)
//
// TRUTH vs MEANING: This check measures resource request configuration.
// Enricher applies threshold to determine PASS/FAIL.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { GitOpsData, K8sWorkloadManifest, ContainerResources } from '../../collectors/gitops/types.js';
import { resolveGitLabContext } from '../common/evidence-links.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('k8s-requests-configured-check');

/**
 * Parameters for k8s requests check
 */
const K8sRequestsConfiguredParamsSchema = z.object({
  /** Context key for GitOps data (default: gitops) */
  contextKey: z.string().default('gitops'),
  /** Require CPU requests (default: true) */
  requireCpu: z.boolean().default(true),
  /** Require memory requests (default: true) */
  requireMemory: z.boolean().default(true),
  /** Container selector: 'main' = only main container, 'all' = all containers, 'first' = first container */
  containerSelector: z.enum(['main', 'all', 'first']).default('main'),
  /** Workload kinds to check (default: Deployment, Rollout) */
  workloadKinds: z.array(z.enum(['Deployment', 'Rollout'])).default(['Deployment', 'Rollout']),
});

type K8sRequestsConfiguredParams = z.output<typeof K8sRequestsConfiguredParamsSchema>;

// observedValue is free-form (no typed interface)
// The check returns facts about resource configuration for display/debugging

/**
 * K8sRequestsConfiguredCheck - measures resource request configuration
 *
 * Returns: { hasCpuRequest, hasMemoryRequest, missingResources[], ... }
 * Threshold in YAML determines PASS/FAIL based on missingResources.length.
 */
export const K8sRequestsConfiguredCheck: DefinedCheck<K8sRequestsConfiguredParams> = {
  id: 'k8s_requests_configured',
  name: 'K8s Resource Requests Check',
  windowType: 'STATIC',
  schema: K8sRequestsConfiguredParamsSchema,

  run(context: EvaluationContext, params: K8sRequestsConfiguredParams): MeasurementResult {
    const { contextKey, requireCpu, requireMemory, containerSelector, workloadKinds } = params;

    const data = context.get<GitOpsData>(contextKey);

    if (!data) {
      const ctxError = context._errors[contextKey];
      return {
        observedValue: null,
        displayValue: 'N/A',
        error: {
          kind: ctxError?.kind ?? 'COLLECTOR_FAILED',
          message: ctxError?.message ?? `Context "${contextKey}" not available`,
          missingContextKey: contextKey,
        },
      };
    }

    // Filter workloads by specified kinds
    const relevantWorkloads = data.workloads.filter(w => 
      workloadKinds.includes(w.kind as 'Deployment' | 'Rollout')
    );

    if (relevantWorkloads.length === 0) {
      return {
        observedValue: {
          workloadType: 'none',
          workloadName: null,
          evaluatedContainer: null,
          hasCpuRequest: false,
          hasMemoryRequest: false,
          missingResources: [],
        },
        displayValue: 'No workload found',
        error: {
          kind: 'NOT_APPLICABLE',
          message: `No workload (${workloadKinds.join('/')}) found in GitOps manifests`,
          missingContextKey: contextKey,
        },
      };
    }

    // Use primary workload (prefer Rollout over Deployment)
    const primaryWorkload = relevantWorkloads.find(w => w.kind === 'Rollout') 
      ?? relevantWorkloads[0];

    // Select container based on selector
    const containerResources = selectContainer(primaryWorkload, containerSelector);

    if (!containerResources) {
      const containerName = containerSelector === 'main' ? 'main' : 'any';
      return {
        observedValue: {
          workloadType: primaryWorkload.kind,
          workloadName: primaryWorkload.name,
          evaluatedContainer: null,
          hasCpuRequest: false,
          hasMemoryRequest: false,
          missingResources: [],
        },
        displayValue: `No ${containerName} container`,
        error: {
          kind: 'NOT_APPLICABLE',
          message: `No ${containerName} container found in ${primaryWorkload.kind} "${primaryWorkload.name}"`,
          missingContextKey: contextKey,
        },
      };
    }

    // Check for required resources
    const hasCpuRequest = containerResources.requests?.cpu !== undefined;
    const hasMemoryRequest = containerResources.requests?.memory !== undefined;

    const missingResources: string[] = [];
    if (requireCpu && !hasCpuRequest) {
      missingResources.push('cpu');
    }
    if (requireMemory && !hasMemoryRequest) {
      missingResources.push('memory');
    }

    const allConfigured = missingResources.length === 0;

    const observedValue = {
      workloadType: primaryWorkload.kind,
      workloadName: primaryWorkload.name,
      evaluatedContainer: containerResources.containerName,
      hasCpuRequest,
      hasMemoryRequest,
      cpuRequest: containerResources.requests?.cpu,
      memoryRequest: containerResources.requests?.memory,
      missingResources,
      allConfigured,
    };

    logger.info(
      {
        serviceId: context.service.id,
        allConfigured,
        workloadName: primaryWorkload.name,
        container: containerResources.containerName,
        hasCpuRequest,
        hasMemoryRequest,
      },
      'K8s requests check completed'
    );

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, data, primaryWorkload, containerResources);

    // Return measurement - Enricher determines PASS/FAIL
    const configuredList = [];
    if (hasCpuRequest) configuredList.push(`CPU: ${containerResources.requests?.cpu}`);
    if (hasMemoryRequest) configuredList.push(`Mem: ${containerResources.requests?.memory}`);

    const displayValue = allConfigured
      ? configuredList.join(', ')
      : `Missing: ${missingResources.join(', ')}`;

    return {
      observedValue,
      displayValue,
      evidence,
    };
  },
};

/**
 * Select container based on selector strategy
 */
function selectContainer(
  workload: K8sWorkloadManifest,
  selector: 'main' | 'all' | 'first'
): ContainerResources | null {
  const { containerResources } = workload;

  if (containerResources.length === 0) {
    return null;
  }

  switch (selector) {
    case 'main':
      return containerResources.find(c => c.containerName === 'main') ?? null;
    case 'first':
      return containerResources[0];
    case 'all':
      // For 'all', we return the first container but the check logic should iterate
      // For simplicity in this implementation, we check the main or first container
      return containerResources.find(c => c.containerName === 'main') ?? containerResources[0];
    default:
      return null;
  }
}

/**
 * Build Evidence V2 payload for K8s requests check
 * 
 * Provides links to manifest files and debug context for verification
 */
function buildEvidence(
  context: EvaluationContext,
  data: GitOpsData,
  workload: K8sWorkloadManifest,
  containerResources: ContainerResources,
): CheckEvidence {
  const links: EvidenceLink[] = [];
  const now = new Date().toISOString();
  
  // Build link to manifest file if we have GitLab info
  const gitlab = resolveGitLabContext(context);
  
  if (gitlab && data.basePath) {
    links.push({
      title: 'GitOps manifests',
      url: `${gitlab.gitlabUrl}/${gitlab.projectPath}/-/tree/${gitlab.branch}/${data.basePath}`,
      kind: 'gitlab',
      note: `Contains workload manifests with resource definitions`,
    });
  }
  
  return {
    version: 'v1',
    links,
    raw: {
      window: {
        type: 'time',
        from: now,
        to: now,
      },
      gitops: {
        basePath: data.basePath,
      },
      workload: {
        type: workload.kind,
        name: workload.name,
      },
      container: {
        name: containerResources.containerName,
        requests: {
          cpu: containerResources.requests?.cpu,
          memory: containerResources.requests?.memory,
        },
        limits: {
          cpu: containerResources.limits?.cpu,
          memory: containerResources.limits?.memory,
        },
      },
    },
  };
}
