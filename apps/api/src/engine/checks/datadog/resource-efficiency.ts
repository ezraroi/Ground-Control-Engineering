// apps/api/src/engine/checks/datadog/resource-efficiency.ts
// Resource efficiency check - outputs composite efficiency score for LADDER badge
//
// TRUTH vs MEANING: This check measures resource efficiency.
// Enricher applies threshold to determine tier.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { DatadogData, ResourceEfficiencyMetric } from '../../collectors/datadog/types.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('resource-efficiency-check');

/** Context key for Datadog data */
const DATADOG_CONTEXT_KEY = 'datadog';

/**
 * Optimal range configuration
 */
const OptimalRangeSchema = z.object({
  /** Minimum efficiency percentage for optimal */
  min: z.number().min(0).max(100),
  /** Maximum efficiency percentage for optimal */
  max: z.number().min(0).max(100),
});

type OptimalRange = z.output<typeof OptimalRangeSchema>;

/**
 * Parameters for resource efficiency check
 */
const ResourceEfficiencyParamsSchema = z.object({
  /** Optimal CPU efficiency range (% of request used) */
  cpuOptimalRange: OptimalRangeSchema,
  /** Optimal Memory efficiency range (% of request used) */
  memoryOptimalRange: OptimalRangeSchema,
});

type ResourceEfficiencyParams = z.output<typeof ResourceEfficiencyParamsSchema>;

/**
 * Metric efficiency evaluation result
 */
interface MetricEfficiency {
  efficiencyPct: number;
  isOptimal: boolean;
  deviationScore: number; // 0 = optimal, 1 = slightly off, 2 = far off
  issue?: 'too_low' | 'too_high';
  requestAvg: number;
  usageP90: number;
}

/**
 * ResourceEfficiencyCheck - measures composite efficiency score for LADDER badge
 *
 * Returns: { value (compositeDeviation), cpu, memory, ... }
 * Tier mapping happens in LadderEvaluator using badge.thresholds from the rulepack.
 */
export const ResourceEfficiencyCheck: DefinedCheck<ResourceEfficiencyParams> = {
  id: 'resource_efficiency',
  name: 'Resource Efficiency Check',
  windowType: 'ROLLING', // Time-windowed metric check
  schema: ResourceEfficiencyParamsSchema,

  run(context: EvaluationContext, params: ResourceEfficiencyParams): MeasurementResult {
    const { cpuOptimalRange, memoryOptimalRange } = params;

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

    // Check if resource data is available
    if (!datadogData.resources) {
      logger.debug(
        { serviceId: context.service.id },
        'Resource efficiency data not available'
      );

      return {
        observedValue: null,
        displayValue: 'N/A',
        error: {
          kind: 'NOT_APPLICABLE',
          message: 'Resource efficiency metrics not available (no requests configured or no usage data)',
          missingContextKey: DATADOG_CONTEXT_KEY,
        },
      };
    }

    // Evaluate both metrics
    const cpuEfficiency = evaluateMetric(datadogData.resources.cpu, cpuOptimalRange);
    const memoryEfficiency = evaluateMetric(datadogData.resources.memory, memoryOptimalRange);

    // Check if we have valid data for at least one metric
    if (!cpuEfficiency && !memoryEfficiency) {
      return {
        observedValue: null,
        displayValue: 'No requests',
        error: {
          kind: 'NOT_APPLICABLE',
          message: 'No CPU or memory requests configured - cannot calculate efficiency',
          missingContextKey: DATADOG_CONTEXT_KEY,
        },
      };
    }

    // Compute composite deviation (sum of deviation scores)
    const cpuDeviation = cpuEfficiency?.deviationScore ?? 0;
    const memoryDeviation = memoryEfficiency?.deviationScore ?? 0;
    const compositeDeviation = cpuDeviation + memoryDeviation;

    // Build observed value
    const observedValue = {
      value: compositeDeviation,
      cpu: cpuEfficiency ?? createDefaultMetric(),
      memory: memoryEfficiency ?? createDefaultMetric(),
      optimalRanges: {
        cpu: cpuOptimalRange,
        memory: memoryOptimalRange,
      },
    };

    logger.info(
      {
        serviceId: context.service.id,
        value: compositeDeviation,
        cpuDeviation,
        memoryDeviation,
        cpuPct: cpuEfficiency?.efficiencyPct,
        memoryPct: memoryEfficiency?.efficiencyPct,
      },
      'Resource efficiency check completed'
    );

    const displayValue = buildDisplayValue(cpuEfficiency, memoryEfficiency, compositeDeviation);

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(datadogData, observedValue);

    // Return measurement - Enricher determines tier
    return {
      observedValue,
      displayValue,
      evidence,
    };
  },
};

