// packages/shared/src/types/flight-deck.ts
// Flight Deck types for service-level views
// Redesigned: Single full-width layout with Flight Readiness Strip + Protocol Cards

import type { ReadinessStatus, ImpactLevel, EffortLevel, BadgeLevel, BadgeType, EvidenceLink, AchievementType } from './check.js';
import type { MomentumData } from './team-console.js';
import type { SpotlightDecoration, UpgradeType } from './recommendation.js';

// Re-export AchievementType for frontend use
export type { AchievementType } from './check.js';

// ─────────────────────────────────────────────────────────────────
// Readiness states (lowercase for URL params)
// ─────────────────────────────────────────────────────────────────

/**
 * Readiness state for UI (lowercase for URL params)
 */
export type ReadinessState = 'flight_ready' | 'preflight' | 'telemetry_missing';

/**
 * Protocol state for UI
 * - met: Protocol baseline is satisfied
 * - below: Protocol is below baseline (actionable)
 * - telemetry_missing: Signals not connected (actionable - connect telemetry)
 * - not_applicable: Service doesn't use this capability (neutral - excluded from ladder)
 */
export type ProtocolState = 'met' | 'below' | 'telemetry_missing' | 'not_applicable';

/**
 * Circuit health state for UI
 */
export type CircuitState = 'nominal' | 'degrading' | 'down';


// ─────────────────────────────────────────────────────────────────
// Cockpit Header types
// ─────────────────────────────────────────────────────────────────

/**
 * Core state for UI styling
 */
export type CoreState = 'earned' | 'not_earned' | 'telemetry_missing' | 'not_applicable';

/**
 * Core (Foundation) - permanent achievement
 * Display metadata is config-driven (from rulepack YAML) for OCP compliance
 * Now includes ALL cores with state for popover display
 */
export interface Core {
  /** Unique identifier */
  id: string;
  /** Human-readable title */
  title: string;
  /** Optional description */
  description?: string;
  /** ISO timestamp when earned */
  earnedAt?: string;
  /** Icon identifier (lucide icon name, e.g., 'rocket', 'shield') - API provides fallback */
  icon: string;
  /** "Why it matters" - 1 line rationale for tooltip */
  rationale?: string;
  /** ISO timestamp when last verified */
  verifiedAt?: string;
  /** Source rulepack ID */
  rulepackId?: string;
  /** Pillar ID for grouping/filtering */
  pillarId?: string;
  /** Human-readable pillar name for tooltip */
  pillarName?: string;
  /** Current state: earned, not_earned, or telemetry_missing */
  state: CoreState;
  /** Backend-owned: human-readable state label */
  stateLabel: string;
  /** Backend-owned: tooltip explaining the state */
  stateDescription: string;
  /** Whether this Core contributes to Flight Ready readiness */
  requiredForReadiness: boolean;
  /** Backend-owned: readiness context text (e.g., "Required for Flight Ready") */
  readinessHint: string;
  /** Recommendation key for drawer routing (only for not_earned cores) */
  recommendationKey?: string;
  /** Upgrade type for drawer routing (only for not_earned cores) */
  upgradeType?: UpgradeType;
}

/**
 * Circuit (Vitality) - windowed achievement with health state
 */
export interface Circuit {
  /** Unique identifier */
  id: string;
  /** Human-readable title */
  title: string;
  /** Current state: nominal, degrading, or down */
  state: CircuitState;
  /** Backend-owned: human-readable state label */
  stateLabel: string;
  /** Backend-owned: contextual tooltip (includes threshold info for degrading/down) */
  stateDescription: string;
  /** Health ratio from 0 to 1 (for degrading strength visualization) */
  healthRatio: number;
  /** Optional window hint (e.g., "7d window", "24h remaining") */
  windowHint?: string;
  /** Source rulepack ID */
  rulepackId?: string;
}

/**
 * Coverage/confidence information
 */
export interface CoverageInfo {
  /** Percentage of rules evaluated (0-100) */
  evaluatedPct: number;
  /** ISO timestamp of last evaluation */
  lastEvaluatedAt: string;
  /** Backend-owned display label for evaluation coverage */
  label: string;
  /** Backend-owned tooltip description for evaluation coverage */
  description: string;
}

