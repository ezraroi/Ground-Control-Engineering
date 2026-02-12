// apps/api/src/view-layer/vocabulary-provider.ts
// Backend-owned display vocabulary for all domain enums
//
// DESIGN: This is view-layer presentation metadata, not domain logic.
// It follows the MomentumDataSchema pattern: backend owns all display text,
// frontend is a pure renderer with zero domain vocabulary.
//
// OCP: Adding a new enum value in domain/schemas/enums.ts will cause a
// TypeScript compile error here until the vocabulary entry is added.

import type {
  CheckStatus,
  ErrorKind,
  UpgradeType,
  ReadinessState,
  CircuitState,
  CoreState,
  ProtocolState,
  BadgeType,
  ImpactLevel,
  EffortLevel,
  EvidenceConclusionState,
} from '../domain/schemas/enums.js';

import type { ThresholdConfig, LadderThresholds } from '../domain/interfaces/rulepack.js';

// ─────────────────────────────────────────────────────────────────
// Core interface
// ─────────────────────────────────────────────────────────────────

export interface VocabularyEntry {
  label: string;
  description: string;
}

/**
 * Extended vocabulary for upgrade types — includes a default action sentence
 * used when rule-specific remediation text is not available from config.
 */
export interface UpgradeTypeVocabularyEntry extends VocabularyEntry {
  defaultAction: string;
}

// ─────────────────────────────────────────────────────────────────
// Check Status vocabulary (rule evaluation outcomes)
// ─────────────────────────────────────────────────────────────────

