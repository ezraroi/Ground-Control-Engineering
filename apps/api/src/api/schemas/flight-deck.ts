// apps/api/src/api/schemas/flight-deck.ts
// Flight Deck API schemas

import { z } from 'zod';
import { 
  IdParamSchema, 
  SpotlightDecorationSchema,
  UpgradeTypeSchema,
  ImpactLevelSchema,
  EffortLevelSchema,
  MomentumDataSchema,
  MomentumTimeframeSchema,
} from './common.js';
import { FocusModeSchema } from './services.js';
import { CelebrationSchema } from './mission-map.js';

// Import from centralized enum source
import {
  ReadinessStateSchema,
  ProtocolStateSchema,
  CircuitStateSchema,
  BadgeTypeSchema,
  RuleStateSchema,
  CoreStateSchema,
  AchievementTypeSchema,
  MoveKindSchema,
} from '../../domain/schemas/enums.js';

// Re-export for consumers
export {
  ReadinessStateSchema,
  ProtocolStateSchema,
  CircuitStateSchema,
  BadgeTypeSchema,
  RuleStateSchema,
  CoreStateSchema,
  AchievementTypeSchema,
};

// TimeframeSchema is now imported from common.ts as MomentumTimeframeSchema
export const TimeframeSchema = MomentumTimeframeSchema;

// ─────────────────────────────────────────────────────────────────
// Cockpit Header schemas
// Note: Enum schemas imported from domain/schemas/enums.ts above
// ─────────────────────────────────────────────────────────────────

export const CoreSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().optional(),
  earnedAt: z.string().datetime().optional(),
  icon: z.string(),
  rationale: z.string().optional(),
  verifiedAt: z.string().datetime().optional(),
  rulepackId: z.string().optional(),
  pillarId: z.string().optional(),
  pillarName: z.string().optional(),
  state: CoreStateSchema,
  // Backend-owned vocabulary
  stateLabel: z.string().describe('Human-readable state label (e.g., "Earned")'),
  stateDescription: z.string().describe('Tooltip explaining this state'),
  requiredForReadiness: z.boolean().describe('Whether this Core contributes to Flight Ready readiness'),
  readinessHint: z.string().describe('Backend-owned readiness context (e.g., "Required for Flight Ready")'),
  recommendationKey: z.string().optional().describe('Recommendation key for drawer routing (only for not_earned cores)'),
  upgradeType: UpgradeTypeSchema.optional().describe('Upgrade type for drawer routing (only for not_earned cores)'),
});

export const CircuitSchema = z.object({
  id: z.string(),
  title: z.string(),
  state: CircuitStateSchema,
  // Backend-owned vocabulary
  stateLabel: z.string().describe('Human-readable state label (e.g., "Nominal")'),
  stateDescription: z.string().describe('Contextual tooltip (includes threshold info for degrading/down)'),
  healthRatio: z.number().min(0).max(1),
  windowHint: z.string().optional(),
  rulepackId: z.string().optional(),
});

export const CoverageInfoSchema = z.object({
  evaluatedPct: z.number().min(0).max(100),
  lastEvaluatedAt: z.string().datetime(),
  label: z.string().describe('Backend-owned display label for evaluation coverage'),
  description: z.string().describe('Backend-owned tooltip description for evaluation coverage'),
});

// MomentumDataSchema is now imported from common.ts

export const ServiceCockpitSchema = z.object({
  serviceId: z.string(),
  serviceName: z.string().describe('Human-readable service name'),
  ownerTeamId: z.string().optional().describe('Owning team ID (for routing/linking)'),
  ownerTeamName: z.string().optional().describe('Owning team display name'),
  repoUrl: z.string().optional(),
  backstageUrl: z.string().optional(),
  stack: z.string().optional(),
  readiness: z.object({
    overall: ReadinessStateSchema,
    overallLabel: z.string().describe('Human-readable readiness label'),
    overallDescription: z.string().describe('Tooltip explaining the readiness state'),
    byPillar: z.record(z.string(), ReadinessStateSchema).optional(),
  }),
  coverage: CoverageInfoSchema,
  cores: z.array(CoreSchema),
  totalCoresAvailable: z.number(),
  totalCoresRequired: z.number().describe('Number of cores required for Flight Ready'),
  circuits: z.array(CircuitSchema),
  momentum: MomentumDataSchema,
  celebration: CelebrationSchema.optional().describe('Tier-aware celebration when circuits + readiness warrant it'),
});

// ─────────────────────────────────────────────────────────────────
// Next Best Upgrade schemas
// ─────────────────────────────────────────────────────────────────

