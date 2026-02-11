// apps/api/src/api/schemas/mission-map.ts
// Org-level API schemas (Mission Map altitude)
// Also exports shared upgrade brief schemas used by org, teams, and services controllers

import { z } from 'zod';
import { MomentumDataSchema, OrgCoachingLabelsSchema, UpgradeRecommendationSchema } from './common.js';

// Import from centralized enum source
import {
  ReadinessStatusSchema,
  UpgradeTypeSchema,
  ImpactLevelSchema,
  EffortLevelSchema,
  MomentumTimeframeSchema,
  CircuitStateSchema,
  CelebrationTierSchema,
} from '../../domain/schemas/enums.js';
import { FocusModeIdSchema } from '../../config/focus-mode-schemas.js';

// Team readiness query
export const TeamReadinessQuerySchema = z.object({
  sortBy: z.enum(['name', 'closestWins']).default('name').describe('Sort order (default: name A-Z)'),
  timeWindow: MomentumTimeframeSchema.default('7d').describe('Time window for history'),
  limit: z.coerce.number().int().min(1).max(100).default(100).describe('Number of entries'),
  spotlight: z.string().optional().describe('Filter to teams/services affected by spotlight ID'),
  pillar: z.string().optional().describe('Filter to specific pillar'),
});

// V2: Risk level distribution for a team
export const RiskDistributionSchema = z.object({
  nominal: z.number().int().describe('Services in NOMINAL state'),
  watchlist: z.number().int().describe('Services in WATCHLIST state'),
  hold: z.number().int().describe('Services in HOLD state'),
});

// V2: Readiness distribution
export const ReadinessDistributionSchema = z.object({
  flightReady: z.number().int().describe('Services in FLIGHT_READY state'),
  preFlight: z.number().int().describe('Services in PRE_FLIGHT state'),
  telemetryMissing: z.number().int().describe('Services in TELEMETRY_MISSING state'),
});

// Team readiness entry (no ranking — see P-M2, P-M7)
export const TeamReadinessEntrySchema = z.object({
  teamId: z.string(),
  teamName: z.string(),
  pillarScores: z.record(z.string(), z.number()),
  pillarReadiness: z.record(z.string(), ReadinessStatusSchema),
  serviceCount: z.number().int(),
  masteryCount: z.number().int(),
  
  circuitCount: z.number().int().describe('Total nominal Circuits for team'),
  
  // V11: Curated coaching action per team (cross-service rulepack aggregation)
  topUpgrade: UpgradeRecommendationSchema.nullable().describe('Top upgrade recommendation for this team'),
  
  // V2: Risk distribution
  riskDistribution: RiskDistributionSchema.describe('Risk level distribution across services'),
  
  // V2: Per-team readiness distribution
  readinessDistribution: ReadinessDistributionSchema.describe('Readiness distribution across services'),
  
  // V2: Coaching metrics
  closestWinsCount: z.number().int().describe('Services 1 step from FLIGHT_READY'),
  coveragePct: z.number().min(0).max(100).describe('Percentage of services with telemetry'),
  
  // V3: Vitality (time-based state derivation)
  circuitsDegradingCount: z.number().int().describe('Count of degrading circuits'),
  circuitsDownCount: z.number().int().describe('Count of down circuits'),
  
  // V2: Momentum trajectory data
  momentum: MomentumDataSchema.describe('Momentum trajectory data'),
});

export const TeamReadinessResponseSchema = z.object({
  data: z.array(TeamReadinessEntrySchema),
});

/** Celebration data — three-state model (Charter v4.0 Tone Model) */
export const CelebrationSchema = z.object({
  tier: CelebrationTierSchema.describe('crew_encouragement (Tier B) or earned_celebration (Tier C)'),
  text: z.string().describe('Primary celebration text'),
  subtitle: z.string().describe('Secondary context line'),
});

// V3: Org vitality with time-based state derivation
// Vitality is current operational health (NOW), not trajectory over time.
// For trajectory, see Momentum.
export const OrgVitalitySchema = z.object({
  nominalCircuitsCount: z.number().int().describe('Total circuits in NOMINAL state'),
  degradingCircuitsCount: z.number().int().describe('Total circuits in DEGRADING state'),
  downCircuitsCount: z.number().int().describe('Total circuits in DOWN state'),
  totalCircuitsCount: z.number().int().describe('Total circuit count'),
  nominalPct: z.number().min(0).max(100).describe('% of services with all circuits NOMINAL'),
  allNominal: z.boolean().describe('True when 100% services have all circuits nominal'),
  celebration: CelebrationSchema.optional().describe('Tier-aware celebration when circuits + readiness warrant it'),
});

// TopicVocabularySchema imported from common.ts