const CHECK_STATUS_VOCABULARY: Record<CheckStatus, VocabularyEntry> = {
  PASS: {
    label: 'Passed',
    description: 'Rule evaluation passed successfully.',
  },
  NOT_MET: {
    label: 'Not Yet Met',
    description: 'Rule evaluation did not meet the required threshold.',
  },
  WARN: {
    label: 'Warning',
    description: 'Rule evaluation passed with caveats.',
  },
  ERROR: {
    label: 'Error',
    description: 'Rule could not be evaluated.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Upgrade Type vocabulary (product-defined, immutable)
// ─────────────────────────────────────────────────────────────────

const UPGRADE_TYPE_VOCABULARY: Record<UpgradeType, UpgradeTypeVocabularyEntry> = {
  UNBLOCK_TELEMETRY: {
    label: 'Unblock Signals',
    description: 'Connect missing telemetry sources to enable accurate coaching.',
    defaultAction: 'Connect the missing telemetry source.',
  },
  REACH_BASELINE: {
    label: 'Reach Baseline',
    description: 'Complete required protocols to achieve Flight Ready status.',
    defaultAction: 'Complete baseline requirements for this protocol.',
  },
  PROTECT_VITALITY: {
    label: 'Protect Vitality',
    description: 'Restore degrading or down health indicators to nominal.',
    defaultAction: 'Restore this circuit to nominal health.',
  },
  REDUCE_FRICTION: {
    label: 'Reduce Friction',
    description: 'High-leverage improvements that reduce operational overhead.',
    defaultAction: 'Apply this high-leverage improvement.',
  },
  OPTIMIZE: {
    label: 'Optimize',
    description: 'Further improvements beyond baseline requirements.',
    defaultAction: 'Complete this optimization opportunity.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Readiness State vocabulary
// ─────────────────────────────────────────────────────────────────

const READINESS_STATE_VOCABULARY: Record<ReadinessState, VocabularyEntry> = {
  flight_ready: {
    label: 'Flight Ready',
    description: 'All required protocols meet baseline requirements.',
  },
  preflight: {
    label: 'Pre-flight',
    description: 'Some required protocols are below baseline.',
  },
  telemetry_missing: {
    label: 'Telemetry Missing',
    description: 'Cannot evaluate — telemetry sources are not connected.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Circuit State vocabulary
// ─────────────────────────────────────────────────────────────────

const CIRCUIT_STATE_VOCABULARY: Record<CircuitState, VocabularyEntry> = {
  nominal: {
    label: 'Nominal',
    description: 'Health indicator is passing within the current window.',
  },
  degrading: {
    label: 'Degrading',
    description: 'Health indicator is failing and approaching the down threshold.',
  },
  down: {
    label: 'Down',
    description: 'Health indicator has been failing beyond the threshold.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Core State vocabulary
// ─────────────────────────────────────────────────────────────────

const CORE_STATE_VOCABULARY: Record<CoreState, VocabularyEntry> = {
  earned: {
    label: 'Earned',
    description: 'Permanent achievement — this capability is built and verified.',
  },
  not_earned: {
    label: 'Not Earned',
    description: 'This capability has not yet been achieved.',
  },
  telemetry_missing: {
    label: 'Telemetry Missing',
    description: 'Cannot evaluate — required signals are not connected.',
  },
  not_applicable: {
    label: 'N/A',
    description: 'Not applicable for this service.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Core Readiness Hint vocabulary
// ─────────────────────────────────────────────────────────────────

const CORE_READINESS_HINTS: Record<'required' | 'informational', string> = {
  required: 'Required for Flight Ready',
  informational: 'Beyond baseline — contributes to Full Mastery',
};

// ─────────────────────────────────────────────────────────────────
// Protocol State vocabulary
// ─────────────────────────────────────────────────────────────────

const PROTOCOL_STATE_VOCABULARY: Record<ProtocolState, VocabularyEntry> = {
  met: {
    label: 'Met',
    description: 'Protocol baseline is satisfied.',
  },
  below: {
    label: 'Below Baseline',
    description: 'Protocol has not yet reached the required baseline.',
  },
  telemetry_missing: {
    label: 'Telemetry Missing',
    description: 'Cannot evaluate — required signals are not connected.',
  },
  not_applicable: {
    label: 'N/A',
    description: 'Not applicable for this service.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Badge Type vocabulary
// ─────────────────────────────────────────────────────────────────

const BADGE_TYPE_VOCABULARY: Record<BadgeType, VocabularyEntry> = {
  LADDER: {
    label: 'Ladder',
    description: 'Progress through tiers (Bronze → Silver → Gold).',
  },
  GATEKEEPER: {
    label: 'Gatekeeper',
    description: 'Pass/Fail gate check — all blocking rules must pass.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Impact Level vocabulary
// ─────────────────────────────────────────────────────────────────

const IMPACT_LEVEL_VOCABULARY: Record<ImpactLevel, VocabularyEntry> = {
  HIGH: {
    label: 'High Impact',
    description: 'Significant improvement to service health or readiness.',
  },
  MEDIUM: {
    label: 'Medium Impact',
    description: 'Meaningful improvement to service quality.',
  },
  LOW: {
    label: 'Low Impact',
    description: 'Minor improvement with limited scope.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Effort Level vocabulary
// ─────────────────────────────────────────────────────────────────

const EFFORT_LEVEL_VOCABULARY: Record<EffortLevel, VocabularyEntry> = {
  SMALL: {
    label: 'Small Effort',
    description: 'Quick fix — typically under an hour.',
  },
  MODERATE: {
    label: 'Moderate Effort',
    description: 'Requires some planning — typically a few hours to a day.',
  },
  SIGNIFICANT: {
    label: 'Significant Effort',
    description: 'Substantial work — may span multiple days.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Evidence Conclusion vocabulary (unified drawer conclusion voice)
//
// Replaces the dual CheckStatus/ProtocolState lookup for conclusions.
// One voice regardless of target type (rule, protocol, service).
// ─────────────────────────────────────────────────────────────────

const EVIDENCE_CONCLUSION_VOCABULARY: Record<EvidenceConclusionState, VocabularyEntry> = {
  passed: {
    label: 'Passed',
    description: 'Evaluation criteria are satisfied.',
  },
  not_met: {
    label: 'Not Yet Met',
    description: 'Evaluation criteria are not yet met.',
  },
  warning: {
    label: 'Warning',
    description: 'Criteria are met with caveats.',
  },
  blocked: {
    label: 'Telemetry Missing',
    description: 'Required signals are not connected — cannot evaluate.',
  },
  not_applicable: {
    label: 'Not Applicable',
    description: 'This evaluation does not apply to this service.',
  },
};

// ─────────────────────────────────────────────────────────────────
// Evidence Conclusion mapping functions (pure, deterministic)
// ─────────────────────────────────────────────────────────────────

/**
 * Map CheckStatus + errorKind to the unified EvidenceConclusionState.
 * Used when building evidence for individual rule/check targets.
 */
export function mapCheckStatusToConclusion(
  status: CheckStatus,
  errorKind?: ErrorKind,
): EvidenceConclusionState {
  switch (status) {
    case 'PASS': return 'passed';
    case 'NOT_MET': return 'not_met';
    case 'WARN': return 'warning';
    case 'ERROR':
      return errorKind === 'NOT_APPLICABLE' ? 'not_applicable' : 'blocked';
  }
}

/**
 * Map ProtocolState to the unified EvidenceConclusionState.
 * Used when building evidence for protocol/rulepack targets.
 */
export function mapProtocolStateToConclusion(
  state: ProtocolState,
): EvidenceConclusionState {
  switch (state) {
    case 'met': return 'passed';
    case 'below': return 'not_met';
    case 'telemetry_missing': return 'blocked';
    case 'not_applicable': return 'not_applicable';
  }
}

/**
 * Map ReadinessState to the unified EvidenceConclusionState.
 * Used when building evidence for service-level targets.
 */
export function mapReadinessToConclusion(
  state: ReadinessState,
): EvidenceConclusionState {
  switch (state) {
    case 'flight_ready': return 'passed';
    case 'preflight': return 'not_met';
    case 'telemetry_missing': return 'blocked';
  }
}

// ─────────────────────────────────────────────────────────────────
// Criteria formatting (pure, view-layer presentation logic)
//
// Formats threshold config into human-readable pass/fail criteria.
// ─────────────────────────────────────────────────────────────────

const THRESHOLD_OPERATOR_SYMBOLS: Record<string, string> = {
  equals: '=',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
};

/**
 * Format a GATEKEEPER rule's criteria text.
 * Prefers the human-authored criteriaText; falls back to auto-formatting from ThresholdConfig.
 */
export function formatRuleCriteria(
  criteriaText: string | undefined,
  threshold: ThresholdConfig | undefined,
): string | undefined {
  if (criteriaText) {
    return criteriaText;
  }
  if (!threshold) {
    return undefined;
  }
  const op = THRESHOLD_OPERATOR_SYMBOLS[threshold.operator] ?? threshold.operator;
  return `${threshold.field} ${op} ${threshold.value}`;
}

/**
 * Format LADDER tier thresholds as human-readable criteria.
 * Example: "Gold ≤ 480 · Silver ≤ 900 · Bronze ≤ 1500"
 */
export function formatLadderCriteria(thresholds: LadderThresholds): string {
  return `Gold ≤ ${thresholds.gold} · Silver ≤ ${thresholds.silver} · Bronze ≤ ${thresholds.bronze}`;
}

/**
 * Format GATEKEEPER protocol criteria.
 * Example: "All 3 blocking rules must pass"
 */
export function formatGatekeeperProtocolCriteria(blockingRuleCount: number): string {
  return `All ${blockingRuleCount} blocking rules must pass`;
}

// ─────────────────────────────────────────────────────────────────
// Public API: Lookup functions
// ─────────────────────────────────────────────────────────────────

export function getCheckStatusVocabulary(status: CheckStatus): VocabularyEntry {
  return CHECK_STATUS_VOCABULARY[status];
}

export function getUpgradeTypeVocabulary(type: UpgradeType): UpgradeTypeVocabularyEntry {
  return UPGRADE_TYPE_VOCABULARY[type];
}

export function getReadinessStateVocabulary(state: ReadinessState): VocabularyEntry {
  return READINESS_STATE_VOCABULARY[state];
}

export function getCircuitStateVocabulary(state: CircuitState): VocabularyEntry {
  return CIRCUIT_STATE_VOCABULARY[state];
}

export function getCoreStateVocabulary(state: CoreState): VocabularyEntry {
  return CORE_STATE_VOCABULARY[state];
}

export function getCoreReadinessHint(requiredForReadiness: boolean): string {
  return requiredForReadiness ? CORE_READINESS_HINTS.required : CORE_READINESS_HINTS.informational;
}

export function getProtocolStateVocabulary(state: ProtocolState): VocabularyEntry {
  return PROTOCOL_STATE_VOCABULARY[state];
}

export function getBadgeTypeVocabulary(type: BadgeType): VocabularyEntry {
  return BADGE_TYPE_VOCABULARY[type];
}

export function getImpactLevelVocabulary(level: ImpactLevel): VocabularyEntry {
  return IMPACT_LEVEL_VOCABULARY[level];
}

export function getEffortLevelVocabulary(level: EffortLevel): VocabularyEntry {
  return EFFORT_LEVEL_VOCABULARY[level];
}

export function getEvidenceConclusionVocabulary(state: EvidenceConclusionState): VocabularyEntry {
  return EVIDENCE_CONCLUSION_VOCABULARY[state];
}

// ─────────────────────────────────────────────────────────────────
// Coaching Topic vocabulary (topic-based, not enum-backed)
//
// Each topic is a coaching metric concept used across views.
// signalCoverage (org/team) and evaluationCoverage (service) are
// distinct concepts that happen to share the word "coverage".
// ─────────────────────────────────────────────────────────────────

export type CoachingTopic =
  | 'signalCoverage'
  | 'evaluationCoverage'
  | 'closestWins'
  | 'nominalCircuits'
  | 'evidenceBadgeAffectingRules'
  | 'evidenceAdvisoryRules';

export interface TopicVocabulary {
  label: string;
  description: string;
  shortDescription: string;
}

const COACHING_TOPIC_VOCABULARY: Record<CoachingTopic, TopicVocabulary> = {
  signalCoverage: {
    label: 'Coverage',
    description: 'Percentage of registered services with connected telemetry. Low coverage means some services are invisible to Ground Control.',
    shortDescription: 'services with signals',
  },
  evaluationCoverage: {
    label: 'Evaluation Coverage',
    description: 'Percentage of rules that could be evaluated for this service. Rules blocked by missing signals reduce evaluation coverage.',
    shortDescription: 'rules evaluated',
  },
  closestWins: {
    label: 'Closest Wins',
    description: 'Services one step away from Flight Ready. Highest-leverage targets for coaching.',
    shortDescription: 'one step away',
  },
  nominalCircuits: {
    label: 'Nominal Circuits',
    description: 'Health indicators currently passing within their time window. Reflects real-time operational health.',
    shortDescription: 'nominal circuits',
  },
  evidenceBadgeAffectingRules: {
    label: 'Badge-Affecting Rules',
    description: 'Rules whose outcome directly determines the protocol badge. Failures here block the badge from passing.',
    shortDescription: 'rules affecting badge',
  },
  evidenceAdvisoryRules: {
    label: 'Advisory Rules',
    description: 'Rules that provide guidance but do not affect the protocol badge outcome. Address these for best practices.',
    shortDescription: 'advisory rules',
  },
};

export function getCoachingTopicVocabulary(topic: CoachingTopic): TopicVocabulary {
  return COACHING_TOPIC_VOCABULARY[topic];
}

/** Org/team coaching labels for stat cards and column headers */
export type OrgCoachingLabels = Pick<
  Record<CoachingTopic, TopicVocabulary>,
  'signalCoverage' | 'closestWins' | 'nominalCircuits'
>;

/**
 * Get coaching labels for org/team-level views.
 * Injected into summary and huddle API responses.
 */
export function getOrgCoachingLabels(): OrgCoachingLabels {
  return {
    signalCoverage: { ...COACHING_TOPIC_VOCABULARY.signalCoverage },
    closestWins: { ...COACHING_TOPIC_VOCABULARY.closestWins },
    nominalCircuits: { ...COACHING_TOPIC_VOCABULARY.nominalCircuits },
  };
}

/**
 * Get all coaching topics for /config/vocabulary endpoint.
 */
export function getAllCoachingTopics(): Array<{ id: CoachingTopic } & TopicVocabulary> {
  return Object.entries(COACHING_TOPIC_VOCABULARY).map(([id, entry]) => ({
    id: id as CoachingTopic,
    ...(entry as TopicVocabulary),
  }));
}

// ─────────────────────────────────────────────────────────────────
// Signal Label vocabulary (context key → human-readable name)
//
// Maps collector context keys to display labels for the
// the NBU telemetry variant. Keys evolve with registered collectors;
// unknown keys fall back to a capitalized version of the key.
// ─────────────────────────────────────────────────────────────────

const SIGNAL_LABEL_VOCABULARY: Record<string, string> = {
  ci: 'CI',
  git: 'Git Repository',
  gitops: 'GitOps Manifests',
  datadog: 'Datadog APM',
  'ci:gitlab': 'CI Pipeline',
  sonic: 'Sonic Testing',
  k8s: 'Kubernetes',
};

/**
 * Get a human-readable label for a collector context key.
 * Falls back to capitalizing the key for unknown signals.
 */
export function getSignalLabel(contextKey: string): string {
  return SIGNAL_LABEL_VOCABULARY[contextKey]
    ?? contextKey.replace(/[_:]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

/**
 * Get a human-readable sample label for a blocked signal in the evidence drawer.
 * Used by buildSignalsForCheck when a check is BLOCKED (collector failed).
 */
export function getBlockedSignalLabel(errorKind?: string): string {
  if (errorKind === 'COLLECTOR_FAILED') return 'Collector Failed';
  return 'Telemetry Missing';
}

// ─────────────────────────────────────────────────────────────────
// Dynamic descriptions: Circuit state with threshold context
// ─────────────────────────────────────────────────────────────────

export interface CircuitStateContext {
  hoursSinceLastPass?: number;
  degradingAfterHours: number;
  downAfterHours: number;
}

/**
 * Get a contextual circuit state description that includes threshold info.
 * Used for tooltips where engineers need to understand the urgency timeline.
 */
export function getCircuitStateDescription(
  state: CircuitState,
  context: CircuitStateContext,
): string {
  if (state === 'nominal') {
    return 'Health indicator is passing within the current window.';
  }
  if (state === 'degrading') {
    const hours = context.hoursSinceLastPass !== undefined
      ? `${Math.round(context.hoursSinceLastPass)}h`
      : 'unknown time';
    return `Failing for ${hours} — will be down after ${context.downAfterHours}h.`;
  }
  // state === 'down'
  const hours = context.hoursSinceLastPass !== undefined
    ? `${Math.round(context.hoursSinceLastPass)}h`
    : 'unknown time';
  return `Failing for ${hours} — exceeds ${context.downAfterHours}h threshold.`;
}

// ─────────────────────────────────────────────────────────────────
// Closest Wins coaching text builder (context-aware, team-specific)
//
// Follows the buildCelebrationText pattern: pure function that
// takes computed context and returns structured coaching text.
// The aggregator provides the numbers; this function provides the words.
// ─────────────────────────────────────────────────────────────────

export interface ClosestWinsCoachingContext {
  closestWinsCount: number;
  totalServices: number;
  currentFlightReadyPct: number;
  projectedFlightReadyPct: number;
  scope: 'org' | 'team';
}

/**
 * Build coaching text for the Closest Wins drawer.
 * Context-specific — replaces the generic vocabulary topic description.
 * Scope determines whether the guidance refers to "our organization" or "our team".
 */
export function buildClosestWinsCoaching(
  ctx: ClosestWinsCoachingContext,
): { headline: string; guidance: string } {
  const { closestWinsCount, currentFlightReadyPct, projectedFlightReadyPct, scope } = ctx;
  const scopeLabel = scope === 'org' ? 'our organization' : 'our team';

  if (closestWinsCount === 1) {
    return {
      headline: `1 service is one upgrade away from Flight Ready`,
      guidance: `This service has done most of the work — it needs just one more baseline to reach Flight Ready. Completing it moves ${scopeLabel} from ${currentFlightReadyPct}% to ${projectedFlightReadyPct}% Flight Ready.`,
    };
  }

  return {
    headline: `${closestWinsCount} services are one upgrade away from Flight Ready`,
    guidance: `These ${closestWinsCount} services have done most of the work — each needs just one more baseline to reach Flight Ready. Completing them moves ${scopeLabel} from ${currentFlightReadyPct}% to ${projectedFlightReadyPct}% Flight Ready. Highest-leverage targets: one upgrade per service, maximum readiness gain.`,
  };
}

// ─────────────────────────────────────────────────────────────────
// Bulk API: Full vocabulary for /config/vocabulary endpoint
// ─────────────────────────────────────────────────────────────────

export interface VocabularyResponse {
  checkStatuses: Array<{ id: CheckStatus } & VocabularyEntry>;
  upgradeTypes: Array<{ id: UpgradeType } & VocabularyEntry>;
  readinessStates: Array<{ id: ReadinessState } & VocabularyEntry>;
  circuitStates: Array<{ id: CircuitState } & VocabularyEntry>;
  coreStates: Array<{ id: CoreState } & VocabularyEntry>;
  protocolStates: Array<{ id: ProtocolState } & VocabularyEntry>;
  badgeTypes: Array<{ id: BadgeType } & VocabularyEntry>;
  impactLevels: Array<{ id: ImpactLevel } & VocabularyEntry>;
  effortLevels: Array<{ id: EffortLevel } & VocabularyEntry>;
  evidenceConclusionStates: Array<{ id: EvidenceConclusionState } & VocabularyEntry>;
  coachingTopics: Array<{ id: CoachingTopic } & TopicVocabulary>;
  signalLabels: Array<{ contextKey: string; label: string }>;
}

function recordToArray<K extends string>(record: Record<K, VocabularyEntry>): Array<{ id: K } & VocabularyEntry> {
  return Object.entries(record).map(([id, entry]) => ({
    id: id as K,
    ...(entry as VocabularyEntry),
  }));
}

export function getFullVocabulary(): VocabularyResponse {
  return {
    checkStatuses: recordToArray(CHECK_STATUS_VOCABULARY),
    upgradeTypes: recordToArray(UPGRADE_TYPE_VOCABULARY),
    readinessStates: recordToArray(READINESS_STATE_VOCABULARY),
    circuitStates: recordToArray(CIRCUIT_STATE_VOCABULARY),
    coreStates: recordToArray(CORE_STATE_VOCABULARY),
    protocolStates: recordToArray(PROTOCOL_STATE_VOCABULARY),
    badgeTypes: recordToArray(BADGE_TYPE_VOCABULARY),
    impactLevels: recordToArray(IMPACT_LEVEL_VOCABULARY),
    effortLevels: recordToArray(EFFORT_LEVEL_VOCABULARY),
    evidenceConclusionStates: recordToArray(EVIDENCE_CONCLUSION_VOCABULARY),
    coachingTopics: getAllCoachingTopics(),
    signalLabels: Object.entries(SIGNAL_LABEL_VOCABULARY).map(([contextKey, label]) => ({
      contextKey,
      label,
    })),
  };
}
