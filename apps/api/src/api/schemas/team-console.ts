// apps/api/src/api/schemas/team-console.ts
// V3 Squad Console API schemas

import { z } from 'zod';
import { 
  IdParamSchema, 
  UpgradeRecommendationSchema,
  ImpactLevelSchema,
  EffortLevelSchema,
  MomentumTrendSchema,
  MomentumDataSchema,
  OrgCoachingLabelsSchema,
} from './common.js';
import { ReadinessDistributionSchema, CelebrationSchema } from './mission-map.js';
import { FocusModeIdSchema } from '../../config/focus-mode-schemas.js';

// Import from centralized enum source
import {
  ReadinessStatusSchema,
  MomentumTimeframeSchema,
} from '../../domain/schemas/enums.js';

// ─────────────────────────────────────────────────────────────────
// Common schemas
// ─────────────────────────────────────────────────────────────────

// Re-export Momentum schemas
export { MomentumTrendSchema, MomentumDataSchema };

// Re-export ReadinessStatusSchema from centralized source
export { ReadinessStatusSchema };

// Re-export from common for backward compatibility
export { ImpactLevelSchema, EffortLevelSchema };

// ─────────────────────────────────────────────────────────────────
// Team Huddle schemas
// ─────────────────────────────────────────────────────────────────

export const PillarReadinessDataSchema = z.object({
  distributions: z.record(z.string(), ReadinessDistributionSchema).describe('Per-pillar service readiness distributions'),
  pillarOrder: z.array(z.string()).describe('Ordered pillar IDs'),
  pillarNames: z.record(z.string(), z.string()).describe('Pillar display names'),
  pillarDescriptions: z.record(z.string(), z.string()).describe('Pillar descriptions for tooltips'),
  totalServices: z.number().int().describe('Total services in distributions'),
});

export const TeamHuddleSchema = z.object({
  teamId: z.string(),
  teamName: z.string(),
  readinessDistribution: ReadinessDistributionSchema,
  totalServices: z.number().int(),
  closestWinsCount: z.number().int().describe('Services 1 step from FLIGHT_READY'),
  coveragePct: z.number().min(0).max(100).describe('Percentage of services with telemetry'),
  lastEvaluatedAt: z.string().describe('ISO timestamp of most recent evaluation'),
  topBlocker: UpgradeRecommendationSchema.nullable().describe('Top blocker affecting most services'),
  momentum: MomentumDataSchema.describe('Momentum trajectory data'),
  pillarReadiness: PillarReadinessDataSchema.describe('Per-pillar readiness distributions with metadata'),
  coachingLabels: OrgCoachingLabelsSchema,
});

export const GetTeamHuddleParamsSchema = IdParamSchema;

export const GetTeamHuddleQuerySchema = z.object({
  timeWindow: MomentumTimeframeSchema.default('7d').describe('Time window for momentum'),
});

export const GetTeamHuddleResponseSchema = TeamHuddleSchema;

// ─────────────────────────────────────────────────────────────────
// Team Upgrades schemas
// ─────────────────────────────────────────────────────────────────

export const TeamUpgradesQuerySchema = z.object({
  pillar: z.string().optional().describe('Filter by pillar ID'),
  focusMode: FocusModeIdSchema.optional(),
  max: z.coerce.number().int().min(1).max(10).default(3),
});

// Team upgrade extends base UpgradeRecommendation with team-specific fields
export const TeamUpgradeRecommendationSchema = UpgradeRecommendationSchema.extend({
  // Team-level additions
  affectedServiceIds: z.array(z.string()).optional().describe('IDs of affected services'),
});

export const GetTeamUpgradesParamsSchema = IdParamSchema;

export const GetTeamUpgradesResponseSchema = z.object({
  recommendations: z.array(TeamUpgradeRecommendationSchema),
});

// ─────────────────────────────────────────────────────────────────
// Team Services Table schemas
// ─────────────────────────────────────────────────────────────────