// Mission Map summary (org stats)
export const MissionMapSummarySchema = z.object({
  masteryPct: z.number().min(0).max(100),
  totalServices: z.number().int(),
  totalTeams: z.number().int(),
  
  // V2: Organization-wide achievement metrics
  totalCores: z.number().int().describe('Total Cores earned across org'),
  totalCircuits: z.number().int().describe('Total nominal Circuits across org'),
  
  // V2: Organization-wide risk distribution
  riskDistribution: RiskDistributionSchema.describe('Risk level distribution across all services'),
  
  // V2: Real readiness distribution
  readinessDistribution: ReadinessDistributionSchema.describe('Readiness distribution across all services'),
  
  // V2: Coaching metrics
  closestWinsCount: z.number().int().describe('Services 1 step from FLIGHT_READY'),
  coveragePct: z.number().min(0).max(100).describe('Percentage of services with telemetry'),
  lastEvalTs: z.string().describe('ISO timestamp of most recent evaluation'),
  
  // V2: Momentum trajectory data
  momentum: MomentumDataSchema.describe('Momentum trajectory data'),
  
  // V2: Vitality aggregation
  vitality: OrgVitalitySchema.describe('Organization-wide vitality metrics'),
  
  // V10: Backend-owned coaching topic labels for stat cards
  coachingLabels: OrgCoachingLabelsSchema,
});

// Mission Map summary query params
export const MissionMapSummaryQuerySchema = z.object({
  timeWindow: MomentumTimeframeSchema.default('7d').describe('Time window for momentum history'),
  pillar: z.string().optional().describe('Filter summary to specific pillar'),
});

// Org recommendations query params
export const OrgRecommendationsQuerySchema = z.object({
  pillar: z.string().optional().describe('Filter to specific pillar'),
  focusMode: FocusModeIdSchema.optional().describe('Focus mode for recommendation prioritization'),
  max: z.coerce.number().int().min(1).max(20).default(3).describe('Total deck card slots (spotlight + recommendations)'),
});

// Org-level upgrade recommendation (replaces Campaign stub)
import { SpotlightDecorationSchema } from './common.js';

// V4: Rulepack info for unblocks evidence
export const UnblocksRulepackInfoSchema = z.object({
  id: z.string().describe('Rulepack ID'),
  name: z.string().optional().describe('Rulepack display name'),
  pillarId: z.string().describe('Pillar this rulepack belongs to'),
  description: z.string().optional().describe('Protocol description'),
});

// V4: Rule info for unblocks evidence
export const UnblocksRuleInfoSchema = z.object({
  ruleId: z.string().describe('Rule ID'),
  title: z.string().optional().describe('Rule display title'),
});

// V4: What a telemetry recommendation would unblock
export const TelemetryUnblocksSchema = z.object({
  rulepacks: z.array(UnblocksRulepackInfoSchema).describe('Rulepacks that would be unblocked'),
  topRules: z.array(UnblocksRuleInfoSchema).optional().describe('Top rules that would be unblocked (limited to 5)'),
});

export const OrgUpgradeRecommendationSchema = z.object({
  type: UpgradeTypeSchema,
  /**
   * V5: Unique key for this recommendation - used for drawer routing and API calls
   * Format varies by type (e.g., "telemetry:ci:gitlab", "reach_baseline:safety_net")
   */
  recommendationKey: z.string().describe(
    'Unique key for drawer routing. Format: telemetry:<signal>, reach_baseline:<rulepackId>, etc.'
  ),
  title: z.string(),
  upgradeTitle: z.string().optional().describe('Specific rule name for subtitle (single-rule recommendations only)'),
  action: z.string(),
  /** V5: Why this matters - implication text for coaching */
  implication: z.string().optional().describe('Why this matters - coaching text'),
  priority: z.number(),
  pillarId: z.string(),
  rulepackId: z.string(),
  ruleId: z.string().optional(),
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  tags: z.array(z.string()).optional(),
  spotlight: SpotlightDecorationSchema.optional().describe('Spotlight decoration if matched'),
  affectedServicesCount: z.number().int().describe('Number of services affected'),
  /**
   * V4: For UNBLOCK_TELEMETRY - what rulepacks/rules this recommendation unlocks
   * Multiple rulepacks may depend on the same missing signal
   */
  unblocks: TelemetryUnblocksSchema.optional().describe(
    'For UNBLOCK_TELEMETRY: rulepacks/rules that would be unblocked by this telemetry'
  ),
});

// ─────────────────────────────────────────────────────────────────
// Org Deck Cards — polymorphic: spotlight | recommendation
// ─────────────────────────────────────────────────────────────────

import { SpotlightCardSummarySchema } from './spotlight.js';

export const SpotlightDeckCardSchema = SpotlightCardSummarySchema.extend({
  kind: z.literal('spotlight'),
});

export const RecommendationDeckCardSchema = OrgUpgradeRecommendationSchema.extend({
  kind: z.literal('recommendation'),
});

export const OrgDeckCardSchema = z.discriminatedUnion('kind', [
  SpotlightDeckCardSchema,
  RecommendationDeckCardSchema,
]);

export const OrgRecommendationsResponseSchema = z.object({
  data: z.array(OrgDeckCardSchema),
});

// ─────────────────────────────────────────────────────────────────
// V5: Upgrade Brief and Services endpoints
// ─────────────────────────────────────────────────────────────────

