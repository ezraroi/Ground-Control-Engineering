// apps/api/src/api/schemas/common.ts
// Shared schemas for API routes

import { z } from 'zod';

// Import from centralized enum source
import {
  UpgradeTypeSchema,
  ImpactLevelSchema,
  EffortLevelSchema,
  MomentumTimeframeSchema,
  MomentumTrendSchema,
} from '../../domain/schemas/enums.js';

// Re-export for other API schema files
export {
  UpgradeTypeSchema,
  ImpactLevelSchema,
  EffortLevelSchema,
  MomentumTimeframeSchema,
  MomentumTrendSchema,
};

// Pagination
export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20).describe('Number of items per page'),
  offset: z.coerce.number().int().min(0).default(0).describe('Number of items to skip'),
});

export const PaginationResponseSchema = z.object({
  limit: z.number(),
  offset: z.number(),
  total: z.number(),
});

// Common error responses
export const ErrorResponseSchema = z.object({
  error: z.string().describe('Error message'),
  code: z.string().optional().describe('Error code'),
});

export const NotFoundResponseSchema = z.object({
  error: z.literal('Not found'),
});

export const InternalErrorResponseSchema = z.object({
  statusCode: z.literal(500),
  error: z.literal('Internal Server Error'),
  message: z.string(),
  details: z.array(z.string()).optional(),
});

// Health check
export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  timestamp: z.string().datetime(),
});

// ID parameters
export const IdParamSchema = z.object({
  id: z.string().describe('Resource identifier'),
});

// Spotlight decoration (backend-computed, for org focus badge rendering)
export const SpotlightDecorationSchema = z.object({
  id: z.string().describe('Spotlight identifier'),
  title: z.string().describe('Display title for badge tooltip'),
  kind: z.literal('org_focus').optional().describe('Kind of spotlight'),
});

// ─────────────────────────────────────────────────────────────────
// Coaching topic vocabulary (reused across mission-map, team-console)
// ─────────────────────────────────────────────────────────────────

export const TopicVocabularySchema = z.object({
  label: z.string().describe('Display label for the topic'),
  description: z.string().describe('Tooltip text explaining the topic'),
  shortDescription: z.string().describe('Brief subtext for the topic'),
});

export const OrgCoachingLabelsSchema = z.object({
  signalCoverage: TopicVocabularySchema,
  closestWins: TopicVocabularySchema,
  nominalCircuits: TopicVocabularySchema,
}).describe('Backend-owned topic vocabulary for coaching stat cards');

// ─────────────────────────────────────────────────────────────────
// Unified Upgrade/Recommendation schemas
// Note: Base enum schemas imported from domain/schemas/enums.ts above
// ─────────────────────────────────────────────────────────────────

/**
 * Momentum data schema
 * Hybrid model: Core bursts (one-time) + Circuit daily accrual
 * 
 * Altitude-aware optional fields:
 * - Team view: deltaPerService, serviceCount
 * - Org view: gainingFleetPct, gainingServiceCount
 */
export const MomentumDataSchema = z.object({
  timeframe: MomentumTimeframeSchema.describe('Timeframe for the trajectory data'),
  series: z.array(z.number()).describe('Daily momentum values'),
  delta: z.number().describe('Sum of momentum over the window'),
  trend: MomentumTrendSchema.describe('Trend direction: up/down/flat'),
  dailyRate: z.number().describe('Current daily momentum rate'),
  // Display labels (backend-computed, altitude-aware)
  headlineLabel: z.string().describe('Direction word at all altitudes (P-M4: direction over magnitude)'),
  subtextLabel: z.string().describe('Secondary context line (timeframe + trend arrow)'),
  tooltipText: z.string().describe('Human-readable explanation of what drives this momentum (P-M3 inspectability)'),
  directionLabel: z.string().describe('One-word direction label (P-M8): gaining/steady/easing'),
  // Raw altitude-aware fields (optional, for data consumers)
  deltaPerService: z.number().optional().describe('Team view: delta normalized by service count'),
  serviceCount: z.number().optional().describe('Team/Org view: number of services'),
  gainingFleetPct: z.number().optional().describe('Org view: percentage of services gaining momentum (delta > 0)'),
  gainingServiceCount: z.number().optional().describe('Org view: count of services gaining momentum (delta > 0)'),
});

/**
 * Canonical UpgradeRecommendation schema - base for all upgrade/recommendation data
 */
export const UpgradeRecommendationSchema = z.object({
  // Identity (REQUIRED for drawer routing)
  type: UpgradeTypeSchema,
  recommendationKey: z.string().describe('Unique key for drawer routing - format: pillarId:rulepackId:ruleId'),

  // Display
  title: z.string(),
  upgradeTitle: z.string().optional().describe('Specific rule name for subtitle'),

  // Backend-owned vocabulary (following MomentumDataSchema pattern)
  typeLabel: z.string().describe('Human-readable label for the upgrade type (e.g., "Reach Baseline")'),
  typeDescription: z.string().describe('Tooltip text explaining what this upgrade type means'),

  // Coaching payload
  action: z.string().optional().describe('Action to take'),
  implication: z.string().optional().describe('Why this matters'),
  remediation: z.string().optional().describe('How to fix'),

  // Prioritization
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  priority: z.number().optional(),

  // Lineage
  pillarId: z.string().optional(),
  rulepackId: z.string().optional(),
  ruleId: z.string().optional(),
  checkId: z.string().optional(),

  // Scope
  affectedServicesCount: z.number().int().optional().describe('Number of services affected'),
  evidence: z.string().optional(),

  // Tags & decoration
  tags: z.array(z.string()).optional(),
  spotlight: SpotlightDecorationSchema.optional(),
});