// Re-export MomentumData from team-console for convenience
export type { MomentumData } from './team-console.js';

// ─────────────────────────────────────────────────────────────────
// Celebration types (Charter v4.0 Tone Model)
// ─────────────────────────────────────────────────────────────────

/**
 * Celebration tier — derived from Circuit health + Readiness + Core mastery.
 * - crew_encouragement: All circuits NOMINAL, not FLIGHT_READY (Tier B)
 * - earned_celebration: All circuits NOMINAL AND FLIGHT_READY (Tier C — Bowie accent)
 * - full_mastery: All circuits NOMINAL AND FLIGHT_READY AND all Cores earned (Tier C peak — Bowie accent)
 */
export type CelebrationTier = 'crew_encouragement' | 'earned_celebration' | 'full_mastery';

/**
 * Celebration display data — backend-owned text, frontend renders.
 * Absent when any circuit is DEGRADING or DOWN (Tier A — no celebration).
 */
export interface Celebration {
  /** Which tone tier this celebration uses */
  tier: CelebrationTier;
  /** Primary celebration text (backend-owned) */
  text: string;
  /** Secondary context line (backend-owned) */
  subtitle: string;
}

/**
 * Service Cockpit - header instrumentation for Flight Deck
 */
export interface ServiceCockpit {
  /** Service identifier */
  serviceId: string;
  /** Service display name (from metadata.title or metadata.name) */
  serviceName: string;
  /** Owning team ID (for routing/linking) */
  ownerTeamId?: string;
  /** Owning team display name (from spec.profile.displayName or metadata.title) */
  ownerTeamName?: string;
  /** GitLab repository URL (constructed from serviceMetadata.projectPath) */
  repoUrl?: string;
  /** Backstage catalog URL */
  backstageUrl?: string;
  /** Tech stack/language */
  stack?: string;
  /** Readiness states */
  readiness: {
    /** Overall readiness state */
    overall: ReadinessState;
    /** Backend-owned: human-readable readiness label */
    overallLabel: string;
    /** Backend-owned: tooltip explaining the readiness state */
    overallDescription: string;
    /** Readiness state per pillar */
    byPillar?: Record<string, ReadinessState>;
  };
  /** Coverage information */
  coverage: CoverageInfo;
  /** Earned Cores (Foundation) */
  cores: Core[];
  /** Total number of cores available (for progress display: earned/total) */
  totalCoresAvailable: number;
  /** Number of cores required for Flight Ready (excludes informational cores) */
  totalCoresRequired: number;
  /** Nominal/Degrading Circuits (Vitality) */
  circuits: Circuit[];
  /** Momentum trajectory */
  momentum: MomentumData;
  /** Celebration state — present when circuits + readiness warrant it */
  celebration?: Celebration;
}

// ─────────────────────────────────────────────────────────────────
// Next Best Upgrade types
// ─────────────────────────────────────────────────────────────────

/**
 * Move information for an upgrade (simplified for UI)
 * Note: Full UpgradeMove type is in recommendation.ts
 */
export interface NextBestUpgradeMove {
  /** Kind of move */
  kind: 'baseline' | 'vitality' | 'telemetry' | 'friction' | 'optimize';
  /** Human-readable description */
  description: string;
}

/**
 * Evidence information for an upgrade
 */
export interface UpgradeEvidence {
  /** Evaluated coverage percentage */
  evaluatedCoveragePct: number;
  /** Last evaluation timestamp */
  lastEvalTs: string;
  /** Primary signals used */
  primarySignals?: Array<{ key: string; source: string }>;
  /** Related rule ID */
  ruleId?: string;
  /** Related check ID */
  checkId?: string;
  /** Related protocol/rulepack ID */
  protocolId?: string;
}

/**
 * Alternative upgrade option - uses UpgradeType for consistency with unified types
 */
