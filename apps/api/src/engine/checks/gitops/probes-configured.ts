// apps/api/src/engine/checks/gitops/probes-configured.ts
// Check if service has health probes configured
//
// TRUTH vs MEANING: This check measures probe presence.
// Enricher applies threshold to determine PASS/FAIL.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { GitOpsData, WorkloadType } from '../../collectors/gitops/types.js';
import { resolveGitLabContext } from '../common/evidence-links.js';

/**
 * Parameters for probes check
 */
const ProbesConfiguredParamsSchema = z.object({
  /** Context key for GitOps data (default: gitops) */
  contextKey: z.string().default('gitops'),
  /** Require liveness probe (default: true) */
  requireLiveness: z.boolean().default(true),
  /** Require readiness probe (default: true) */
  requireReadiness: z.boolean().default(true),
});

type ProbesConfiguredParams = z.output<typeof ProbesConfiguredParamsSchema>;

/**
 * ProbesConfiguredCheck - measures health probe configuration state
 *
 * Returns: { hasLivenessProbe, hasReadinessProbe, missingProbes[], ... }
 * Threshold in YAML determines PASS/FAIL based on missingProbes.length.
 */
export const ProbesConfiguredCheck: DefinedCheck<ProbesConfiguredParams> = {
  id: 'gitops_probes_configured',
  name: 'Health Probes Check',
  windowType: 'STATIC',
  schema: ProbesConfiguredParamsSchema,

  run(context: EvaluationContext, params: ProbesConfiguredParams): MeasurementResult {
    const { contextKey, requireLiveness, requireReadiness } = params;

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

    const {
      workloadType,
      workloadName,
      hasLivenessProbe,
      hasReadinessProbe,
    } = data.analysis;

    // Check which probes are missing
    const missingProbes: string[] = [];
    if (requireLiveness && !hasLivenessProbe) {
      missingProbes.push('liveness');
    }
    if (requireReadiness && !hasReadinessProbe) {
      missingProbes.push('readiness');
    }

    const configuredProbes: string[] = [];
    if (hasLivenessProbe) configuredProbes.push('liveness');
    if (hasReadinessProbe) configuredProbes.push('readiness');

    const observedValue = {
      workloadType,
      workloadName,
      hasLivenessProbe,
      hasReadinessProbe,
      missingProbes,
      configuredProbes,
      requireLiveness,
      requireReadiness,
    };

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, data, workloadType, workloadName, hasLivenessProbe, hasReadinessProbe);

    // Return measurement - Enricher determines PASS/FAIL
    const displayValue = missingProbes.length === 0
      ? `Probes: ${configuredProbes.join(', ')}`
      : `Missing: ${missingProbes.join(', ')}`;

    return {
      observedValue,
      displayValue,
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for probes configured check
 * 
 * Provides links to manifest files and debug context for verification
 */
function buildEvidence(
  context: EvaluationContext,
  data: GitOpsData,
  workloadType: WorkloadType,
  workloadName: string | null,
  hasLivenessProbe: boolean,
  hasReadinessProbe: boolean,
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
      note: `Contains workload manifests with probe definitions`,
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
      probes: {
        hasLiveness: hasLivenessProbe,
        hasReadiness: hasReadinessProbe,
      },
    },
  };
}
