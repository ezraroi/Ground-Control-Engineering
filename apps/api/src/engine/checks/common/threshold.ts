// apps/api/src/engine/checks/common/threshold.ts
// Generic parameterized check for numeric thresholds
//
// TRUTH vs MEANING: This check measures numeric values.
// Enricher applies threshold to determine PASS/FAIL.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';

// Schema for check parameters
const ThresholdParamsSchema = z.object({
  contextKey: z.string().describe('Context key to read value from'),
  metricPath: z.string().describe('Path to metric in context (dot notation)'),
  operator: z.enum(['lt', 'lte', 'gt', 'gte', 'eq']).describe('Comparison operator'),
  threshold: z.number().describe('Threshold value'),
  warnThreshold: z.number().optional().describe('Optional warning threshold'),
});

type ThresholdParams = z.infer<typeof ThresholdParamsSchema>;

/**
 * Get nested value from object using dot notation
 */
function getNestedValue(obj: unknown, path: string): unknown {
  return path.split('.').reduce((acc: unknown, key) => {
    if (acc && typeof acc === 'object' && key in acc) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

/**
 * ThresholdCheck - measures numeric values from context
 *
 * Returns: { value, metricPath, ... }
 * Threshold in YAML determines PASS/FAIL based on value comparison.
 */
export const ThresholdCheck: DefinedCheck<ThresholdParams> = {
  id: 'threshold',
  name: 'Threshold Check',
  windowType: 'STATIC',
  schema: ThresholdParamsSchema,

  run(context: EvaluationContext, params: ThresholdParams): MeasurementResult {
    const { contextKey, metricPath, operator, threshold, warnThreshold } = params;

    // Check if context exists
    const data = context.get<unknown>(contextKey);
    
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

    // Get metric value
    const value = getNestedValue(data, metricPath);
    
    if (typeof value !== 'number') {
      return {
        observedValue: value,
        displayValue: 'Invalid metric',
        error: {
          kind: 'COLLECTOR_FAILED',
          message: `Metric "${metricPath}" is not a number`,
        },
      };
    }

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(contextKey, metricPath, operator, threshold, warnThreshold, value);

    // Return measurement - Enricher determines PASS/FAIL
    return {
      observedValue: { value, metricPath, operator, threshold, warnThreshold },
      displayValue: String(value),
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for threshold check
 * 
 * Common checks must answer "What did you look at?" with:
 * - raw.inputs: what we tried
 * - raw.resolution: what we found
 */
function buildEvidence(
  contextKey: string,
  metricPath: string,
  operator: ThresholdParams['operator'],
  threshold: number,
  warnThreshold: number | undefined,
  value: number,
): CheckEvidence {
  const now = new Date().toISOString();
  
  // Threshold check has no links - depends on metric source
  
  return {
    version: 'v1',
    links: [],
    raw: {
      window: {
        type: 'time',
        from: now,
        to: now,
      },
      inputs: {
        contextKey,
        metricPath,
        operator,
        threshold,
        warnThreshold,
      },
      resolution: {
        value,
      },
    },
  };
}