export interface UpgradeAlternative {
  /** Unique identifier (alias for recommendationKey) */
  id: string;
  /** Upgrade type for drawer routing and UI styling */
  type: UpgradeType;
  /** Unique key for drawer routing */
  recommendationKey: string;
  /** Human-readable title */
  title: string;
  /** Backend-owned: human-readable label for the upgrade type */
  typeLabel: string;
  /** Backend-owned: tooltip explaining this upgrade type */
  typeDescription: string;
  /** Achievement type (Core/Circuit) — makes Foundation vs Vitality visible (Charter P6) */
  achievementType?: AchievementType;
  /** Impact level */
  impact: ImpactLevel;
  /** Effort level */
  effort: EffortLevel;
  /** Spotlight decoration if matched (backend-computed) */
  spotlight?: SpotlightDecoration;
}

/**
 * Next Best Upgrade - primary action card for Flight Deck
 * Uses UpgradeType for consistency with unified types
 */
export interface NextBestUpgrade {
  /** Unique identifier (alias for recommendationKey) */
  id: string;
  /** Upgrade type for drawer routing and UI styling */
  type: UpgradeType;
  /** Unique key for drawer routing */
  recommendationKey: string;
  /** Action title */
  title: string;
  /** Backend-owned: human-readable label for the upgrade type */
  typeLabel: string;
  /** Backend-owned: tooltip explaining this upgrade type */
  typeDescription: string;
  /** Why it matters (implication) */
  implication?: string;
  /** How to fix (remediation) */
  remediation?: string;
  /** Impact level */
  impact?: ImpactLevel;
  /** Effort level */
  effort?: EffortLevel;
  /** Move information */
  moves: NextBestUpgradeMove;
  /** Evidence for trust */
  evidence: UpgradeEvidence;
  /** Source rulepack ID */
  rulepackId?: string;
  /** Source rule ID */
  ruleId?: string;
  /** Link to remediation guide */
  remediationUrl?: string;
  /** Alternative upgrades */
  alternatives?: UpgradeAlternative[];
  /** Spotlight decoration if matched (backend-computed) */
  spotlight?: SpotlightDecoration;
}

// ─────────────────────────────────────────────────────────────────
// Flight Readiness types (replaces Mastery Ladder)
// ─────────────────────────────────────────────────────────────────

/**
 * Flight Readiness - compact progress summary for the Flight Readiness Strip
 * Answers "how close am I to Flight Ready?" in one glance
 */
export interface FlightReadiness {
  /** Total number of required protocols (excluding not_applicable) */
  totalProtocols: number;
  /** Number of protocols that have met baseline */
  metCount: number;
  /** Number of protocols below baseline (includes telemetry_missing) */
  belowCount: number;
  /** Whether all required protocols are met */
  isFlightReady: boolean;
}

/**
 * Protocol filter for the lower section filter bar
 * - below: Only protocols below baseline (default — action-first)
 * - at_baseline: Only protocols that have met baseline
 * - all: Every protocol, grouped by status
 */
export type ProtocolFilter = 'below' | 'at_baseline' | 'all';

/**
 * Protocol sort order for the lower section
 * - priority: Locked order — Telemetry Missing > Circuits (Vitality) > Cores (Foundation)
 * - pillar: Group by pillar, alphabetical within
 * - effort: Smallest effort first (S > M > L)
 * - impact: Highest impact first (HIGH > MEDIUM > LOW)
 */
export type ProtocolSort = 'priority' | 'pillar' | 'effort' | 'impact';

// ─────────────────────────────────────────────────────────────────
// Protocol types
// ─────────────────────────────────────────────────────────────────

/**
 * Top rule within a protocol summary
 */
export interface TopRuleInfo {
  /** Rule identifier */
  ruleId: string;
  /** Human-readable title */
  title: string;
  /** Current state */
  state: string;
  /** URL to evidence */
  evidenceUrl?: string;
}

/**
 * Protocol summary for list view
 */
