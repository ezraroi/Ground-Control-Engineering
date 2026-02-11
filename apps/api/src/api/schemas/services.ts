// apps/api/src/api/schemas/services.ts
// Service API schemas

import { z } from 'zod';
import { PaginationQuerySchema, PaginationResponseSchema, IdParamSchema } from './common.js';
import { FocusModeIdSchema } from '../../config/focus-mode-schemas.js';

// Import from centralized enum source
import {
  CheckStatusSchema,
  ErrorKindSchema,
  ImpactLevelSchema,
  EffortLevelSchema,
  BadgeTypeSchema,
  BadgeLevelSchema,
  AchievementTypeSchema,
  ReadinessStatusSchema,
  RiskLevelSchema,
  MoveKindSchema,
} from '../../domain/schemas/enums.js';

// Re-export MoveKindSchema for consumers
export { MoveKindSchema };

// Service metadata schema (collector routing hints from Backstage annotations)
export const ServiceMetadataSchema = z.object({
  projectPath: z.string().optional().describe('GitLab project path (e.g., "appsflyer/metadata-api")'),
  projectId: z.string().optional().describe('GitLab project ID'),
  k8sCluster: z.string().optional().describe('Kubernetes cluster name'),
}).passthrough().nullable();

// Service entity schema
export const ServiceSchema = z.object({
  id: z.string().describe('Service ID (e.g., "metadata-api")'),
  displayName: z.string().describe('Human-readable service name (from metadata.title or metadata.name)'),
  ownerTeamId: z.string().describe('Owning team ID (e.g., "platform-team")'),
  repoRef: z.string().nullable().describe('Repository ref (e.g., "repository:default/repo-name")'),
  lifecycle: z.string().nullable().describe('Lifecycle stage (e.g., "production")'),
  language: z.string().nullable().describe('Programming language (e.g., "Node", "Go")'),
  serviceMetadata: ServiceMetadataSchema.describe('Collector routing hints from Backstage annotations'),
});

// List services
export const ListServicesQuerySchema = PaginationQuerySchema.extend({
  teamId: z.string().optional().describe('Filter by team ID'),
  lifecycle: z.string().optional().describe('Filter by lifecycle stage'),
});

export const ListServicesResponseSchema = z.object({
  data: z.array(ServiceSchema),
  pagination: PaginationResponseSchema,
});

// Get service
export const GetServiceParamsSchema = IdParamSchema;
export const GetServiceResponseSchema = ServiceSchema;

// Get service snapshot
export const GetServiceSnapshotParamsSchema = IdParamSchema;

// Note: Enum schemas imported from domain/schemas/enums.ts

// View check result - truth + config hydrated at view-time
const ViewCheckResultSchema = z.object({
  // Identity
  ruleId: z.string(),
  checkId: z.string(),
  pillarId: z.string(),
  rulepackId: z.string(),

  // Truth
  status: CheckStatusSchema,
  observedValue: z.unknown(),
  displayValue: z.string(),
  message: z.string().optional(),

  // Signal semantics (only for ERROR)
  missingContextKey: z.string().optional(),
  errorKind: ErrorKindSchema.optional(),

  // Badge evaluation role (derived from config at view-time)
  affectsBadge: z.boolean().describe('Whether this rule contributed to badge determination'),

  // Config (from YAML at view-time)
  implication: z.string().optional(),
  remediation: z.string().optional(),
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  tags: z.array(z.string()).optional(),

  // Missing signal narrative
  missingSignalText: z.string().optional(),
});

// Badge result for a rulepack
const RulepackBadgeResultSchema = z.object({
  rulepackId: z.string(),
  pillarId: z.string(),
  badgeType: BadgeTypeSchema,
  badgeLevel: BadgeLevelSchema,
  achievementType: AchievementTypeSchema, // Core/Circuit classification
  baselineRequired: BadgeLevelSchema.optional(),
  baselineMet: z.boolean(),
  rationale: z.string().optional(),
});

// Complete rulepack evaluation result
const RulepackResultSchema = z.object({
  rulepackId: z.string(),
  pillarId: z.string(),
  badge: RulepackBadgeResultSchema,
  rulepackScore: z.number(),
  checks: z.array(ViewCheckResultSchema),
});

