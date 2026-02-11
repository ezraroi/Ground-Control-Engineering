// apps/api/src/engine/checks/safety-net/types.ts
// Types for runtime stability checks

import { z } from 'zod';

/**
 * Runtime stability check parameters
 * 
 * Note: Thresholds are NOT passed here - they live at the rulepack badge level.
 * The check outputs a raw value; LadderEvaluator maps value → tier.
 */
export const RuntimeStabilityParamsSchema = z.object({
  /** Window duration in hours (should match collector) */
  windowHours: z.number().min(1).default(24),
  /** Container name filter (should match collector) */
  containerFilter: z.string().optional().default('main'),
});

export type RuntimeStabilityParams = z.infer<typeof RuntimeStabilityParamsSchema>;

// observedValue is free-form (no typed interface)
// The check returns: { value: totalCrashes, ...other facts for display/debugging }