export const NextBestUpgradeMoveSchema = z.object({
  kind: MoveKindSchema,
  description: z.string(),
});

export const UpgradeEvidenceSchema = z.object({
  evaluatedCoveragePct: z.number(),
  lastEvalTs: z.string().datetime(),
  primarySignals: z.array(z.object({
    key: z.string(),
    source: z.string(),
  })).optional(),
  ruleId: z.string().optional(),
  checkId: z.string().optional(),
  protocolId: z.string().optional(),
});

export const UpgradeAlternativeSchema = z.object({
  id: z.string().describe('Unique identifier (alias for recommendationKey)'),
  type: UpgradeTypeSchema.describe('Upgrade type for UI styling'),
  recommendationKey: z.string().describe('Unique key for drawer routing'),
  title: z.string(),
  // Backend-owned vocabulary
  typeLabel: z.string().describe('Human-readable label for the upgrade type'),
  typeDescription: z.string().describe('Tooltip text explaining this upgrade type'),
  impact: ImpactLevelSchema,
  effort: EffortLevelSchema,
  spotlight: SpotlightDecorationSchema.optional().describe('Spotlight decoration if matched'),
});

export const NextBestUpgradeSchema = z.object({
  id: z.string().describe('Unique identifier (alias for recommendationKey)'),
  type: UpgradeTypeSchema.describe('Upgrade type for UI styling'),
  recommendationKey: z.string().describe('Unique key for drawer routing'),
  title: z.string(),
  // Backend-owned vocabulary
  typeLabel: z.string().describe('Human-readable label for the upgrade type'),
  typeDescription: z.string().describe('Tooltip text explaining this upgrade type'),
  implication: z.string().optional(),
  remediation: z.string().optional(),
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  moves: NextBestUpgradeMoveSchema,
  evidence: UpgradeEvidenceSchema,
  rulepackId: z.string().optional(),
  ruleId: z.string().optional(),
  remediationUrl: z.string().optional(),
  alternatives: z.array(UpgradeAlternativeSchema).optional(),
  spotlight: SpotlightDecorationSchema.optional().describe('Spotlight decoration if matched'),
});

// ─────────────────────────────────────────────────────────────────
// Shared schemas (used by multiple sections)
// ─────────────────────────────────────────────────────────────────

export const TopRuleInfoSchema = z.object({
  ruleId: z.string(),
  title: z.string(),
  state: z.string(),
  evidenceUrl: z.string().optional(),
});

// ─────────────────────────────────────────────────────────────────
// Flight Readiness schemas (replaces Mastery Ladder)
// ─────────────────────────────────────────────────────────────────

export const FlightReadinessSchema = z.object({
  totalProtocols: z.number().int(),
  metCount: z.number().int(),
  belowCount: z.number().int(),
  isFlightReady: z.boolean(),
});

export const ProtocolFilterSchema = z.enum(['below', 'at_baseline', 'all']);

// ─────────────────────────────────────────────────────────────────
// Protocol schemas
// ─────────────────────────────────────────────────────────────────

export const ProtocolSummarySchema = z.object({
  protocolId: z.string(),
  name: z.string(),
  purpose: z.string(),
  state: ProtocolStateSchema,
  // Backend-owned vocabulary
  stateLabel: z.string().describe('Human-readable protocol state label'),
  stateDescription: z.string().describe('Tooltip explaining the protocol state'),
  badgeTypeLabel: z.string().optional().describe('Human-readable badge type label'),
  badgeTypeDescription: z.string().optional().describe('Tooltip explaining the badge mechanism'),
  achievementType: AchievementTypeSchema.optional().describe('Core (Foundation) or Circuit (Vitality)'),
  badgeType: BadgeTypeSchema.optional(),
  baseline: z.string().optional(),
  currentLevel: z.string().optional(),
  topRule: TopRuleInfoSchema.optional(),
  urls: z.object({
    openUrl: z.string().optional(),
    evidenceUrl: z.string().optional(),
  }).optional(),
  // Sort-support fields (materialized for client-side sorting)
  pillarId: z.string().optional().describe('Pillar this protocol belongs to'),
  blockerCount: z.number().int().optional().describe('Number of failing/blocked rules'),
  topBlockerEffort: z.string().optional().describe('Effort of the top blocking rule'),
  topBlockerImpact: z.string().optional().describe('Impact of the top blocking rule'),
  requiredForReadiness: z.boolean().describe('Whether this protocol contributes to Flight Ready readiness'),
});