export const TeamServicesTableQuerySchema = z.object({
  segment: z.enum(['all', 'flight_ready', 'preflight', 'telemetry_missing']).default('all'),
  search: z.string().optional().describe('Search query for service names'),
  sortBy: z.enum(['name', 'nextStep']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});

export const TeamServiceRowSchema = z.object({
  serviceId: z.string(),
  serviceName: z.string(),
  readinessStatus: ReadinessStatusSchema,
  hasTelemetry: z.boolean(),
  nextStep: UpgradeRecommendationSchema.nullable().describe('Merged coaching action: closestWin (priority) or topUpgrade fallback'),
  coreCount: z.number().int(),
  circuitCount: z.number().int(),
  attentionCircuitCount: z.number().int(),
  momentum: MomentumDataSchema.describe('Momentum trajectory data'),
});

export const GetTeamServicesTableParamsSchema = IdParamSchema;

export const GetTeamServicesTableResponseSchema = z.object({
  services: z.array(TeamServiceRowSchema),
});

// ─────────────────────────────────────────────────────────────────
// Team Vitality schemas (V3)
// ─────────────────────────────────────────────────────────────────

export const DegradingCircuitSchema = z.object({
  id: z.string(),
  title: z.string(),
  expiresAt: z.string().describe('ISO timestamp when circuit goes DOWN'),
  pctRemaining: z.number().min(0).max(100).describe('Percentage remaining before DOWN'),
  rulepackId: z.string().optional(),
  serviceId: z.string().describe('Service ID where circuit is degrading'),
  serviceName: z.string().describe('Human-readable service name'),
});

export const TeamVitalitySchema = z.object({
  servicesFullyNominalCount: z.number().int().describe('Services where ALL circuits are NOMINAL'),
  totalServicesWithCircuits: z.number().int().describe('Total services with at least one circuit'),
  degradingCount: z.number().int().describe('Total degrading circuits count'),
  downCount: z.number().int().describe('Total down circuits count'),
  degradingCircuits: z.array(DegradingCircuitSchema).describe('Top 3 degrading circuits (soonest first)'),
  allNominal: z.boolean().describe('True when all services are fully nominal'),
  celebration: CelebrationSchema.optional().describe('Tier-aware celebration when circuits + readiness warrant it'),
});

export const GetTeamVitalityParamsSchema = IdParamSchema;

export const GetTeamVitalityQuerySchema = z.object({});

export const GetTeamVitalityResponseSchema = TeamVitalitySchema;

// ─────────────────────────────────────────────────────────────────
// Closest Wins schemas
// ─────────────────────────────────────────────────────────────────

export const ClosestWinBlockingItemSchema = z.object({
  rulepackId: z.string(),
  rulepackName: z.string(),
  ruleId: z.string().optional(),
  ruleName: z.string().optional(),
  pillarId: z.string(),
  pillarName: z.string(),
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  implication: z.string().optional(),
});

export const ClosestWinServiceSchema = z.object({
  serviceId: z.string(),
  serviceName: z.string(),
  teamId: z.string(),
  teamName: z.string(),
  blockingItem: ClosestWinBlockingItemSchema,
  progress: z.object({
    baselinesMetCount: z.number().int(),
    baselinesRequiredCount: z.number().int(),
  }),
});

export const ClosestWinsCoachingSchema = z.object({
  headline: z.string().describe('Impact headline for the drawer'),
  guidance: z.string().describe('Team-specific coaching guidance'),
});

export const ClosestWinsCommonBlockerSchema = z.object({
  rulepackId: z.string(),
  rulepackName: z.string(),
  servicesCount: z.number().int().describe('Number of closest-win services blocked by this rulepack'),
});

export const ClosestWinsReadinessImpactSchema = z.object({
  currentFlightReadyCount: z.number().int(),
  currentFlightReadyPct: z.number().min(0).max(100),
  projectedFlightReadyCount: z.number().int(),
  projectedFlightReadyPct: z.number().min(0).max(100),
  totalServices: z.number().int(),
});

export const GetClosestWinsParamsSchema = IdParamSchema;

export const GetClosestWinsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().optional().describe('Search query for service or team names'),
});

export const GetClosestWinsResponseSchema = z.object({
  count: z.number().int().describe('Total number of closest win services'),
  services: z.array(ClosestWinServiceSchema),
  pagination: z.object({
    total: z.number().int(),
    offset: z.number().int(),
    limit: z.number().int(),
  }),
  coaching: ClosestWinsCoachingSchema,
  readinessImpact: ClosestWinsReadinessImpactSchema,
  commonBlockers: z.array(ClosestWinsCommonBlockerSchema),
  lastEvaluatedAt: z.string().describe('ISO timestamp of most recent evaluation'),
});
