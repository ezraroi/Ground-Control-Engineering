// apps/api/src/api/schemas/spotlight.ts
// Schemas for spotlight/focus area API endpoints

import { z } from 'zod';
import { PaginationResponseSchema } from './common.js';

// Import from centralized enum source
import {
  UpgradeTypeSchema,
  ImpactLevelSchema,
  EffortLevelSchema,
} from '../../domain/schemas/enums.js';

// Spotlight metadata
export const SpotlightMetadataSchema = z.object({
  id: z.string().describe('Spotlight identifier'),
  title: z.string().describe('Display title'),
  description: z.string().describe('Purpose description (why this focus exists)'),
  ui: z.object({
    badgeText: z.string().optional().describe('Badge text override'),
    badgeIcon: z.string().optional().describe('Badge icon identifier'),
  }).optional().describe('UI customization'),
});

// Coverage metadata (secondary, subdued in UI)
export const SpotlightCoverageSchema = z.object({
  evaluatedPct: z.number().min(0).max(100).describe('Percentage of services with telemetry'),
  lastEvalTs: z.string().describe('ISO timestamp of most recent evaluation'),
  teamsCount: z.number().int().describe('Number of teams affected (tooltip only)'),
  servicesCount: z.number().int().describe('Number of services affected (tooltip only)'),
});

// Start here upgrade with evidence link
export const StartHereUpgradeSchema = z.object({
  type: UpgradeTypeSchema,
  title: z.string(),
  action: z.string(),
  priority: z.number(),
  pillarId: z.string(),
  rulepackId: z.string(),
  ruleId: z.string().optional(),
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  tags: z.array(z.string()).optional(),
  affectedServicesCount: z.number().int(),
  // Evidence link - prefer rule-level for trust
  evidenceRuleId: z.string().nullable().describe('Rule ID for evidence link (null = use rulepackId)'),
});

// Top check / protocol for evidence summary (subdued chips)
export const SpotlightTopCheckSchema = z.object({
  ruleId: z.string(),
  title: z.string(),
  failingServices: z.number().int(),
});
export const SpotlightTopProtocolSchema = z.object({
  id: z.string(),
  name: z.string(),
  failingServices: z.number().int(),
});

// Evidence summary (chips only, not KPI panel)
export const SpotlightEvidenceSummarySchema = z.object({
  affectedServicesCount: z.number().int(),
  evaluatedPct: z.number().min(0).max(100),
  lastEvalTs: z.string(),
  topProtocols: z.array(SpotlightTopProtocolSchema).optional(),
  topChecks: z.array(SpotlightTopCheckSchema).optional(),
});

// Protocol top check (max 3 per protocol)
export const ProtocolTopCheckSchema = z.object({
  ruleId: z.string(),
  title: z.string(),
  failingServices: z.number().int().optional(),
});

// Protocol included in spotlight
export const SpotlightProtocolSchema = z.object({
  id: z.string().describe('Rulepack/protocol ID'),
  name: z.string().describe('Display name'),
  description: z.string().optional().describe('Protocol purpose'),
  servicesOneStepAway: z.number().int().optional().describe('Services 1 step from completion (secondary)'),
  topChecks: z.array(ProtocolTopCheckSchema).optional().describe('Top 3 checks by failing count'),
});

// GET /spotlight/:id/brief response
export const SpotlightBriefResponseSchema = z.object({
  spotlight: SpotlightMetadataSchema,
  coverage: SpotlightCoverageSchema,
  evidenceSummary: SpotlightEvidenceSummarySchema,
  startHere: StartHereUpgradeSchema.nullable().describe('Top upgrade matching spotlight'),
  protocols: z.array(SpotlightProtocolSchema).describe('Protocols included in this spotlight'),
});

// Service status summary
export const ServiceStatusSummarySchema = z.enum([
  'blocked',        // Telemetry missing
  'one_step_away',  // 1 step from flight ready
  'failing',        // Multiple failures
  'ready',          // Flight ready
]);

// Service in spotlight scope
export const SpotlightServiceSchema = z.object({
  serviceId: z.string(),
  serviceName: z.string(),
  teamId: z.string(),
  teamName: z.string(),
  statusSummary: ServiceStatusSummarySchema,
  primaryUpgrade: z.object({
    ruleId: z.string(),
    title: z.string(),
  }).optional().describe('Primary upgrade for this service'),
  flightDeckUrl: z.string().describe('Deep link to Flight Deck'),
});

// GET /spotlight/:id/services response
export const SpotlightServicesResponseSchema = z.object({
  services: z.array(SpotlightServiceSchema),
  pagination: PaginationResponseSchema,
});

// Query params for services endpoint
export const SpotlightServicesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50).describe('Number of services'),
  offset: z.coerce.number().int().min(0).default(0).describe('Offset for pagination'),
  q: z.string().optional().describe('Search filter (service name or team name substring)'),
});

// Path params
export const SpotlightIdParamSchema = z.object({
  id: z.string().describe('Spotlight identifier'),
});

// ─────────────────────────────────────────────────────────────────
// Spotlight Card Summary (GET /spotlight/active)
// ─────────────────────────────────────────────────────────────────

export const MatchedProtocolSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const SpotlightCardSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  why: z.string().optional().describe('Coaching-oriented reasoning (from YAML when present)'),
  ui: z.object({
    badgeText: z.string().optional(),
    badgeIcon: z.string().optional(),
  }).optional(),
  scope: z.object({
    servicesAffected: z.number().int(),
    teamsAffected: z.number().int(),
    closestWinsCount: z.number().int(),
  }),
  startHere: z.object({
    title: z.string(),
    action: z.string(),
    impact: ImpactLevelSchema.optional(),
    effort: EffortLevelSchema.optional(),
    rulepackId: z.string(),
    ruleId: z.string().optional(),
  }).nullable().describe('Top upgrade within spotlight scope'),
  matchedProtocols: z.array(MatchedProtocolSchema),
});

export const GetActiveSpotlightResponseSchema = z.object({
  spotlight: SpotlightCardSummarySchema.nullable(),
});