export interface ProtocolSummary {
  /** Protocol/rulepack identifier */
  protocolId: string;
  /** Human-readable name */
  name: string;
  /** One-line purpose description */
  purpose: string;
  /** Current state */
  state: ProtocolState;
  /** Backend-owned: human-readable protocol state label */
  stateLabel: string;
  /** Backend-owned: tooltip explaining the protocol state */
  stateDescription: string;
  /** Backend-owned: human-readable badge type label */
  badgeTypeLabel?: string;
  /** Backend-owned: tooltip explaining the badge mechanism */
  badgeTypeDescription?: string;
  /** Achievement type: Core (Foundation) or Circuit (Vitality) */
  achievementType?: AchievementType;
  /** Badge mechanism type (LADDER/GATEKEEPER) - used for mechanism icon */
  badgeType?: BadgeType;
  /** Required baseline level */
  baseline?: string;
  /** Current badge level (e.g., BRONZE, SILVER, GOLD, PASS) */
  currentLevel?: string;
  /** Top rule info (if any) */
  topRule?: TopRuleInfo;
  /** URLs for navigation */
  urls?: {
    openUrl?: string;
    evidenceUrl?: string;
  };
  // ── Sort-support fields (materialized by backend for client-side sorting) ──
  /** Pillar this protocol belongs to (for pillar sort) */
  pillarId?: string;
  /** Number of failing/blocked rules (for priority sort tie-breaking) */
  blockerCount?: number;
  /** Effort of the top blocking rule (for effort sort) */
  topBlockerEffort?: string;
  /** Impact of the top blocking rule (for impact sort) */
  topBlockerImpact?: string;
  /** Whether this protocol contributes to Flight Ready readiness */
  requiredForReadiness: boolean;
}

/**
 * Single rule within a protocol
 */
export interface ProtocolRule {
  /** Rule identifier */
  ruleId: string;
  /** Human-readable title */
  title: string;
  /** Current state */
  state: 'pass' | 'not_met' | 'warn' | 'missing_signal';
  /** Why it matters */
  implication?: string;
  /** How to fix */
  remediation?: string;
  /** Impact level */
  impact?: ImpactLevel;
  /** Effort level */
  effort?: EffortLevel;
  /** Tags for categorization */
  tags?: string[];
  /** Human-readable observed value */
  displayValue?: string;
  /** Whether this rule blocks baseline readiness (backend-computed) */
  isBaselineCritical: boolean;
  /** Link to remediation guide */
  remediationUrl?: string;
  /** URL to evidence */
  evidenceUrl?: string;
}

/**
 * Protocol detail - expanded view with rules
 */
export interface ProtocolDetail {
  /** Protocol/rulepack identifier */
  protocolId: string;
  /** Human-readable name */
  name?: string;
  /** Full description */
  description?: string;
  /** Current state */
  state: ProtocolState;
  /** Backend-owned: human-readable protocol state label */
  stateLabel: string;
  /** Backend-owned: tooltip explaining the protocol state */
  stateDescription: string;
  /** Badge mechanism type (LADDER/GATEKEEPER) - used for mechanism icon */
  badgeType?: BadgeType;
  /** Achievement type for rule grouping (CORE/CIRCUIT) */
  achievementType?: AchievementType;
  /** Required baseline level */
  baseline?: string;
  /** Current badge level (e.g., BRONZE, SILVER, GOLD, PASS) */
  currentLevel?: string;
  /** All rules in this protocol */
  rules: ProtocolRule[];
}

// ─────────────────────────────────────────────────────────────────
// Evidence Drawer types
// ─────────────────────────────────────────────────────────────────

/**
 * Evidence target identification
 */
export interface EvidenceTarget {
  /** Target type */
  type: 'rule' | 'check' | 'protocol' | 'service';
  /** Target identifier */
  id: string;
  /** Human-readable title */
  title?: string;
}

/**
 * Conclusion summary
 */
export interface EvidenceConclusion {
  /** Unified conclusion state (e.g., "passed", "not_met", "blocked") */
  state: string;
  /** Backend-owned: human-readable state label (e.g., "Passed", "Not Yet Met") */
  stateLabel: string;
  /** Backend-owned: tooltip explaining the state */
  stateDescription: string;
  /** Human-readable summary of the evaluation outcome */
  summary: string;
  /** Human-readable pass/fail criteria (what is required to pass) */
  criteria?: string;
  /** Pillar baseline requirement context (protocol-level only) */
  baseline?: EvidenceBaseline;
}

/**
 * Pillar baseline requirement for protocol evidence
 */
export interface EvidenceBaseline {
  /** Required badge level (e.g., "BRONZE", "PASS") */
  required: string;
  /** Pillar name (e.g., "Operational Excellence") */
  pillarName: string;
  /** Whether the baseline requirement is currently met */
  baselineMet: boolean;
}