export const ProtocolRuleSchema = z.object({
  ruleId: z.string(),
  title: z.string(),
  state: RuleStateSchema,
  implication: z.string().optional(),
  remediation: z.string().optional(),
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  tags: z.array(z.string()).optional(),
  displayValue: z.string().optional(),
  /** Whether this rule blocks baseline readiness (backend-computed) */
  isBaselineCritical: z.boolean(),
  remediationUrl: z.string().optional(),
  evidenceUrl: z.string().optional(),
});

// Note: AchievementTypeSchema imported from domain/schemas/enums.ts above

export const ProtocolDetailSchema = z.object({
  protocolId: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  state: ProtocolStateSchema,
  // Backend-owned vocabulary
  stateLabel: z.string().describe('Human-readable protocol state label'),
  stateDescription: z.string().describe('Tooltip explaining the protocol state'),
  badgeType: BadgeTypeSchema.optional(),
  /** Achievement type for rule grouping (CORE/CIRCUIT) */
  achievementType: AchievementTypeSchema.optional(),
  baseline: z.string().optional(),
  currentLevel: z.string().optional(),
  rules: z.array(ProtocolRuleSchema),
});

// ─────────────────────────────────────────────────────────────────
// Evidence schemas
// ─────────────────────────────────────────────────────────────────

// Evidence V2 - Extended evidence link
export const EvidenceLinkSchema = z.object({
  title: z.string().describe('Human-readable link title'),
  url: z.string().describe('URL to the resource'),
  kind: z.string().optional().describe('Freeform link type (e.g., gitlab, datadog, docs, repo)'),
  note: z.string().optional().describe('Optional note explaining the link relevance'),
});

export const EvidenceTargetSchema = z.object({
  type: z.enum(['rule', 'check', 'protocol', 'service']),
  id: z.string(),
  title: z.string().optional(),
});

export const EvidenceBaselineSchema = z.object({
  required: z.string().describe('Required badge level (e.g., "BRONZE", "PASS")'),
  pillarName: z.string().describe('Pillar name (e.g., "Operational Excellence")'),
  baselineMet: z.boolean().describe('Whether the baseline requirement is currently met'),
});

export const EvidenceConclusionSchema = z.object({
  state: z.string().describe('Unified conclusion state (e.g., "passed", "failed", "blocked")'),
  stateLabel: z.string().describe('Human-readable state label (e.g., "Passed", "Failed")'),
  stateDescription: z.string().describe('Tooltip explaining the conclusion state'),
  summary: z.string().describe('Human-readable summary of the evaluation outcome'),
  criteria: z.string().optional().describe('Pass/fail criteria (what is required)'),
  baseline: EvidenceBaselineSchema.optional().describe('Pillar baseline requirement (protocol-level only)'),
});

export const EvidenceWindowSchema = z.object({
  type: z.enum(['time', 'event']),
  description: z.string(),
  size: z.string(),
});

export const SignalSampleSchema = z.object({
  label: z.string(),
  value: z.union([z.string(), z.number()]),
  ts: z.string().optional(),
});

export const SignalEvidenceSchema = z.object({
  key: z.string(),
  keyName: z.string().optional(),
  source: z.string(),
  sourceName: z.string().optional(),
  collector: z.string().optional(),
  lastUpdatedTs: z.string().datetime(),
  sample: z.array(SignalSampleSchema).optional(),
  linkUrl: z.string().optional(),
  // Evidence V2 - extended evidence from check
  links: z.array(EvidenceLinkSchema).optional().describe('Links to external resources for verification'),
  raw: z.record(z.unknown()).optional().describe('Check-owned debug/provenance object'),
  evidenceVersion: z.string().optional().describe('Evidence structure version marker'),
});

export const EvidenceVersionsSchema = z.object({
  protocolVersion: z.string().optional(),
  checkVersion: z.string().optional(),
  ruleVersion: z.string().optional(),
});

export const TelemetryMissingInfoSchema = z.object({
  missingSignals: z.array(z.string()),
  howToConnect: z.string().optional(),
  docsUrl: z.string().optional(),
  reason: z.string().optional().describe('Collector error reason'),
});

/** Summary of a rule for Evidence Drawer shortlist */
export const RuleSummarySchema = z.object({
  ruleId: z.string(),
  title: z.string(),
  state: z.string(),
  affectsBadge: z.boolean(),
});

