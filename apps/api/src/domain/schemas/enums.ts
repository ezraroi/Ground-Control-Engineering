// apps/api/src/domain/schemas/enums.ts
// Single source of truth for all domain enum Zod schemas
// Adding a new value? Update HERE ONLY - all consumers auto-inherit.
//
// Design Principles:
// - DRY: Each enum defined once
// - OCP: New values added here propagate to all consumers
// - Fail-Fast: TypeScript compiler catches missing imports immediately
// - Define Once: Constant accessors (CHECK_STATUS, BADGE_LEVEL, etc.) eliminate raw strings

import { z } from 'zod';

// ─────────────────────────────────────────────────────────────────
// Check/Evaluation Domain
// ─────────────────────────────────────────────────────────────────
export const CheckStatusSchema = z.enum(['PASS', 'NOT_MET', 'WARN', 'ERROR']);
export const ErrorKindSchema = z.enum(['COLLECTOR_FAILED', 'NOT_APPLICABLE']);
export const ImpactLevelSchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);
export const EffortLevelSchema = z.enum(['SMALL', 'MODERATE', 'SIGNIFICANT']);

// ─────────────────────────────────────────────────────────────────
// Badge/Achievement Domain
// ─────────────────────────────────────────────────────────────────
export const BadgeTypeSchema = z.enum(['GATEKEEPER', 'LADDER']);
export const BadgeLevelSchema = z.enum([
  'PASS', 'NOT_MET', 'BRONZE', 'SILVER', 'GOLD', 'NOT_EVALUATED',
]);
export const AchievementTypeSchema = z.enum(['CORE', 'CIRCUIT']);
export const RulepackApplicabilitySchema = z.enum(['APPLICABLE', 'NOT_APPLICABLE', 'BLOCKED']);

// ─────────────────────────────────────────────────────────────────
// Readiness/Risk Domain
// ─────────────────────────────────────────────────────────────────
export const ReadinessStatusSchema = z.enum(['FLIGHT_READY', 'PRE_FLIGHT', 'TELEMETRY_MISSING']);
export const RiskLevelSchema = z.enum(['NOMINAL', 'WATCHLIST', 'HOLD']);

// ─────────────────────────────────────────────────────────────────
// Recommendation Domain
// ─────────────────────────────────────────────────────────────────
export const UpgradeTypeSchema = z.enum([
  'UNBLOCK_TELEMETRY', 'REACH_BASELINE', 'PROTECT_VITALITY',
  'REDUCE_FRICTION', 'OPTIMIZE',
]);
export const MoveKindSchema = z.enum([
  'telemetry', 'baseline', 'vitality', 'friction', 'optimize',
]);

// Note: FocusModeIdSchema lives in config/focus-mode-schemas.ts
// It's a config-layer constraint, not a domain concept.

// ─────────────────────────────────────────────────────────────────
// Trajectory/Momentum Domain
// ─────────────────────────────────────────────────────────────────
export const MomentumTimeframeSchema = z.enum(['7d', '30d', '90d']);
export const MomentumTrendSchema = z.enum(['up', 'down', 'flat']);

// ─────────────────────────────────────────────────────────────────
// Celebration Domain (Charter v4.0 Tone Model)
// ─────────────────────────────────────────────────────────────────
export const CelebrationTierSchema = z.enum(['crew_encouragement', 'earned_celebration', 'full_mastery']);

// ─────────────────────────────────────────────────────────────────
// Flight Deck View Domain
// ─────────────────────────────────────────────────────────────────
export const ReadinessStateSchema = z.enum(['flight_ready', 'preflight', 'telemetry_missing']);
export const ProtocolStateSchema = z.enum(['met', 'below', 'telemetry_missing', 'not_applicable']);
export const CircuitStateSchema = z.enum(['nominal', 'degrading', 'down']);
export const CoreStateSchema = z.enum(['earned', 'not_earned', 'telemetry_missing', 'not_applicable']);
export const RuleStateSchema = z.enum(['pass', 'not_met', 'warn', 'missing_signal']);
export const EvidenceConclusionStateSchema = z.enum([
  'passed', 'not_met', 'warning', 'blocked', 'not_applicable',
]);

// ─────────────────────────────────────────────────────────────────
// Type Exports (inferred from Zod schemas)
// ─────────────────────────────────────────────────────────────────
export type CheckStatus = z.infer<typeof CheckStatusSchema>;
export type ErrorKind = z.infer<typeof ErrorKindSchema>;
export type ImpactLevel = z.infer<typeof ImpactLevelSchema>;
export type EffortLevel = z.infer<typeof EffortLevelSchema>;
export type BadgeType = z.infer<typeof BadgeTypeSchema>;
export type BadgeLevel = z.infer<typeof BadgeLevelSchema>;
export type AchievementType = z.infer<typeof AchievementTypeSchema>;
export type RulepackApplicability = z.infer<typeof RulepackApplicabilitySchema>;
export type CelebrationTier = z.infer<typeof CelebrationTierSchema>;
export type ReadinessStatus = z.infer<typeof ReadinessStatusSchema>;
export type RiskLevel = z.infer<typeof RiskLevelSchema>;
export type UpgradeType = z.infer<typeof UpgradeTypeSchema>;
export type MoveKind = z.infer<typeof MoveKindSchema>;
export type MomentumTimeframe = z.infer<typeof MomentumTimeframeSchema>;
export type MomentumTrend = z.infer<typeof MomentumTrendSchema>;
export type ReadinessState = z.infer<typeof ReadinessStateSchema>;
export type ProtocolState = z.infer<typeof ProtocolStateSchema>;
export type CircuitState = z.infer<typeof CircuitStateSchema>;
export type CoreState = z.infer<typeof CoreStateSchema>;
export type RuleState = z.infer<typeof RuleStateSchema>;
export type EvidenceConclusionState = z.infer<typeof EvidenceConclusionStateSchema>;

// ─────────────────────────────────────────────────────────────────
// Constant Accessors (define once, reference everywhere)
//
// Usage: CHECK_STATUS.NOT_MET instead of raw 'NOT_MET' string.
// If the value ever changes again, update the Zod schema above — done.
// ─────────────────────────────────────────────────────────────────
export const CHECK_STATUS = CheckStatusSchema.enum;
export const BADGE_LEVEL = BadgeLevelSchema.enum;
export const RULE_STATE = RuleStateSchema.enum;
export const EVIDENCE_CONCLUSION = EvidenceConclusionStateSchema.enum;
