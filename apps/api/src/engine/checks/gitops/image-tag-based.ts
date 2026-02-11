// apps/api/src/engine/checks/gitops/image-tag-based.ts
// Check if main container uses tag-based images (not commit SHA)
//
// TRUTH vs MEANING: This check measures image tag type.
// Enricher applies threshold to determine PASS/FAIL.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { GitOpsData, WorkloadType, ContainerImageInfo } from '../../collectors/gitops/types.js';
import { resolveGitLabContext } from '../common/evidence-links.js';

/**
 * Parameters for image tag check
 */
const ImageTagBasedParamsSchema = z.object({
  /** Context key for GitOps data (default: gitops) */
  contextKey: z.string().default('gitops'),
  /** Container name to check (default: main) */
  containerName: z.string().default('main'),
});

type ImageTagBasedParams = z.output<typeof ImageTagBasedParamsSchema>;

/**
 * ImageTagBasedCheck - measures image tag type
 *
 * Returns: { isTagBased, tag, digest, ... }
 * Threshold in YAML determines PASS/FAIL based on isTagBased.
 */
export const ImageTagBasedCheck: DefinedCheck<ImageTagBasedParams> = {
  id: 'gitops_image_tag_based',
  name: 'Image Tag Based Check',
  windowType: 'STATIC',
  schema: ImageTagBasedParamsSchema,

  run(context: EvaluationContext, params: ImageTagBasedParams): MeasurementResult {
    const { contextKey, containerName } = params;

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

    // No workload found - not applicable
    if (data.analysis.workloadType === 'none') {
      return {
        observedValue: {
          workloadType: 'none',
          basePath: data.basePath,
        },
        displayValue: 'No workload found',
        error: {
          kind: 'NOT_APPLICABLE',
          message: 'No workload (Deployment/Rollout) found in GitOps manifests',
          missingContextKey: contextKey,
        },
      };
    }

    const { workloadType, workloadName, containerImages } = data.analysis;

    // Find the specified container
    const targetContainer = containerImages.find((c) => c.containerName === containerName);

    if (!targetContainer) {
      return {
        observedValue: {
          workloadType,
          workloadName,
          containerName,
          availableContainers: containerImages.map((c) => c.containerName),
          basePath: data.basePath,
        },
        displayValue: `Container "${containerName}" not found`,
        error: {
          kind: 'NOT_APPLICABLE',
          message: `Container "${containerName}" not found in ${workloadType} "${workloadName}". Available containers: ${containerImages.map((c) => c.containerName).join(', ') || 'none'}`,
          missingContextKey: contextKey,
        },
      };
    }

    const observedValue = {
      workloadType,
      workloadName,
      containerName: targetContainer.containerName,
      image: targetContainer.image,
      tag: targetContainer.tag,
      digest: targetContainer.digest,
      isTagBased: targetContainer.isTagBased,
      isCommitSha: targetContainer.isCommitSha,
      basePath: data.basePath,
    };

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, data, workloadType, workloadName, targetContainer);

    // Return measurement - Enricher determines PASS/FAIL
    const displayValue = targetContainer.isTagBased
      ? `${workloadType}: ${workloadName} (${targetContainer.tag ?? 'latest'})`
      : targetContainer.digest
        ? 'Digest-based image'
        : `SHA: ${targetContainer.tag?.slice(0, 8) ?? 'unknown'}`;

    return {
      observedValue,
      displayValue,
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for image tag check
 * 
 * Provides links to manifest files and debug context for verification
 */
function buildEvidence(
  context: EvaluationContext,
  data: GitOpsData,
  workloadType: WorkloadType,
  workloadName: string | null,
  containerImage: ContainerImageInfo,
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
      note: 'Contains workload manifests with image specifications',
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
        type: workloadType,
        name: workloadName,
      },
      container: {
        name: containerImage.containerName,
        image: containerImage.image,
        tag: containerImage.tag,
        isTagBased: containerImage.isTagBased,
        isCommitSha: containerImage.isCommitSha,
        digest: containerImage.digest,
      },
    },
  };
}
