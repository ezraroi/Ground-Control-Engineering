// apps/api/src/engine/checks/ci/deployment-speed.ts
// Deployment speed check - outputs raw P90 duration for LADDER badge
//
// TRUTH vs MEANING: This check measures P90 pipeline duration.
// Enricher applies threshold to determine tier.

import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { CiData, MergeEvent } from '../../collectors/ci/types.js';
import { CI_CONTEXT_KEY } from '../../collectors/ci/types.js';
import {
  DeploymentSpeedParamsSchema,
  type DeploymentSpeedParams,
  pNearestRank,
} from './types.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('deployment-speed-check');

/**
 * DeploymentSpeedCheck - measures P90 pipeline duration for LADDER badge
 *
 * Returns: { value (p90DurationSeconds), sampleCount, ... }
 * Tier mapping happens in LadderEvaluator using badge.thresholds from the rulepack.
 * Lower value = better (faster pipelines)
 */
export const DeploymentSpeedCheck: DefinedCheck<DeploymentSpeedParams> = {
  id: 'ci_deployment_speed',
  name: 'Deployment Speed Check',
  windowType: 'ROLLING', // Time-windowed check
  schema: DeploymentSpeedParamsSchema,

  run(context: EvaluationContext, params: DeploymentSpeedParams): MeasurementResult {
    // Get CI data from context
    const ciData = context.get<CiData>(CI_CONTEXT_KEY);

    if (!ciData) {
      // Context missing - return error
      const ctxError = context._errors[CI_CONTEXT_KEY];
      
      logger.debug(
        { serviceId: context.service.id, error: ctxError },
        'CI context not available'
      );

      return {
        observedValue: null,
        displayValue: 'N/A',
        error: {
          kind: ctxError?.kind ?? 'COLLECTOR_FAILED',
          message: ctxError?.message ?? 'CI telemetry not available',
          missingContextKey: CI_CONTEXT_KEY,
        },
      };
    }

    const { mergeEvents } = ciData;
    const { percentile, minSamples } = params;

    // Filter to successful pipelines only (we measure speed of successful deployments)
    const successfulPipelines = mergeEvents
      .filter(e => e.pipeline.status === 'success')
      .map(e => e.pipeline.durationSeconds);

    const sampleCount = successfulPipelines.length;
    const hasSufficientSamples = sampleCount >= minSamples;

    // Handle insufficient samples - still return measurement, not error
    if (!hasSufficientSamples) {
      logger.debug(
        { serviceId: context.service.id, sampleCount, minSamples },
        'Insufficient samples for speed evaluation'
      );

      const observedValue = {
        value: 0,
        p90DurationSeconds: 0,
        sampleCount,
        percentile,
        minSamplesRequired: minSamples,
        hasSufficientSamples: false,
      };

      return {
        observedValue,
        displayValue: `${sampleCount}/${minSamples} samples`,
      };
    }

    // Sort durations for percentile calculation
    const sortedDurations = successfulPipelines.slice().sort((a, b) => a - b);
    
    // Calculate P90 (or configured percentile)
    const p90DurationSeconds = pNearestRank(sortedDurations, percentile);

    // Build observed value for explainability
    // value = P90 duration in seconds (the measured fact for LADDER tier mapping)
    const observedValue = {
      value: p90DurationSeconds,
      p90DurationSeconds,
      sampleCount,
      percentile,
      minSamplesRequired: minSamples,
      hasSufficientSamples: true,
    };

    logger.info(
      {
        serviceId: context.service.id,
        value: p90DurationSeconds,
        p90DurationSeconds,
        sampleCount,
        p90Minutes: Math.round(p90DurationSeconds / 60 * 10) / 10,
      },
      'Deployment speed check completed'
    );

    const displayValue = `P90: ${formatDurationHuman(p90DurationSeconds)}`;

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, ciData, mergeEvents, sampleCount, percentile, minSamples);

    // Return measurement - Enricher determines tier
    return {
      observedValue,
      displayValue,
      evidence,
    };
  },
};

/**
 * Format seconds into human-readable duration (e.g., "6m 30s", "1h 15m")
 */
function formatDurationHuman(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  
  if (totalMinutes === 0) {
    return `${remainingSeconds}s`;
  }
  
  if (totalMinutes < 60) {
    return remainingSeconds > 0 ? `${totalMinutes}m ${remainingSeconds}s` : `${totalMinutes}m`;
  }
  
  const hours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
}

/**
 * Build Evidence V2 payload for the check result
 * 
 * Provides links to external resources and debug context for verification:
 * - GitLab pipelines link (sample window)
 * - Raw pipeline IDs for traceability
 * - Window and threshold metadata
 * - HTTP context from upstream API calls
 */
function buildEvidence(
  context: EvaluationContext,
  ciData: CiData,
  mergeEvents: MergeEvent[],
  sampleCount: number,
  percentile: number,
  minSamples: number,
): CheckEvidence {
  const links: EvidenceLink[] = [];
  
  // Build GitLab pipelines link if we have project info
  const gitlabUrl = process.env.GITLAB_URL?.replace(/\/$/, '');
  const projectPath = context.service.serviceMetadata?.projectPath;
  
  if (gitlabUrl && projectPath) {
    links.push({
      title: 'GitLab pipelines (sample window)',
      url: `${gitlabUrl}/${projectPath}/-/pipelines`,
      kind: 'gitlab',
      note: `Shows all pipelines; ${sampleCount} successful ones were used for P${percentile * 100} calculation`,
    });
  }
  
  // Extract pipeline IDs for traceability
  const pipelineIds = mergeEvents
    .filter(e => e.pipeline.status === 'success')
    .map(e => e.pipeline.id);
  
  // Extract merge request IDs
  const mrIds = mergeEvents.map(e => e.mrIid);
  
  return {
    version: 'v1',
    links,
    raw: {
      gitlab: {
        projectPath,
        pipelineIds,
        mrIds,
      },
      window: {
        type: 'event',
        size: `last ${sampleCount} successful merges`,
      },
      params: {
        percentile,
        minSamples,
      },
      // HTTP context from upstream GitLab API calls (for debugging)
      ...(ciData._httpContext && { http: ciData._httpContext }),
    },
  };
}