// ============================================================
// Helper Functions
// ============================================================

/**
 * Evaluate a single metric's efficiency
 */
function evaluateMetric(metric: ResourceEfficiencyMetric, optimalRange: OptimalRange): MetricEfficiency | null {
  // Skip if no requests configured
  if (metric.requestAvg === 0) {
    return null;
  }

  const { efficiencyPct, requestAvg, usageP90 } = metric;
  const isOptimal = efficiencyPct >= optimalRange.min && efficiencyPct <= optimalRange.max;
  
  let deviationScore = 0;
  let issue: 'too_low' | 'too_high' | undefined;
  
  if (!isOptimal) {
    if (efficiencyPct < optimalRange.min) {
      issue = 'too_low';
      // Calculate deviation: how far below optimal min
      const deviation = optimalRange.min - efficiencyPct;
      // Score based on severity: 1 for small deviation, 2 for large
      deviationScore = deviation > 30 ? 2 : 1;
    } else {
      issue = 'too_high';
      // Calculate deviation: how far above optimal max
      const deviation = efficiencyPct - optimalRange.max;
      // Score based on severity: 1 for small deviation, 2 for large
      deviationScore = deviation > 15 ? 2 : 1;
    }
  }

  return {
    efficiencyPct: Math.round(efficiencyPct * 10) / 10,
    isOptimal,
    deviationScore,
    issue,
    requestAvg,
    usageP90,
  };
}

/**
 * Create default metric for missing data
 */
function createDefaultMetric(): MetricEfficiency {
  return {
    efficiencyPct: 0,
    isOptimal: false,
    deviationScore: 0,
    requestAvg: 0,
    usageP90: 0,
  };
}

/**
 * Build display value for UI
 */
function buildDisplayValue(
  cpu: MetricEfficiency | null,
  memory: MetricEfficiency | null,
  score: number
): string {
  const parts: string[] = [];
  
  if (cpu) {
    parts.push(`CPU ${Math.round(cpu.efficiencyPct)}%`);
  }
  if (memory) {
    parts.push(`Mem ${Math.round(memory.efficiencyPct)}%`);
  }
  
  const metricsStr = parts.join(', ');
  
  if (score === 0) {
    return `${metricsStr} (optimal)`;
  }
  
  return `${metricsStr} (deviation: ${score})`;
}


/**
 * Build Evidence V2 payload for resource efficiency check
 */
function buildEvidence(
  datadogData: DatadogData,
  observedValue: {
    value: number;
    cpu: MetricEfficiency;
    memory: MetricEfficiency;
    optimalRanges: { cpu: OptimalRange; memory: OptimalRange };
  },
): CheckEvidence {
  const { cluster, namespace, workloadName } = datadogData.fleet;
  const scopeTags = `kube_cluster_name:${cluster},kube_namespace:${namespace},kube_deployment:${workloadName}`;
  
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
        queries: {
          cpuRequests: `avg:kubernetes.cpu.requests{${scopeTags}}`,
          cpuUsageP90: `p90:kubernetes.cpu.usage.total{${scopeTags}}`,
          memoryRequests: `avg:kubernetes.memory.requests{${scopeTags}}`,
          memoryUsageP90: `p90:kubernetes.memory.working_set{${scopeTags}}`,
        },
      },
      values: {
        cpu: {
          requestAvg: observedValue.cpu.requestAvg,
          usageP90: observedValue.cpu.usageP90,
          efficiencyPct: observedValue.cpu.efficiencyPct,
          isOptimal: observedValue.cpu.isOptimal,
        },
        memory: {
          requestAvg: observedValue.memory.requestAvg,
          usageP90: observedValue.memory.usageP90,
          efficiencyPct: observedValue.memory.efficiencyPct,
          isOptimal: observedValue.memory.isOptimal,
        },
      },
      optimalRanges: observedValue.optimalRanges,
      // HTTP context from upstream Datadog API calls (for debugging)
      ...(datadogData._httpContext && { http: datadogData._httpContext }),
    },
  };
}
