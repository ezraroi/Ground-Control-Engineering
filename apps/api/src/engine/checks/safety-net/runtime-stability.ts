// apps/api/src/engine/checks/safety-net/runtime-stability.ts
// Runtime stability check - outputs raw crash count for GATEKEEPER badge
//
// TRUTH vs MEANING: This check measures crash count.
// Enricher applies threshold to determine PASS/FAIL.

import type { DefinedCheck, MeasurementResult, CheckEvidence } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { DatadogData } from '../../collectors/datadog/types.js';
import {
  RuntimeStabilityParamsSchema,
  type RuntimeStabilityParams,
} from './types.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('runtime-stability-check');

/** Context key for Datadog data */
const DATADOG_CONTEXT_KEY = 'datadog';

/**
 * RuntimeStabilityCheck - measures crash count for GATEKEEPER badge
 *
 * Returns: { value (totalCrashes), breakdown, ... }
 * Enricher applies binary threshold: 0 crashes = PASS, any crash = FAIL.
 */
export const RuntimeStabilityCheck: DefinedCheck<RuntimeStabilityParams> = {
  id: 'runtime_stability',
  name: 'Runtime Stability Check',
  windowType: 'ROLLING', // Time-windowed metric check
  schema: RuntimeStabilityParamsSchema,

  run(context: EvaluationContext, _params: RuntimeStabilityParams): MeasurementResult {
    // Get Datadog data from context
    const datadogData = context.get<DatadogData>(DATADOG_CONTEXT_KEY);

    if (!datadogData) {
      const ctxError = context._errors[DATADOG_CONTEXT_KEY];
      
      logger.debug(
        { serviceId: context.service.id, error: ctxError },
        'Datadog context not available'
      );

      return {
        observedValue: null,
        displayValue: 'N/A',
        error: {
          kind: ctxError?.kind ?? 'COLLECTOR_FAILED',
          message: ctxError?.message ?? 'Datadog telemetry not available',
          missingContextKey: DATADOG_CONTEXT_KEY,
        },
      };
    }

    // Calculate composite crash metrics
    const metrics = calculateCrashMetrics(datadogData);

    // Build observed value
    const observedValue = {
      value: metrics.totalCrashes,
      totalCrashes: metrics.totalCrashes,
      maxCrashesPerPod: metrics.maxCrashesPerPod,
      podsAffected: metrics.podsAffected,
      podsAffectedPct: metrics.podsAffectedPct,
      desiredReplicas: datadogData.fleet.desiredReplicas,
      window: `${datadogData.windowStart} to ${datadogData.windowEnd}`,
      breakdown: {
        restarts: datadogData.restarts.total,
        oomKills: datadogData.oomKills.total,
        crashLoops: datadogData.crashLoops.total,
      },
    };

    logger.info(
      {
        serviceId: context.service.id,
        value: metrics.totalCrashes,
        totalCrashes: metrics.totalCrashes,
        maxCrashesPerPod: metrics.maxCrashesPerPod,
        podsAffectedPct: metrics.podsAffectedPct,
      },
      'Runtime stability check completed'
    );

    const displayValue = metrics.totalCrashes === 0 ? 'Zero crashes' : `${metrics.totalCrashes} crash(es)`;

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(datadogData, metrics);

    // Return measurement - Enricher determines PASS/FAIL
    return {
      observedValue,
      displayValue,
      evidence,
    };
  },
};

// ============================================================
// Internal Types
// ============================================================

interface CrashMetrics {
  totalCrashes: number;
  maxCrashesPerPod: number;
  podsAffected: number;
  podsAffectedPct: number;
  breakdown: {
    restarts: number;
    oomKills: number;
    crashLoops: number;
  };
}

// ============================================================
// Helper Functions
// ============================================================

/**
 * Calculate composite crash metrics from Datadog data
 */
function calculateCrashMetrics(data: DatadogData): CrashMetrics {
  // Total crashes = restarts + OOM kills + crash loops
  const totalCrashes = 
    data.restarts.total + 
    data.oomKills.total + 
    data.crashLoops.total;

  // Max crashes per pod - primarily from restarts (most granular)
  // OOM and CrashLoop events also indicate at least 1 crash
  const maxFromRestarts = data.restarts.maxPerPod;
  const maxFromOom = data.oomKills.total > 0 ? 1 : 0;
  const maxFromCrashLoop = data.crashLoops.total > 0 ? 1 : 0;
  const maxCrashesPerPod = Math.max(maxFromRestarts, maxFromOom, maxFromCrashLoop);

  // Pods affected - unique count across all signals
  // We use a conservative estimate: max of individual affected counts
  // (since a pod might have both restarts AND OOM)
  const podsAffected = Math.max(
    data.restarts.podsAffected,
    data.oomKills.podsAffected,
    data.crashLoops.podsAffected
  );

  // Calculate percentage of fleet affected
  const desiredReplicas = Math.max(1, data.fleet.desiredReplicas);
  const podsAffectedPct = (podsAffected / desiredReplicas) * 100;

  return {
    totalCrashes,
    maxCrashesPerPod,
    podsAffected,
    podsAffectedPct: Math.round(podsAffectedPct * 100) / 100, // Round to 2 decimals
    breakdown: {
      restarts: data.restarts.total,
      oomKills: data.oomKills.total,
      crashLoops: data.crashLoops.total,
    },
  };
}

/**
 * Build Evidence V2 payload for runtime stability check
 * 
 * Provides debug context for verification:
 * - Time window evaluated
 * - Datadog query strings (can be pasted into Datadog to verify)
 * - Per-signal breakdown with details
 * - HTTP context from upstream API calls
 */
function buildEvidence(
  datadogData: DatadogData,
  _metrics: CrashMetrics,
): CheckEvidence {
  // Build scope tags for query reconstruction
  const { cluster, namespace, workloadName } = datadogData.fleet;
  const scopeTags = `kube_cluster_name:${cluster},kube_namespace:${namespace},kube_deployment:${workloadName}`;
  
  // Actual Datadog queries (can be copy/pasted to verify)
  const queries = {
    restarts: `sum:kubernetes.containers.restarts{${scopeTags}} by {pod_name}.as_count()`,
    oomKills: `sum:kubernetes_state.container.terminated{${scopeTags},reason:OOMKilled}`,
    crashLoops: `sum:kubernetes_state.container.waiting{${scopeTags},reason:CrashLoopBackOff}`,
    desiredReplicas: `avg:kubernetes_state.deployment.replicas_desired{${scopeTags}}`,
  };
  
  return {
    version: 'v1',
    links: [],
    raw: {
      window: {
        type: 'time',
        from: datadogData.windowStart,
        to: datadogData.windowEnd,
      },
      datadog: {
        scope: {
          cluster,
          namespace,
          workload: workloadName,
        },
        queries,
      },
      breakdown: {
        restarts: {
          total: datadogData.restarts.total,
          maxPerPod: datadogData.restarts.maxPerPod,
          podsAffected: datadogData.restarts.podsAffected,
        },
        oomKills: {
          total: datadogData.oomKills.total,
          podsAffected: datadogData.oomKills.podsAffected,
        },
        crashLoops: {
          total: datadogData.crashLoops.total,
          podsAffected: datadogData.crashLoops.podsAffected,
        },
      },
      fleet: {
        desiredReplicas: datadogData.fleet.desiredReplicas,
      },
      // HTTP context from upstream Datadog API calls (for debugging)
      ...(datadogData._httpContext && { http: datadogData._httpContext }),
    },
  };
}
