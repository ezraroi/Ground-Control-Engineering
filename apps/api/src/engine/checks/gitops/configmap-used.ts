// apps/api/src/engine/checks/gitops/configmap-used.ts
// Check if service uses ConfigMaps for externalized configuration
//
// TRUTH vs MEANING: This check measures externalized config presence.
// Enricher applies threshold to determine PASS/FAIL.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { GitOpsData, WorkloadType } from '../../collectors/gitops/types.js';
import { resolveGitLabContext } from '../common/evidence-links.js';

/**
 * Parameters for ConfigMap usage check
 */
const ConfigMapUsedParamsSchema = z.object({
  /** Context key for GitOps data (default: gitops) */
  contextKey: z.string().default('gitops'),
  /** Whether to also accept Secrets as externalized config (default: true) */
  acceptSecrets: z.boolean().default(true),
});

type ConfigMapUsedParams = z.output<typeof ConfigMapUsedParamsSchema>;

/**
 * ConfigMapUsedCheck - measures externalized config usage
 *
 * Returns: { hasExternalizedConfig, configMapsReferenced[], secretsReferenced[], ... }
 * Threshold in YAML determines PASS/FAIL based on hasExternalizedConfig.
 */
export const ConfigMapUsedCheck: DefinedCheck<ConfigMapUsedParams> = {
  id: 'gitops_configmap_used',
  name: 'ConfigMap Usage Check',
  windowType: 'STATIC',
  schema: ConfigMapUsedParamsSchema,

  run(context: EvaluationContext, params: ConfigMapUsedParams): MeasurementResult {
    const { contextKey, acceptSecrets } = params;

    // Get GitOps context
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

    // Check if we have any workloads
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
      configMapsReferenced,
      secretsReferenced,
      hasExternalizedConfig: _hasExternalizedConfig,
    } = data.analysis;

    // Determine if externalized config is present
    const hasConfigMaps = configMapsReferenced.length > 0;
    const hasSecrets = secretsReferenced.length > 0;
    const hasConfig = hasConfigMaps || (acceptSecrets && hasSecrets);

    // Build detailed observation
    const observedValue = {
      workloadType,
      workloadName,
      configMapsReferenced,
      secretsReferenced,
      hasExternalizedConfig: hasConfig,
      configMapCount: configMapsReferenced.length,
      secretCount: secretsReferenced.length,
    };

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, data, workloadType, workloadName, configMapsReferenced, secretsReferenced);

    // Return measurement - Enricher determines PASS/FAIL
    const configSources: string[] = [];
    if (hasConfigMaps) {
      configSources.push(`${configMapsReferenced.length} ConfigMap(s)`);
    }
    if (hasSecrets) {
      configSources.push(`${secretsReferenced.length} Secret(s)`);
    }

    return {
      observedValue,
      displayValue: hasConfig ? configSources.join(', ') : 'No externalized config',
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for ConfigMap usage check
 * 
 * Provides links to manifest files and debug context for verification
 */
function buildEvidence(
  context: EvaluationContext,
  data: GitOpsData,
  workloadType: WorkloadType,
  workloadName: string | null,
  configMapsReferenced: string[],
  secretsReferenced: string[],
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
      note: 'Contains workload manifests with ConfigMap/Secret references',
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
      externalizedConfig: {
        configMaps: configMapsReferenced,
        secrets: secretsReferenced,
      },
    },
  };
}
