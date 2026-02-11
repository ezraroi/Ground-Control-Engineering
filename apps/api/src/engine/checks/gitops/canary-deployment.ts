// apps/api/src/engine/checks/gitops/canary-deployment.ts
// Check if service has canary deployment capability (Argo Rollout or canary Deployment pattern)
//
// TRUTH vs MEANING: This check measures canary capability.
// Enricher applies threshold to determine PASS/FAIL.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { GitOpsData } from '../../collectors/gitops/types.js';
import { resolveGitLabContext } from '../common/evidence-links.js';

/**
 * Canary strategy detected by the check
 */
type CanaryStrategy = 'argo-rollout' | 'gitlab-ci-canary' | 'none';

/**
 * Parameters for canary deployment check
 */
const CanaryDeploymentParamsSchema = z.object({
  /** Context key for GitOps data (default: gitops) */
  contextKey: z.string().default('gitops'),
  /** Patterns to match canary deployments (default: ['canary']) */
  canaryPatterns: z.array(z.string()).default(['canary']),
});

type CanaryDeploymentParams = z.output<typeof CanaryDeploymentParamsSchema>;

/**
 * Check if a deployment name matches any of the canary patterns
 */
function matchesCanaryPattern(name: string, patterns: string[]): boolean {
  const lowerName = name.toLowerCase();
  return patterns.some((pattern) => lowerName.includes(pattern.toLowerCase()));
}

/**
 * CanaryDeploymentCheck - measures canary deployment capability
 *
 * Returns: { canaryStrategy, hasCanary, ... }
 * Threshold in YAML determines PASS/FAIL based on hasCanary.
 */
export const CanaryDeploymentCheck: DefinedCheck<CanaryDeploymentParams> = {
  id: 'gitops_canary_deployment',
  name: 'Canary Deployment Check',
  windowType: 'STATIC',
  schema: CanaryDeploymentParamsSchema,

  run(context: EvaluationContext, params: CanaryDeploymentParams): MeasurementResult {
    const { contextKey, canaryPatterns } = params;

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

    const { workloads } = data;
    const { workloadType, workloadName } = data.analysis;

    // No workload found - not applicable
    if (workloadType === 'none' || workloads.length === 0) {
      return {
        observedValue: {
          canaryStrategy: 'none' as CanaryStrategy,
          hasCanary: false,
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

    // Strategy 1: Check for Argo Rollout
    const rollout = workloads.find((w) => w.kind === 'Rollout');
    if (rollout) {
      const evidence = buildEvidence(context, data, workloadType, workloadName, 'argo-rollout', rollout.name);
      return {
        observedValue: {
          canaryStrategy: 'argo-rollout' as CanaryStrategy,
          hasCanary: true,
          rolloutName: rollout.name,
          primaryWorkloadName: workloadName,
          basePath: data.basePath,
          environment: data.environment,
        },
        displayValue: `Argo Rollout: ${rollout.name}`,
        evidence,
      };
    }

    // Strategy 2: Check for GitLab CI canary pattern
    const canaryDeployment = workloads.find(
      (w) => w.kind === 'Deployment' && matchesCanaryPattern(w.name, canaryPatterns)
    );
    if (canaryDeployment) {
      const primaryDeployment = workloads.find(
        (w) => w.kind === 'Deployment' && !matchesCanaryPattern(w.name, canaryPatterns)
      );

      const evidence = buildEvidence(
        context, data, workloadType, primaryDeployment?.name ?? workloadName,
        'gitlab-ci-canary', undefined, canaryDeployment.name
      );
      return {
        observedValue: {
          canaryStrategy: 'gitlab-ci-canary' as CanaryStrategy,
          hasCanary: true,
          canaryDeploymentName: canaryDeployment.name,
          primaryWorkloadName: primaryDeployment?.name ?? workloadName,
          basePath: data.basePath,
          environment: data.environment,
        },
        displayValue: `Canary Deployment: ${canaryDeployment.name}`,
        evidence,
      };
    }

    // No canary capability - standard Deployment only
    const evidence = buildEvidence(context, data, workloadType, workloadName, 'none');
    return {
      observedValue: {
        canaryStrategy: 'none' as CanaryStrategy,
        hasCanary: false,
        primaryWorkloadName: workloadName,
        workloadType,
        basePath: data.basePath,
        environment: data.environment,
      },
      displayValue: 'No canary capability',
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for canary deployment check
 * 
 * Provides links to manifest files and debug context for verification
 */
function buildEvidence(
  context: EvaluationContext,
  data: GitOpsData,
  workloadType: string,
  workloadName: string | null,
  strategy: CanaryStrategy,
  rolloutName?: string,
  canaryDeploymentName?: string,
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
      note: `Base path for environment: ${data.environment ?? 'unknown'}`,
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
      detection: {
        strategy,
        rolloutName,
        canaryDeploymentName,
      },
    },
  };
}
