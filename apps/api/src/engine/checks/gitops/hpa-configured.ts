// apps/api/src/engine/checks/gitops/hpa-configured.ts
// Check if service has an autoscaler (HPA or KEDA ScaledObject) configured
//
// TRUTH vs MEANING: This check measures autoscaler presence.
// Enricher applies threshold to determine PASS/FAIL.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { GitOpsData, WorkloadType } from '../../collectors/gitops/types.js';
import { resolveGitLabContext } from '../common/evidence-links.js';

/**
 * Parameters for HPA check
 */
const HpaConfiguredParamsSchema = z.object({
  /** Context key for GitOps data (default: gitops) */
  contextKey: z.string().default('gitops'),
});

type HpaConfiguredParams = z.output<typeof HpaConfiguredParamsSchema>;

/**
 * HpaConfiguredCheck - measures autoscaler configuration state
 *
 * Returns: { hasAutoscaler: boolean, autoscalerType, autoscalerName, ... }
 * Threshold in YAML determines PASS/FAIL based on hasAutoscaler.
 */
export const HpaConfiguredCheck: DefinedCheck<HpaConfiguredParams> = {
  id: 'gitops_hpa_configured',
  name: 'Autoscaler (HPA) Check',
  windowType: 'STATIC',
  schema: HpaConfiguredParamsSchema,

  run(context: EvaluationContext, params: HpaConfiguredParams): MeasurementResult {
    const { contextKey } = params;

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

    const { workloadType, workloadName } = data.analysis;

    // No workload found - not applicable
    if (workloadType === 'none') {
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

    const { hasAutoscaler, autoscalerType, autoscalerName } = data.analysis;

    const observedValue = {
      workloadType,
      workloadName,
      hasAutoscaler,
      autoscalerType,
      autoscalerName,
      basePath: data.basePath,
      environment: data.environment,
    };

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, data, workloadType, workloadName, hasAutoscaler, autoscalerType, autoscalerName);

    // Return measurement - Enricher determines PASS/FAIL
    const typeLabel = hasAutoscaler
      ? (autoscalerType === 'HorizontalPodAutoscaler' ? 'HPA' : 'KEDA ScaledObject')
      : null;

    return {
      observedValue,
      displayValue: hasAutoscaler ? `${typeLabel}: ${autoscalerName}` : 'No autoscaler',
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for HPA check
 * 
 * Provides links to manifest files and debug context for verification
 */
function buildEvidence(
  context: EvaluationContext,
  data: GitOpsData,
  workloadType: WorkloadType,
  workloadName: string | null,
  hasAutoscaler: boolean,
  autoscalerType: string | null,
  autoscalerName: string | null,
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
      note: hasAutoscaler 
        ? `Contains ${autoscalerType} "${autoscalerName}"`
        : 'No autoscaler found',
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
        environment: data.environment,
      },
      workload: {
        type: workloadType,
        name: workloadName,
      },
      autoscaler: {
        configured: hasAutoscaler,
        type: autoscalerType,
        name: autoscalerName,
      },
    },
  };
}