/** V5: Upgrade Brief endpoint - scope, coverage, and top teams for drawer */
export const UpgradeBriefParamsSchema = z.object({
  recommendationKey: z.string().describe('Recommendation key (e.g., telemetry:ci:gitlab, reach_baseline:safety_net)'),
});

/** Org-altitude query params for upgrade brief (no teamId — org is unscoped) */
export const OrgUpgradeBriefQuerySchema = z.object({
  type: UpgradeTypeSchema.optional()
    .describe('Recommendation type (required for new key format, optional for legacy keys)'),
});

/** Team-altitude query params for upgrade brief (teamId comes from path) */
export const TeamUpgradeBriefQuerySchema = z.object({
  type: UpgradeTypeSchema.optional()
    .describe('Recommendation type (required for new key format, optional for legacy keys)'),
});

/** Service-altitude query params for upgrade brief (serviceId comes from path) */
export const ServiceUpgradeBriefQuerySchema = z.object({
  type: UpgradeTypeSchema.optional()
    .describe('Recommendation type (required for new key format, optional for legacy keys)'),
});

export const TopTeamSchema = z.object({
  teamId: z.string(),
  teamName: z.string(),
  servicesCount: z.number().int(),
});

export const UpgradeBriefResponseSchema = z.object({
  recommendationKey: z.string(),
  type: UpgradeTypeSchema,
  title: z.string(),
  upgradeTitle: z.string().optional().describe('Specific rule name for subtitle (single-rule recommendations only)'),
  whyItMatters: z.string().optional().describe('Implication - why this matters'),
  nextStep: z.string().describe('Remediation/action text'),
  impact: ImpactLevelSchema.optional(),
  effort: EffortLevelSchema.optional(),
  
  // Scope chips
  scope: z.object({
    servicesCount: z.number().int(),
    teamsCount: z.number().int(),
  }),
  
  // Coverage/freshness
  coverage: z.object({
    evaluatedPct: z.number().min(0).max(100),
    lastEvalTs: z.string(),
  }),
  
  // Status breakdown
  statusSummary: z.object({
    blocked: z.number().int().describe('Services with telemetry missing'),
    failing: z.number().int().describe('Services below baseline'),
    oneStepAway: z.number().int().describe('Closest wins'),
  }),
  
  // For UNBLOCK_TELEMETRY
  unblocks: TelemetryUnblocksSchema.optional(),
  
  // Top affected teams preview
  topTeams: z.array(TopTeamSchema).describe('Top 3-5 affected teams'),
});

/** Org-altitude query params for upgrade services (no teamId) */
export const OrgUpgradeServicesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().optional().describe('Search query for service/team name'),
  type: UpgradeTypeSchema.optional()
    .describe('Recommendation type (required for new key format, optional for legacy keys)'),
});

/** Team-altitude query params for upgrade services (teamId from path) */
export const TeamUpgradeServicesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().optional().describe('Search query for service/team name'),
  type: UpgradeTypeSchema.optional()
    .describe('Recommendation type (required for new key format, optional for legacy keys)'),
});

export const UpgradeServiceItemSchema = z.object({
  serviceId: z.string(),
  serviceName: z.string(),
  teamId: z.string(),
  teamName: z.string(),
  status: z.enum(['blocked', 'failing', 'one_step_away', 'ready']),
});

export const UpgradeServicesResponseSchema = z.object({
  items: z.array(UpgradeServiceItemSchema),
  pagination: z.object({
    total: z.number().int(),
    limit: z.number().int(),
    offset: z.number().int(),
  }),
});

// ─────────────────────────────────────────────────────────────────
// V3: Vitality Brief endpoint
// ─────────────────────────────────────────────────────────────────

// CircuitStateSchema imported from domain/schemas/enums.js

/** V3: Vitality Brief params */
export const VitalityBriefParamsSchema = z.object({
  state: z.enum(['degrading', 'down']).describe('Circuit state to query (degrading or down)'),
});

/** Org-altitude vitality brief has no query params (org is unscoped) */
/** Team-altitude vitality brief gets teamId from path */

/** V3: Circuit info in vitality brief */
export const VitalityCircuitInfoSchema = z.object({
  rulepackId: z.string().describe('Rulepack ID'),
  title: z.string().describe('Human-readable circuit name'),
  state: CircuitStateSchema.describe('Circuit state'),
  hoursSinceNominal: z.number().optional().describe('Hours since last nominal state'),
});

/** V3: Service in vitality brief */
export const VitalityServiceItemSchema = z.object({
  serviceId: z.string(),
  serviceName: z.string(),
  teamId: z.string(),
  teamName: z.string(),
  circuits: z.array(VitalityCircuitInfoSchema).describe('Circuits in requested state'),
});

/** V3: Vitality Brief response */
export const VitalityBriefResponseSchema = z.object({
  state: z.enum(['degrading', 'down', 'nominal']),
  circuitsCount: z.number().int().describe('Total circuits in this state'),
  servicesAffectedCount: z.number().int().describe('Services affected'),
  topServices: z.array(VitalityServiceItemSchema).describe('Top affected services (max 10)'),
  celebration: CelebrationSchema.optional().describe('Tier-aware celebration (only when circuits warrant it)'),
});
