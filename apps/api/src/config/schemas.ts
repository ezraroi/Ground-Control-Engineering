// apps/api/src/config/schemas.ts
// Zod schemas for YAML configuration validation

import { z } from 'zod';

// Import from centralized enum source
import {
  ImpactLevelSchema,
  EffortLevelSchema,
  AchievementTypeSchema,
  RiskLevelSchema,
} from '../domain/schemas/enums.js';

// Re-export for consumers
export { ImpactLevelSchema, EffortLevelSchema, AchievementTypeSchema, RiskLevelSchema };

export const BadgeTypeSchema = z.enum(['GATEKEEPER', 'LADDER']);

export const BadgeLevelSchema = z.enum([
  'PASS', 'NOT_MET', 'BRONZE', 'SILVER', 'GOLD', 'NOT_EVALUATED'
]);

// Baseline enums per badge type (no shared flat enum — invalid combos are structurally impossible)
export const GatekeeperBaselineSchema = z.enum(['PASS', 'NONE']);
export const LadderBaselineSchema = z.enum(['NONE', 'BRONZE', 'SILVER', 'GOLD']);

/**
 * Link icon schema - known icon types for UI rendering
 * Each icon maps to a Lucide icon in the frontend
 */
export const LinkIconSchema = z.enum([
  'notion',
  'confluence',
  'github',
  'gitlab',
  'docs',
  'external',
]);

/**
 * Rule Link schema for external documentation/resources
 * 
 * Links are OPTIONAL at both rule and rulepack levels,
 * but if provided, each link must follow the full structure.
 * Fail-fast validation ensures invalid links crash at startup.
 */
export const RuleLinkSchema = z.object({
  /** Display text for the link (REQUIRED) */
  title: z.string().min(1, 'Link title cannot be empty'),
  /** Full URL to the resource (REQUIRED, must be valid URL) */
  url: z.string().url('Link url must be a valid URL'),
  /** Icon identifier for UI rendering */
  icon: LinkIconSchema.optional(),
  /** Optional description shown as subtitle */
  description: z.string().optional(),
});

/**
 * Threshold config schema for GATEKEEPER rules
 * 
 * Unified Badge Evaluation Model - Step 3 (Meaning):
 * - Check returns observedValue (truth)
 * - Threshold applies judgment (meaning): PASS or FAIL
 * 
 * Required for GATEKEEPER blocking rules. Validated semantically in loader.ts.
 */
export const ThresholdOperatorSchema = z.enum(['equals', 'gt', 'gte', 'lt', 'lte']);

export const ThresholdConfigSchema = z.object({
  /** Path to field in observedValue (supports dot notation: 'matchedFiles.length') */
  field: z.string(),
  /** Comparison operator */
  operator: ThresholdOperatorSchema,
  /** Value to compare against */
  value: z.union([z.number(), z.boolean(), z.string()]),
});

// Rule configuration schema
// Note: name, implication, remediation, impact, effort are REQUIRED
// This enables fail-fast at startup if config is incomplete (no runtime fallbacks)
export const RuleConfigSchema = z.object({
  ruleId: z.string(),
  checkId: z.string(),
  name: z.string(), // Human-readable name for UI display (REQUIRED)
  params: z.record(z.unknown()).optional(),
  implication: z.string(), // Why it matters - risk/cost of not fixing (REQUIRED)
  remediation: z.string(), // How to fix in practical terms (REQUIRED)
  impact: ImpactLevelSchema, // HIGH / MEDIUM / LOW (REQUIRED)
  effort: EffortLevelSchema, // S / M / L (REQUIRED)
  missingSignalText: z.string().optional(), // Keep optional (not all checks have telemetry)
  tags: z.array(z.string()).optional(), // Keep optional
  // Human-readable pass/fail criteria for the evidence drawer
  // If absent, auto-formatted from threshold config at view time
  criteriaText: z.string().optional(),
  // blocking: true (default) = rule must pass for badge, false = shown but doesn't affect badge
  blocking: z.boolean().optional(),
  // Threshold for GATEKEEPER rules - determines PASS/FAIL from observedValue
  // Required for blocking GATEKEEPER rules (validated in loader.ts)
  threshold: ThresholdConfigSchema.optional(),
  // External links to documentation/resources (rule-specific)
  // Optional array - if provided, each link must follow RuleLinkSchema
  links: z.array(RuleLinkSchema).optional(),
});

/**
 * LADDER thresholds schema (strict: numbers only, all three required)
 * 
 * Design principle: "Checks expose facts, evaluators apply meaning"
 * - Checks output raw facts (observedValue.value)
 * - Thresholds map value → tier: value <= gold → GOLD, etc.
 * - Lower value = better (convention)
 */