/**
 * Evaluation window information
 */
export interface EvidenceWindow {
  /** Window type */
  type: 'time' | 'event';
  /** Human-readable description */
  description: string;
  /** Window size (e.g., "24h", "Last 20 merges") */
  size: string;
}

/**
 * Signal sample data point
 */
export interface SignalSample {
  /** Label for display */
  label: string;
  /** Value (string or number) */
  value: string | number;
  /** Optional timestamp */
  ts?: string;
}

/**
 * Signal evidence
 */
export interface SignalEvidence {
  /** Signal key (check ID) */
  key: string;
  /** Signal key name (check name for display) */
  keyName?: string;
  /** Signal source (rulepack ID) */
  source: string;
  /** Signal source name (rulepack name for display) */
  sourceName?: string;
  /** Collector that provided this signal (e.g., 'datadog', 'git', 'ci') */
  collector?: string;
  /** Last updated timestamp */
  lastUpdatedTs: string;
  /** Sample data points */
  sample?: SignalSample[];
  /** Link to source */
  linkUrl?: string;
  
  // Evidence V2 - extended evidence from check
  /** Links to external resources for verification (pipelines, dashboards, docs) */
  links?: EvidenceLink[];
  /** Check-owned debug/provenance object (query details, sampled IDs, window bounds) */
  raw?: Record<string, unknown>;
  /** Evidence structure version marker */
  evidenceVersion?: string;
}

/**
 * Version information for trust
 */
export interface EvidenceVersions {
  /** Protocol/rulepack version */
  protocolVersion?: string;
  /** Check version */
  checkVersion?: string;
  /** Rule version */
  ruleVersion?: string;
}

/**
 * Telemetry missing information
 */
export interface TelemetryMissingInfo {
  /** List of missing signals */
  missingSignals: string[];
  /** How to connect */
  howToConnect?: string;
  /** Link to docs */
  docsUrl?: string;
  /** Collector error reason (e.g. "Repository access denied — check deploy keys") */
  reason?: string;
}

/**
 * Rich per-signal detail for the Flight Deck telemetry view.
 * Each entry represents one missing telemetry source with context
 * about why it's missing and what it blocks.
 */
export interface TelemetrySignalDetail {
  /** Context key (e.g. "git", "ci:gitlab") */
  signal: string;
  /** Human-readable label (e.g. "Git Repository") — backend-owned */
  label: string;
  /** Collector error reason (e.g. "Repository access denied") — from contextErrors */
  reason?: string;
  /** How to connect this signal — from YAML missingSignalText (first blocked rule) */
  howToConnect?: string;
  /** Protocols blocked by this missing signal */
  blockedProtocols: Array<{ protocolId: string; name: string }>;
}

/**
 * Summary of a rule for Evidence Drawer shortlist
 */
export interface RuleSummary {
  /** Rule identifier */
  ruleId: string;
  /** Human-readable title */
  title: string;
  /** Current state (lowercase RuleState — aligned with ProtocolRule.state) */
  state: 'pass' | 'not_met' | 'warn' | 'missing_signal';
  /** Whether this rule contributed to badge determination */
  affectsBadge: boolean;
}

/**
 * Evidence payload for drawer
 */
export interface EvidencePayload {
  /** Target identification */
  target: EvidenceTarget;
  /** Conclusion */
  conclusion: EvidenceConclusion;
  /** Coverage information */
  coverage: CoverageInfo;
  /** Window information */
  window?: EvidenceWindow;
  /** Signals used */
  signals: SignalEvidence[];
  /** Version information */
  versions: EvidenceVersions;
  /** Telemetry missing info (if applicable) */
  telemetryMissing?: TelemetryMissingInfo;
  
  // Badge info (for protocol evidence) - enables mechanism icon display
  /** Badge mechanism type (LADDER/GATEKEEPER) - for mechanism icon */
  badgeType?: BadgeType;
  /** Current badge level (e.g., BRONZE, SILVER, GOLD, PASS) */
  badgeLevel?: string;
  /** Required baseline level (e.g., BRONZE) */
  baselineRequired?: string;
  
  // Rules summary (for protocol evidence shortlist)
  /** Rules summary for protocol evidence — all applicable rules with state */
  rulesSummary?: RuleSummary[];
  
