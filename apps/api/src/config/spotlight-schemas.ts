// apps/api/src/config/spotlight-schemas.ts
// Zod schemas for spotlights.yaml validation

import { z } from 'zod';

// Non-empty array helper - if array exists, it must have at least one item
const NonEmptyStringArray = z.array(z.string().min(1)).min(1);

// Tag pattern: lowercase alphanumeric with hyphens/underscores (max 64 chars)
const TagPattern = z.string().regex(
  /^[a-z0-9][a-z0-9_-]{0,63}$/,
  'Tag must be lowercase alphanumeric, start with letter/number, and use only hyphens/underscores (max 64 chars)'
);
const NonEmptyTagArray = z.array(TagPattern).min(1);

/**
 * Spotlight selector schema - matchAny semantics
 * At least one selector list must be provided
 */
export const SpotlightMatchAnySchema = z.object({
  pillarIds: NonEmptyStringArray.optional(),
  rulepackIds: NonEmptyStringArray.optional(),
  ruleIds: NonEmptyStringArray.optional(),
  tags: NonEmptyTagArray.optional(),
}).refine(
  (d) => !!(d.pillarIds || d.rulepackIds || d.ruleIds || d.tags),
  { message: 'matchAny must specify at least one selector list (pillarIds, rulepackIds, ruleIds, or tags)' }
);

/**
 * Spotlight UI metadata schema
 */
export const SpotlightUISchema = z.object({
  badgeText: z.string().optional(),
  badgeIcon: z.string().optional(),
}).optional();

/**
 * Individual spotlight configuration schema
 */
export const SpotlightConfigSchema = z.object({
  /** Unique identifier for the spotlight */
  id: z.string().min(1),
  /** Display title for UI banner */
  title: z.string().min(1),
  /** REQUIRED: Description explaining the spotlight purpose (the "why") */
  description: z.string().min(1),
  /** Optional coaching-oriented reasoning — why this spotlight matters (displayed on card when present) */
  why: z.string().optional(),
  /** REQUIRED: Explicit enabled state - no default, must be true or false */
  enabled: z.boolean(),
  /** Score multiplier for matching candidates (1.0 - 2.0) */
  multiplier: z.number().min(1.0).max(2.0),
  /** Selector for matching candidates - ANY clause matches */
  matchAny: SpotlightMatchAnySchema,
  /** Optional UI metadata for badge display */
  ui: SpotlightUISchema,
});

/**
 * Spotlights file schema (top-level)
 */
export const SpotlightsFileSchema = z.object({
  /** Schema version for future evolution */
  version: z.literal(1),
  /** List of spotlight configurations */
  spotlights: z.array(SpotlightConfigSchema),
});

// Type exports
export type SpotlightMatchAny = z.infer<typeof SpotlightMatchAnySchema>;
export type SpotlightUI = z.infer<typeof SpotlightUISchema>;
export type SpotlightConfig = z.infer<typeof SpotlightConfigSchema>;
export type SpotlightsFile = z.infer<typeof SpotlightsFileSchema>;