export const LadderThresholdsSchema = z.object({
  gold: z.number(),
  silver: z.number(),
  bronze: z.number(),
});

// ─────────────────────────────────────────────────────────────────
// Badge Configuration — Discriminated Union
// ─────────────────────────────────────────────────────────────────
// Two badge types, each with its own valid set of fields.
// Invalid combos (e.g., GATEKEEPER + GOLD baseline, LADDER without thresholds)
// are structurally unrepresentable — rejected at parse time, not runtime.

/**
 * GATEKEEPER badge: binary pass/fail
 * - baseline: PASS (required for readiness) or NONE (informational)
 * - No thresholds (thresholds are per-rule in RuleConfig.threshold)
 */
export const GatekeeperBadgeSchema = z.object({
  type: z.literal('GATEKEEPER'),
  baseline: GatekeeperBaselineSchema,
});

/**
 * LADDER badge: tiered achievement (GOLD/SILVER/BRONZE)
 * - baseline: tier level required for readiness, or NONE (informational)
 * - thresholds: required numeric tiers for score → tier mapping
 */
export const LadderBadgeSchema = z.object({
  type: z.literal('LADDER'),
  baseline: LadderBaselineSchema,
  thresholds: LadderThresholdsSchema,
});

/**
 * Badge configuration — discriminated on `type`.
 * GATEKEEPER and LADDER each have distinct valid fields.
 */
export const BadgeConfigSchema = z.discriminatedUnion('type', [
  GatekeeperBadgeSchema,
  LadderBadgeSchema,
]);

// Applicability condition schema
export const ApplicableWhenSchema = z.object({
  contextKey: z.string(),
});

/**
 * V3: Vitality thresholds schema for per-rulepack CIRCUIT state derivation
 * 
 * Scan-Cadence Independence: These are HOUR-based thresholds, not scan counts.
 * The same real-world situation produces the same CircuitState regardless of scan frequency.
 */
export const VitalityThresholdsSchema = z.object({
  /** Hours since lastPassedAt before DEGRADING (0 = degrade immediately on fail) */
  degradingAfterHours: z.number().nonnegative(),
  /** Hours since lastPassedAt before DOWN */
  downAfterHours: z.number().positive(),
});

// Rulepack configuration schema
// Note: achievementType removed - now derived from check windowType (STATIC→CORE, ROLLING→CIRCUIT)
export const RulepackConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().min(1, 'Rulepack description is required for Flight Manual'),
  pillarId: z.string(),
  weight: z.number().optional().default(100),
  applicableWhen: ApplicableWhenSchema.optional(),
  badge: BadgeConfigSchema,
  rules: z.array(RuleConfigSchema),
  // Icon identifier for Cores display (lucide icon name, e.g., 'rocket', 'shield')
  icon: z.string().optional(),
  // Rationale: "Why this matters" — surfaced in Flight Manual Ambition section
  rationale: z.string().min(1, 'Rulepack rationale is required for Flight Manual'),
  // V3: Optional per-rulepack vitality thresholds (hour-based)
  // If not specified, global defaults are used
  vitalityThresholds: VitalityThresholdsSchema.optional(),
  // External links to documentation/resources (rulepack-level, general resources)
  // Optional array - if provided, each link must follow RuleLinkSchema
  links: z.array(RuleLinkSchema).optional(),
});

// Pillar configuration schema
// Note: readiness.requiredRulepacks removed — baseline is now on each rulepack's badge config
export const PillarConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().min(1, 'Pillar description is required for Flight Manual'),
});

// Pillars file schema
export const PillarsFileSchema = z.object({
  pillars: z.array(PillarConfigSchema),
});

// Rulepack file schema (single rulepack)
export const RulepackFileSchema = RulepackConfigSchema;

// Scheduler configuration schema
export const SchedulerConfigSchema = z.object({
  /** Enable/disable scheduled scans */
  enabled: z.boolean().default(true),
  /** Cron expression for scheduled scans (default: 6 AM and 6 PM UTC) */
  cronExpression: z.string().default('0 6,18 * * *'),
});

// Type exports
export type ThresholdConfigInput = z.input<typeof ThresholdConfigSchema>;
export type RuleConfigInput = z.input<typeof RuleConfigSchema>;
export type RulepackConfigInput = z.input<typeof RulepackConfigSchema>;
export type PillarConfigInput = z.input<typeof PillarConfigSchema>;
export type SchedulerConfig = z.infer<typeof SchedulerConfigSchema>;
export type RuleLink = z.infer<typeof RuleLinkSchema>;
export type LinkIcon = z.infer<typeof LinkIconSchema>;