// Context error (telemetry debugging)
const ContextErrorSchema = z.object({
  kind: ErrorKindSchema,
  message: z.string(),
});

// Telemetry coverage
const TelemetryCoverageSchema = z.object({
  evaluatedRuleCount: z.number(),
  totalRuleCount: z.number(),
  blockedRuleCount: z.number(),
  notApplicableRuleCount: z.number(),
});

// V2: Go/No-Go pending status
const GoNoGoPendingSchema = z.object({
  pillarId: z.string(),
  remainingItems: z.number(),
});

// Full evaluation snapshot - the immutable record
export const ServiceSnapshotSchema = z.object({
  serviceId: z.string(),
  timestamp: z.string().datetime(),
  scoringPolicyVersion: z.string(),

  // Coverage / fairness
  telemetryCoverage: TelemetryCoverageSchema,

  // Pillar-level aggregation
  pillarScores: z.record(z.string(), z.number()),
  pillarReadiness: z.record(z.string(), ReadinessStatusSchema),
  pillarReadinessReasons: z.record(z.string(), z.string()).optional(),

  // Rulepack-level details (the "why" for UI)
  rulepackResults: z.array(RulepackResultSchema),

  // Resilience metadata (debugging)
  contextErrors: z.record(z.string(), ContextErrorSchema),

  // Computed global score (optional for backwards compat)
  globalScore: z.number().optional(),

  // V2: Achievement metrics
  coreCount: z.number().describe('Count of earned Cores (permanent badges)'),
  circuitCount: z.number().describe('Count of nominal Circuits (windowed badges)'),

  // V2: Risk assessment
  riskLevel: RiskLevelSchema.describe('Service risk level'),
  riskDrivers: z.array(z.string()).describe('Evidence for risk level'),
  goNoGoPending: z.array(GoNoGoPendingSchema).optional().describe('Pillars close to mastery'),
});

// V2: Focus mode enum for filtering recommendations
// Single source of truth: reuse the schema from focus-mode config
export const FocusModeSchema = FocusModeIdSchema;

// Note: MoveKindSchema imported from domain/schemas/enums.ts

// V3: Move metadata
export const UpgradeMoveSchema = z.object({
  kind: MoveKindSchema,
  description: z.string(),
  delta: z.number().optional().describe('1 if this completes the final baseline item for Go/No-Go'),
});

// Re-export from common for backward compatibility
export { UpgradeTypeSchema, UpgradeRecommendationSchema } from './common.js';
import { UpgradeRecommendationSchema as BaseUpgradeRecommendationSchema } from './common.js';

// V3: Enhanced candidate upgrade with explainability
export const CandidateUpgradeSchema = BaseUpgradeRecommendationSchema.extend({
  score: z.number().describe('Computed leverage score'),
  isClosestWin: z.boolean().describe('True if this is the only remaining blocker'),
  completesGoNoGo: z.boolean().describe('True if completing this makes pillar Flight Ready'),
  moves: UpgradeMoveSchema.describe('Move metadata describing what this upgrade accomplishes'),
  explainWhyChosen: z.array(z.string()).describe('Human-readable explanations'),
  confidence: z.number().min(0.3).max(1.0).describe('Confidence level based on telemetry coverage'),
});

// V3: Next Best Upgrade result
export const NextBestUpgradeResultSchema = z.object({
  primary: CandidateUpgradeSchema.nullable().describe('The highest-leverage upgrade, or null if no candidates'),
  alternatives: z.array(CandidateUpgradeSchema).describe('2-3 alternative upgrades'),
  computedAtTs: z.string().datetime().describe('ISO timestamp when this result was computed'),
});

// V3: New response format with primary + alternatives
export const GetServiceNextBestUpgradeResponseSchema = NextBestUpgradeResultSchema;

// Get service history
export const GetServiceHistoryParamsSchema = IdParamSchema;
export const ServiceHistoryEntrySchema = z.object({
  date: z.string().datetime(),
  globalScore: z.number(),
  pillarScores: z.record(z.string(), z.number()),
});

export const GetServiceHistoryResponseSchema = z.object({
  history: z.array(ServiceHistoryEntrySchema),
});
