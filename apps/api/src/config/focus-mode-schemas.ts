// apps/api/src/config/focus-mode-schemas.ts
// Zod schemas for focus-modes.yaml validation

import { z } from 'zod';

/**
 * Focus mode ID enum - sealed values for config validation
 * This is a config-layer constraint, not a domain concept.
 * New focus modes require both schema update AND config entry in focus-modes.yaml.
 */
export const FocusModeIdSchema = z.enum([
  'BASELINE_READY',
  'BREAK_LESS',
  'SHIP_FASTER',
  'REDUCE_FRICTION',
]);

// Tag pattern: lowercase alphanumeric with hyphens (max 64 chars)
// Matches spotlight-schemas.ts TagPattern for consistency
const TagPattern = z.string().regex(
  /^[a-z0-9][a-z0-9_-]{0,63}$/,
  'Tag must be lowercase alphanumeric, start with letter/number, and use only hyphens/underscores (max 64 chars)'
);

/**
 * Category multipliers for upgrade types
 * All fields required - no defaults, explicit configuration only
 */
export const CategoryMultipliersSchema = z.object({
  unblock_telemetry: z.number().min(0.1).max(10.0),
  reach_baseline: z.number().min(0.1).max(10.0),
  protect_vitality: z.number().min(0.1).max(10.0),
  reduce_friction: z.number().min(0.1).max(10.0),
  optimize: z.number().min(0.1).max(10.0),
});

/**
 * Individual focus mode configuration schema
 */
export const FocusModeConfigSchema = z.object({
  /** Unique identifier - must match FocusModeIdSchema */
  id: FocusModeIdSchema,
  /** Display label for UI dropdown */
  label: z.string().min(1),
  /** Description explaining the focus mode purpose */
  description: z.string().min(1),
  /** Multipliers applied to each upgrade type category */
  categoryMultipliers: CategoryMultipliersSchema,
  /** Tags to boost (exact match) - empty array means no tag boost */
  tagBoost: z.array(TagPattern),
  /** Multiplier applied when candidate has matching tag */
  tagBoostMultiplier: z.number().min(1.0).max(2.0),
});

/**
 * Focus modes file schema (top-level)
 */
export const FocusModesFileSchema = z.object({
  /** Schema version for future evolution */
  version: z.literal(1),
  /** List of focus mode configurations - all 4 required */
  focusModes: z.array(FocusModeConfigSchema).length(4),
}).refine(
  (data) => {
    // Ensure all 4 focus modes are present with unique IDs
    const ids = data.focusModes.map(fm => fm.id);
    const requiredIds = ['BASELINE_READY', 'BREAK_LESS', 'SHIP_FASTER', 'REDUCE_FRICTION'];
    return requiredIds.every(id => ids.includes(id as typeof ids[number]));
  },
  { message: 'All 4 focus modes must be defined: BASELINE_READY, BREAK_LESS, SHIP_FASTER, REDUCE_FRICTION' }
);

// Type exports
export type FocusModeId = z.infer<typeof FocusModeIdSchema>;
export type CategoryMultipliers = z.infer<typeof CategoryMultipliersSchema>;
export type FocusModeConfig = z.infer<typeof FocusModeConfigSchema>;
export type FocusModesFile = z.infer<typeof FocusModesFileSchema>;
