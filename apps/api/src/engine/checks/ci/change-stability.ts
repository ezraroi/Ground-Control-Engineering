// apps/api/src/engine/checks/ci/change-stability.ts
// Change stability check - evaluates CI stability over the event window
//
// TRUTH vs MEANING:
// - This check returns MEASUREMENT only (cleanRate, cleanMerges, totalMerges)
// - Status (PASS/FAIL) is computed by Enricher applying threshold from YAML

import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { CiData, MergeEvent } from '../../collectors/ci/types.js';
import { CI_CONTEXT_KEY } from '../../collectors/ci/types.js';
import {
  ChangeStabilityParamsSchema,
  type ChangeStabilityParams,
  type FlakyEventInfo,
} from './types.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('change-stability-check');

/**
 * ChangeStabilityCheck - Evaluates CI stability over the event window
 * 
 * TRUTH vs MEANING:
 * - Returns measurement (cleanRate, cleanMerges, totalMerges) - NOT judgment
 * - Enricher applies threshold to determine PASS/FAIL (e.g., cleanRate >= 0.9)
 * 
 * Example YAML threshold:
 *   threshold:
 *     field: cleanRate
 *     operator: gte
 *     value: 0.9
 * 
 * A "clean" merge means:
 * - Pipeline status is 'success'
 * - No jobs were retried (no flakiness)
 * 
 * Note: This check uses ROLLING windowType, deriving CIRCUIT achievement type.
 * The VitalityEvaluator tracks NOMINAL/DEGRADING/DOWN state over time.
 */
export const ChangeStabilityCheck: DefinedCheck<ChangeStabilityParams> = {
  id: 'ci_change_stability',
  name: 'Change Stability Check',
  windowType: 'ROLLING', // Event window (last N merges) → derives CIRCUIT
  schema: ChangeStabilityParamsSchema,

  run(context: EvaluationContext, _params: ChangeStabilityParams): MeasurementResult {
    // Get CI data from context
    const ciData = context.get<CiData>(CI_CONTEXT_KEY);

    if (!ciData) {
      // Context missing - return error in measurement
      const error = context._errors[CI_CONTEXT_KEY];
      
      logger.debug(
        { serviceId: context.service.id, error },
        'CI context not available'
      );

      return {
        observedValue: { cleanRate: 0, cleanMerges: 0, totalMerges: 0 },
        displayValue: 'N/A',
        error: {
          kind: error?.kind ?? 'COLLECTOR_FAILED',
          message: error?.message ?? 'CI telemetry not available',
          missingContextKey: CI_CONTEXT_KEY,
        },
      };
    }

    const { mergeEvents } = ciData;

    // Handle empty merge list (no recent activity)
    if (mergeEvents.length === 0) {
      logger.debug(
        { serviceId: context.service.id },
        'No merge events in window - 100% clean rate'
      );

      const observedValue = {
        cleanMerges: 0,
        totalMerges: 0,
        cleanRate: 1.0, // No events = 100% clean (no failures)
        flakyEvents: [] as FlakyEventInfo[],
      };

      // Evidence V2 - even for empty window, provide context
      const evidence = buildEvidence(context, ciData, [], 0, []);

      return {
        observedValue,
        displayValue: 'No recent merges',
        evidence,
      };
    }

    // Count clean merges and collect flaky events
    const flakyEvents: FlakyEventInfo[] = [];
    let cleanMerges = 0;

    for (const event of mergeEvents) {
      if (event.pipeline.isClean) {
        cleanMerges++;
      } else {
        flakyEvents.push({
          mrIid: event.mrIid,
          title: event.title,
          flakyJobs: event.pipeline.flakyJobs,
          pipelineStatus: event.pipeline.status,
        });
      }
    }

    const totalMerges = mergeEvents.length;
    const cleanRate = totalMerges > 0 ? cleanMerges / totalMerges : 1.0;

    // Build observed value for explainability - MEASUREMENT ONLY, no judgment
    const observedValue = {
      cleanMerges,
      totalMerges,
      cleanRate,
      flakyEvents,
    };

    logger.info(
      {
        serviceId: context.service.id,
        cleanMerges,
        totalMerges,
        cleanRate: Math.round(cleanRate * 100),
        flakyCount: flakyEvents.length,
      },
      'Change stability check completed'
    );

    // Build display value with clear counts - TRUTH ONLY
    const displayValue = buildDisplayValue(cleanMerges, totalMerges, cleanRate);

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, ciData, mergeEvents, totalMerges, flakyEvents);

    // Return measurement only - NO status/judgment
    return {
      observedValue,
      displayValue,
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for change stability check
 * 
 * Provides links to flaky MRs and debug context for verification:
 * - Links to specific flaky MRs
 * - Window metadata
 * - Flaky job names for debugging
 */
function buildEvidence(
  context: EvaluationContext,
  ciData: CiData,
  mergeEvents: MergeEvent[],
  totalMerges: number,
  flakyEvents: FlakyEventInfo[],
): CheckEvidence {
  const links: EvidenceLink[] = [];
  
  // Build links to specific flaky MRs
  const gitlabUrl = process.env.GITLAB_URL?.replace(/\/$/, '');
  const projectPath = context.service.serviceMetadata?.projectPath;
  
  if (gitlabUrl && projectPath && flakyEvents.length > 0) {
    for (const flaky of flakyEvents) {
      links.push({
        title: `MR !${flaky.mrIid}: ${flaky.title}`,
        url: `${gitlabUrl}/${projectPath}/-/merge_requests/${flaky.mrIid}`,
        kind: 'gitlab',
        note: flaky.flakyJobs.length > 0 
          ? `Flaky jobs: ${flaky.flakyJobs.join(', ')}`
          : `Pipeline status: ${flaky.pipelineStatus}`,
      });
    }
  }
  
  // Collect unique flaky job names
  const flakyJobNames = Array.from(new Set(flakyEvents.flatMap(e => e.flakyJobs)));
  
  return {
    version: 'v1',
    links,
    raw: {
      window: {
        type: 'event',
        size: `last ${totalMerges} merges`,
      },
      gitlab: {
        projectPath,
        flakyMrIids: flakyEvents.map(e => e.mrIid),
        allMrIids: mergeEvents.map(e => e.mrIid),
      },
      flakyJobNames,
      // HTTP context from upstream GitLab API calls (for debugging)
      ...(ciData._httpContext && { http: ciData._httpContext }),
    },
  };
}

/**
 * Build display value with counts - TRUTH ONLY
 * Shows: "18 of 20 clean (90%)"
 * 
 * TRUTH vs MEANING: displayValue shows observed facts only.
 * Threshold context ("need X%") is in YAML config, not here.
 */
function buildDisplayValue(
  cleanMerges: number,
  totalMerges: number,
  cleanRate: number,
): string {
  const pct = Math.round(cleanRate * 100);
  
  return `${cleanMerges} of ${totalMerges} clean (${pct}%)`;
}