  // Coaching fields (from rule config) - for "Evidence → Action" loop
  /** Why this matters (from rule config) - shown when relevant */
  implication?: string;
  /** How to fix (from rule config) - shown on FAIL */
  remediation?: string;
  /** Link to remediation guide/docs */
  remediationUrl?: string;
  /** Impact level (for prioritization context) */
  impact?: ImpactLevel;
  /** Effort level (for prioritization context) */
  effort?: EffortLevel;
  
  // Evidence fields
  /** Human-readable observed value (what the check found) */
  displayValue?: string;
  
  // Evidence V2 - extended evidence from check (check-level, not signal-level)
  /** Links to external resources for verification (pipelines, dashboards, docs) */
  links?: EvidenceLink[];
  /** Check-owned debug/provenance object (query details, sampled IDs, window bounds) */
  raw?: Record<string, unknown>;
  /** Evidence structure version marker */
  evidenceVersion?: string;
}

// ─────────────────────────────────────────────────────────────────
// Combined Flight Deck response
// ─────────────────────────────────────────────────────────────────

/**
 * Service Deck - combined BFF response for Flight Deck view
 *
 * `protocols` always contains the full sorted list (all states).
 * Client-side filtering derives the visible subset based on URL state.
 */
export interface ServiceDeck {
  /** Cockpit header data */
  cockpit: ServiceCockpit;
  /** Next best upgrade (primary action card) */
  nextBestUpgrade: NextBestUpgrade | null;
  /** Flight readiness progress (replaces mastery ladder) */
  flightReadiness: FlightReadiness;
  /** All protocol summaries (sorted by backend, filtered on client) */
  protocols: ProtocolSummary[];
  /** Whether telemetry is missing */
  hasTelemetryMissing: boolean;
  /** Rich per-signal telemetry details (why missing, how to connect, what's blocked) */
  telemetrySignals?: TelemetrySignalDetail[];
}

// ─────────────────────────────────────────────────────────────────
// Query/Options types
// ─────────────────────────────────────────────────────────────────

/**
 * Options for fetching service deck
 *
 * Note: `filter` and `sort` are intentionally absent — both are client concerns.
 * The backend returns all protocols in priority order with sort-support fields;
 * the client re-sorts and filters via URL state.
 */
export interface ServiceDeckOptions {
  /** Pillar filter ('all' or specific pillarId) */
  pillar?: string;
  /** Focus mode */
  focus?: string;
  /** Timeframe for momentum */
  timeframe?: '7d' | '30d' | '90d';
}

/**
 * Options for fetching evidence
 */
export interface EvidenceOptions {
  /** Target type */
  targetType: 'rule' | 'check' | 'protocol' | 'service';
  /** Target identifier */
  targetId: string;
  /** Timeframe */
  timeframe?: '7d' | '30d' | '90d';
}

// ─────────────────────────────────────────────────────────────────
// Helper functions for type conversion
// ─────────────────────────────────────────────────────────────────

/**
 * Convert ReadinessStatus to ReadinessState (lowercase for URL params)
 */
export function masteryToReadiness(state: ReadinessStatus): ReadinessState {
  switch (state) {
    case 'FLIGHT_READY':
      return 'flight_ready';
    case 'PRE_FLIGHT':
      return 'preflight';
    case 'TELEMETRY_MISSING':
      return 'telemetry_missing';
    default:
      return 'preflight';
  }
}

/**
 * Convert BadgeLevel to ProtocolState
 * @param hasCollectorFailed - true if COLLECTOR_FAILED error kind present
 * @param isNotApplicable - true if all checks are NOT_APPLICABLE (neutral)
 */
export function badgeLevelToProtocolState(
  badgeLevel: BadgeLevel,
  baselineMet: boolean,
  hasCollectorFailed: boolean,
  isNotApplicable: boolean = false,
): ProtocolState {
  // Neutral: service doesn't use this capability
  if (isNotApplicable) {
    return 'not_applicable';
  }
  // Blocked: signals not connected
  if (hasCollectorFailed) {
    return 'telemetry_missing';
  }
  return baselineMet ? 'met' : 'below';
}