export const EvidencePayloadSchema = z.object({
  target: EvidenceTargetSchema,
  conclusion: EvidenceConclusionSchema,
  coverage: CoverageInfoSchema,
  window: EvidenceWindowSchema.optional(),
  signals: z.array(SignalEvidenceSchema),
  versions: EvidenceVersionsSchema,
  telemetryMissing: TelemetryMissingInfoSchema.optional(),
  // Badge fields (for protocol evidence) - enables mechanism icon display
  badgeType: BadgeTypeSchema.optional(),
  badgeLevel: z.string().optional(),
  baselineRequired: z.string().optional(),
  // Rules summary (for protocol evidence shortlist)
  rulesSummary: z.array(RuleSummarySchema).optional().describe('Rules for protocol evidence shortlist (capped at 5)'),
  // Coaching fields (from rule config) - for "Evidence → Action" loop
  implication: z.string().optional(),
  remediation: z.string().optional(),
  remediationUrl: z.string().optional(),
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  // Evidence fields
  displayValue: z.string().optional().describe('Human-readable observed value'),
  // Evidence V2 - extended evidence from check (check-level, not signal-level)
  links: z.array(EvidenceLinkSchema).optional().describe('Links to external resources for verification'),
  raw: z.record(z.unknown()).optional().describe('Check-owned debug/provenance object'),
  evidenceVersion: z.string().optional().describe('Evidence structure version marker'),
});

// ─────────────────────────────────────────────────────────────────
// Service Deck (combined BFF response)
// ─────────────────────────────────────────────────────────────────

export const TelemetrySignalDetailSchema = z.object({
  signal: z.string().describe('Context key (e.g. "git", "ci:gitlab")'),
  label: z.string().describe('Human-readable signal label'),
  reason: z.string().optional().describe('Collector error reason'),
  howToConnect: z.string().optional().describe('How to connect this signal (from YAML)'),
  blockedProtocols: z.array(z.object({
    protocolId: z.string(),
    name: z.string(),
  })).describe('Protocols blocked by this missing signal'),
});

export const ServiceDeckSchema = z.object({
  cockpit: ServiceCockpitSchema,
  nextBestUpgrade: NextBestUpgradeSchema.nullable(),
  flightReadiness: FlightReadinessSchema,
  protocols: z.array(ProtocolSummarySchema),
  hasTelemetryMissing: z.boolean(),
  telemetrySignals: z.array(TelemetrySignalDetailSchema).optional(),
});

// ─────────────────────────────────────────────────────────────────
// Request/Response schemas
// ─────────────────────────────────────────────────────────────────

// GET /services/:id/deck
export const GetServiceDeckParamsSchema = IdParamSchema;

export const GetServiceDeckQuerySchema = z.object({
  pillar: z.string().optional().default('all').describe('Pillar filter (all or specific pillarId)'),
  focus: FocusModeSchema.optional().describe('Focus mode for recommendations'),
  timeframe: TimeframeSchema.optional().default('7d').describe('Timeframe for momentum'),
});

export const GetServiceDeckResponseSchema = ServiceDeckSchema;

// GET /services/:id/protocols/:protocolId
export const GetProtocolDetailParamsSchema = z.object({
  id: z.string().describe('Service ID'),
  protocolId: z.string().describe('Protocol/Rulepack ID'),
});

export const GetProtocolDetailResponseSchema = ProtocolDetailSchema;

// GET /services/:id/evidence
export const GetEvidenceParamsSchema = IdParamSchema;

export const GetEvidenceQuerySchema = z.object({
  targetType: z.enum(['rule', 'check', 'protocol', 'service']).describe('Target type'),
  targetId: z.string().describe('Target identifier'),
  timeframe: TimeframeSchema.optional().default('7d').describe('Timeframe'),
});

export const GetEvidenceResponseSchema = EvidencePayloadSchema;

// GET /evidence (org-level, no serviceId) - optional org-level fields
export const OrgLevelSampleServiceSchema = z.object({
  serviceId: z.string(),
  serviceName: z.string(),
  flightDeckUrl: z.string(),
});

export const OrgLevelEvidenceSchema = z.object({
  failingServicesCount: z.number().int(),
  sampleServices: z.array(OrgLevelSampleServiceSchema).describe('Up to 5 sample services for deep links'),
});

export const GetOrgEvidenceQuerySchema = z.object({
  targetType: z.enum(['rule', 'protocol']).describe('Target type (rule or protocol)'),
  targetId: z.string().describe('Rule ID or rulepack ID'),
});

export const GetOrgEvidenceResponseSchema = EvidencePayloadSchema.merge(z.object({
  orgLevel: OrgLevelEvidenceSchema.optional().describe('Present when evidence is org-level without serviceId'),
}));
