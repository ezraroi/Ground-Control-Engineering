// apps/web/src/lib/api.ts
// V2 API client for Ground Control

import type {
  EvaluationSnapshot,
  UpgradeRecommendation,
  FocusMode,
  TeamReadinessEntry,
  MissionMapSummary,
  ReadinessStatus,
  SpotlightDecoration,
  // V2: Team Console types
  TeamHuddle,
  TeamServiceRow,
  TeamVitality,
  ServiceSegment,
  ServiceSortColumn,
  SortDirection,
  ClosestWinsResponse,
  // V2: Flight Deck types
  ServiceDeck,
  ProtocolDetail,
  EvidencePayload,
  ServiceDeckOptions,
  EvidenceOptions,
  Celebration,
} from '@ground-control/shared';

const API_BASE = '/api';

async function fetchJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
    ...options,
  });

  if (!response.ok) {
    throw new Error(`API error: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

// ─────────────────────────────────────────────────────────────────
// Domain types (API-specific, not in shared)
// ─────────────────────────────────────────────────────────────────

export interface ServiceMetadata {
  projectPath?: string;
  projectId?: string;
  k8sCluster?: string;
  [key: string]: string | undefined;
}

export interface Service {
  id: string;
  displayName: string;
  ownerTeamId: string;
  repoRef: string | null;
  lifecycle: string | null;
  language: string | null;
  serviceMetadata: ServiceMetadata | null;
}

export interface Team {
  id: string;
  displayName: string;
}

export interface Pagination {
  limit: number;
  offset: number;
  total: number;
}

export interface HistoryEntry {
  date: string;
  globalScore: number;
  pillarScores: Record<string, number>;
  pillarReadiness: Record<string, ReadinessStatus>;
  coreCount: number;
  circuitCount: number;
}

export interface PillarConfig {
  id: string;
  name: string;
  description: string;
}

export interface RulepackConfig {
  id: string;
  name: string;
  description: string;
  pillarId: string;
  weight: number;
}

// ─────────────────────────────────────────────────────────────────
// Flight Manual protocol definitions (extended /config/rulepacks)
// ─────────────────────────────────────────────────────────────────

export interface ProtocolSignalSource {
  contextKey: string;
  label: string;
}

export interface ProtocolCheckMeta {
  ruleId: string;
  checkName: string;
  windowType: 'STATIC' | 'ROLLING';
  signalSource: string;
}

export interface ProtocolBadgeSemantics {
  type: 'GATEKEEPER' | 'LADDER';
  passDescription: string;
  notMetDescription: string;
  blockedDescription: string;
}

export interface ProtocolEvaluation {
  achievementType: 'CORE' | 'CIRCUIT';
  signalSources: ProtocolSignalSource[];
  checks: ProtocolCheckMeta[];
  badgeSemantics: ProtocolBadgeSemantics;
  vitalityThresholds?: { degradingAfterHours: number; downAfterHours: number };
}

export interface ProtocolRuleMeta {
  ruleId: string;
  name: string;
  criteria?: string;
  impact: string;
  effort: string;
  tags?: string[];
  blocking?: boolean;
  links?: Array<{ title: string; url: string; icon?: string; description?: string }>;
}

export type BadgeConfig =
  | { type: 'GATEKEEPER'; baseline: 'PASS' | 'NONE' }
  | { type: 'LADDER'; baseline: 'NONE' | 'BRONZE' | 'SILVER' | 'GOLD'; thresholds: { gold: number; silver: number; bronze: number } };

export interface ProtocolDefinition {
  id: string;
  name: string;
  description: string;
  rationale: string;
  pillarId: string;
  icon?: string;
  badgeType: 'GATEKEEPER' | 'LADDER';
  badge: BadgeConfig;
  evaluation: ProtocolEvaluation;
  editUrl: string;
  links?: Array<{ title: string; url: string; icon?: string; description?: string }>;
  rules: ProtocolRuleMeta[];
}

/**
 * Matched protocol (rulepack) in spotlight scope
 */
export interface SpotlightMatchedProtocol {
  id: string;
  name: string;
}

/**
 * Enriched spotlight card data (from /spotlight/active)
 */
export interface SpotlightCardSummary {
  id: string;
  title: string;
  description: string;
  why?: string;
  ui?: {
    badgeText?: string;
    badgeIcon?: string;
  };
  scope: {
    servicesAffected: number;
    teamsAffected: number;
    closestWinsCount: number;
  };
  startHere: {
    title: string;
    action: string;
    impact?: 'LOW' | 'MEDIUM' | 'HIGH';
    effort?: 'SMALL' | 'MODERATE' | 'SIGNIFICANT';
    rulepackId: string;
    ruleId?: string;
  } | null;
  matchedProtocols: SpotlightMatchedProtocol[];
}

// ─────────────────────────────────────────────────────────────────
// Spotlight/Focus Area types (for Focus Area Drawer)
// ─────────────────────────────────────────────────────────────────

/** Top check or protocol for evidence summary chips */
export interface SpotlightTopCheck {
  ruleId: string;
  title: string;
  failingServices: number;
}
export interface SpotlightTopProtocol {
  id: string;
  name: string;
  failingServices: number;
}

export interface SpotlightEvidenceSummary {
  affectedServicesCount: number;
  evaluatedPct: number;
  lastEvalTs: string;
  topProtocols?: SpotlightTopProtocol[];
  topChecks?: SpotlightTopCheck[];
}

/** Protocol top check (max 3 per protocol) */
export interface ProtocolTopCheck {
  ruleId: string;
  title: string;
  failingServices?: number;
}

/**
 * Spotlight brief for Focus Area Drawer
 */
export interface SpotlightBrief {
  spotlight: {
    id: string;
    title: string;
    description: string;
    ui?: {
      badgeText?: string;
      badgeIcon?: string;
    };
  };
  coverage: {
    evaluatedPct: number;
    lastEvalTs: string;
    teamsCount: number;
    servicesCount: number;
  };
  evidenceSummary: SpotlightEvidenceSummary;
  startHere: StartHereUpgrade | null;
  protocols: SpotlightProtocol[];
}

/**
 * V8: Recommendation type enum
 */
export type RecommendationType = 'UNBLOCK_TELEMETRY' | 'REACH_BASELINE' | 'PROTECT_VITALITY' | 'REDUCE_FRICTION' | 'OPTIMIZE';

/**
 * Start here upgrade with evidence link
 */
export interface StartHereUpgrade {
  type: RecommendationType;
  title: string;
  action: string;
  priority: number;
  pillarId: string;
  rulepackId: string;
  ruleId?: string;
  impact?: 'LOW' | 'MEDIUM' | 'HIGH';
  effort?: 'SMALL' | 'MODERATE' | 'SIGNIFICANT';
  tags?: string[];
  affectedServicesCount: number;
  evidenceRuleId: string | null;
}

/**
 * Protocol included in spotlight
 */
export interface SpotlightProtocol {
  id: string;
  name: string;
  description?: string;
  servicesOneStepAway?: number;
  topChecks?: ProtocolTopCheck[];
}

/**
 * Service status summary
 */
export type ServiceStatusSummary = 'blocked' | 'one_step_away' | 'failing' | 'ready';

/**
 * Service in spotlight scope
 */
export interface SpotlightService {
  serviceId: string;
  serviceName: string;
  teamId: string;
  teamName: string;
  statusSummary: ServiceStatusSummary;
  primaryUpgrade?: {
    ruleId: string;
    title: string;
  };
  flightDeckUrl: string;
}

/**
 * Spotlight services response
 */
export interface SpotlightServicesResponse {
  services: SpotlightService[];
  pagination: Pagination;
}

// ─────────────────────────────────────────────────────────────────
// V2 Aggregated types for views
// ─────────────────────────────────────────────────────────────────

/**
 * Summary of a service for list views (lighter than full snapshot)
 */
export interface ServiceSummary {
  serviceId: string;
  serviceName: string;
  teamId: string;
  teamName: string;
  readinessStatus: ReadinessStatus;
  globalScore: number;
  coreCount: number;
  circuitCount: number;
  riskLevel: 'NOMINAL' | 'WATCHLIST' | 'HOLD';
  pillarReadiness: Record<string, ReadinessStatus>;
}

// ReadinessDistribution is now imported from @ground-control/shared

/**
 * V4: Rulepack info for unblocks evidence
 */
export interface UnblocksRulepackInfo {
  id: string;
  name?: string;
  pillarId: string;
  description?: string;
}

/**
 * V4: Rule info for unblocks evidence
 */
export interface UnblocksRuleInfo {
  ruleId: string;
  title?: string;
}

/**
 * V4: What a telemetry recommendation would unblock
 */
export interface TelemetryUnblocks {
  rulepacks: UnblocksRulepackInfo[];
  topRules?: UnblocksRuleInfo[];
}

/**
 * V5: Org-level upgrade recommendation (aggregated across all services)
 * V5 changes: Added recommendationKey for drawer routing and implication for coaching
 * Telemetry recommendations are deduplicated by signal (not by rulepack)
 */
export interface OrgUpgradeRecommendation {
  type: 'UNBLOCK_TELEMETRY' | 'REACH_BASELINE' | 'PROTECT_VITALITY' | 'REDUCE_FRICTION' | 'OPTIMIZE';
  /** Backend-owned: human-readable label for the upgrade type */
  typeLabel: string;
  /** Backend-owned: tooltip text explaining what this upgrade type means */
  typeDescription: string;
  /**
   * V5: Unique key for this recommendation - used for drawer routing and API calls
   * Format: telemetry:<signal>, reach_baseline:<rulepackId>, etc.
   */
  recommendationKey: string;
  title: string;
  action: string;
  /** V5: Why this matters - implication text for coaching */
  implication?: string;
  priority: number;
  pillarId: string;
  rulepackId: string;
  ruleId?: string;
  impact?: 'LOW' | 'MEDIUM' | 'HIGH';
  effort?: 'SMALL' | 'MODERATE' | 'SIGNIFICANT';
  tags?: string[];
  spotlight?: SpotlightDecoration;
  affectedServicesCount: number;
  /**
   * V4: For UNBLOCK_TELEMETRY - what rulepacks/rules this recommendation unlocks
   * Multiple rulepacks may depend on the same missing signal
   */
  unblocks?: TelemetryUnblocks;
}

// ─────────────────────────────────────────────────────────────────
// Org Deck Cards — polymorphic: spotlight | recommendation
// ─────────────────────────────────────────────────────────────────

export interface SpotlightDeckCard extends SpotlightCardSummary {
  kind: 'spotlight';
}

export interface RecommendationDeckCard extends OrgUpgradeRecommendation {
  kind: 'recommendation';
}

export type OrgDeckCard = SpotlightDeckCard | RecommendationDeckCard;

// ─────────────────────────────────────────────────────────────────
// V9: External Links for coaching content
// ─────────────────────────────────────────────────────────────────

/** V9: Icon types for external links - maps to Lucide icons in UI */
export type LinkIcon = 'notion' | 'confluence' | 'github' | 'gitlab' | 'docs' | 'external';

/** V9: External link to documentation/resources */
export interface RuleLink {
  /** Display text for the link */
  title: string;
  /** Full URL to the resource */
  url: string;
  /** Icon identifier for UI rendering */
  icon?: LinkIcon;
  /** Optional description shown as subtitle */
  description?: string;
}

// ─────────────────────────────────────────────────────────────────
// V5: Upgrade Brief Drawer types
// ─────────────────────────────────────────────────────────────────

/** V5: Brief response for upgrade drawer */
export interface UpgradeBrief {
  recommendationKey: string;
  type: 'UNBLOCK_TELEMETRY' | 'REACH_BASELINE' | 'PROTECT_VITALITY' | 'REDUCE_FRICTION' | 'OPTIMIZE';
  /** Backend-owned: human-readable label for the upgrade type */
  typeLabel: string;
  /** Backend-owned: tooltip text explaining what this upgrade type means */
  typeDescription: string;
  title: string;
  /** V7: Specific rule name for subtitle (single-rule recommendations only) */
  upgradeTitle?: string;
  whyItMatters?: string;
  nextStep: string;
  impact?: 'LOW' | 'MEDIUM' | 'HIGH';
  effort?: 'SMALL' | 'MODERATE' | 'SIGNIFICANT';
  scope: {
    servicesCount: number;
    teamsCount: number;
  };
  coverage: {
    evaluatedPct: number;
    lastEvalTs: string;
  };
  statusSummary: {
    blocked: number;
    failing: number;
    oneStepAway: number;
  };
  unblocks?: TelemetryUnblocks;
  topTeams: Array<{ teamId: string; teamName: string; servicesCount: number }>;
  /** Spotlight decoration if matched to an org-wide spotlight */
  spotlight?: SpotlightDecoration;
  /** V9: External links to documentation/resources (merged from rule + rulepack) */
  links?: RuleLink[];
}

/** V5: Service item in upgrade services list */
export interface UpgradeServiceItem {
  serviceId: string;
  serviceName: string;
  teamId: string;
  teamName: string;
  status: 'blocked' | 'failing' | 'one_step_away' | 'ready';
}

/** V5: Services response for upgrade drawer */
export interface UpgradeServicesResponse {
  items: UpgradeServiceItem[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
  };
}

// ─────────────────────────────────────────────────────────────────
// V3: Vitality Brief Drawer types
// ─────────────────────────────────────────────────────────────────

export interface VitalityCircuitInfo {
  rulepackId: string;
  title: string;
  state: 'nominal' | 'degrading' | 'down';
  hoursSinceNominal?: number;
}

export interface VitalityServiceItem {
  serviceId: string;
  serviceName: string;
  teamId: string;
  teamName: string;
  circuits: VitalityCircuitInfo[];
}

export interface VitalityBrief {
  state: 'degrading' | 'down' | 'nominal';
  circuitsCount: number;
  servicesAffectedCount: number;
  topServices: VitalityServiceItem[];
  celebration?: Celebration;
}

// ─────────────────────────────────────────────────────────────────
// API clients
// ─────────────────────────────────────────────────────────────────

export const servicesApi = {
  list: (params?: { teamId?: string; lifecycle?: string; limit?: number; offset?: number }) => {
    const searchParams = new URLSearchParams();
    if (params?.teamId) searchParams.set('teamId', params.teamId);
    if (params?.lifecycle) searchParams.set('lifecycle', params.lifecycle);
    if (params?.limit) searchParams.set('limit', String(params.limit));
    if (params?.offset) searchParams.set('offset', String(params.offset));
    const query = searchParams.toString();
    return fetchJson<{ data: Service[]; pagination: Pagination }>(
      `/services${query ? `?${query}` : ''}`
    );
  },

  get: (id: string) => fetchJson<Service>(`/services/${encodeURIComponent(id)}`),

  getSnapshot: (id: string) =>
    fetchJson<EvaluationSnapshot>(`/services/${encodeURIComponent(id)}/snapshot`),

  /** Get service-scoped upgrade brief for drawer */
  getUpgradeBrief: (serviceId: string, recommendationKey: string, params?: { type?: RecommendationType }) => {
    const searchParams = new URLSearchParams();
    if (params?.type) searchParams.set('type', params.type);
    const query = searchParams.toString();
    return fetchJson<UpgradeBrief>(
      `/services/${encodeURIComponent(serviceId)}/upgrades/${encodeURIComponent(recommendationKey)}/brief${query ? `?${query}` : ''}`
    );
  },

  getHistory: (id: string, params?: { days?: number }) => {
    const searchParams = new URLSearchParams();
    if (params?.days) searchParams.set('days', String(params.days));
    const query = searchParams.toString();
    return fetchJson<{ history: HistoryEntry[] }>(
      `/services/${encodeURIComponent(id)}/history${query ? `?${query}` : ''}`
    );
  },

  // ─────────────────────────────────────────────────────────────────
  // V2: Flight Deck endpoints
  // ─────────────────────────────────────────────────────────────────

  /** Get combined Flight Deck data (cockpit, next best upgrade, flight readiness, protocols) */
  getDeck: (id: string, params?: Partial<ServiceDeckOptions>) => {
    const searchParams = new URLSearchParams();
    if (params?.pillar) searchParams.set('pillar', params.pillar);
    if (params?.focus) searchParams.set('focus', params.focus);
    if (params?.timeframe) searchParams.set('timeframe', params.timeframe);
    const query = searchParams.toString();
    return fetchJson<ServiceDeck>(
      `/services/${encodeURIComponent(id)}/deck${query ? `?${query}` : ''}`
    );
  },

  /** Get detailed protocol view with all rules */
  getProtocolDetail: (serviceId: string, protocolId: string) =>
    fetchJson<ProtocolDetail>(
      `/services/${encodeURIComponent(serviceId)}/protocols/${encodeURIComponent(protocolId)}`
    ),

  /** Get evidence data for trust and transparency */
  getEvidence: (id: string, options: Pick<EvidenceOptions, 'targetType' | 'targetId'> & { timeframe?: string }) => {
    const searchParams = new URLSearchParams();
    searchParams.set('targetType', options.targetType);
    searchParams.set('targetId', options.targetId);
    if (options.timeframe) searchParams.set('timeframe', options.timeframe);
    const query = searchParams.toString();
    return fetchJson<EvidencePayload>(
      `/services/${encodeURIComponent(id)}/evidence?${query}`
    );
  },
};

export const teamsApi = {
  list: () => fetchJson<{ data: Team[] }>('/teams'),

  get: (id: string) => fetchJson<Team>(`/teams/${encodeURIComponent(id)}`),

  getServices: (id: string) =>
    fetchJson<{ data: Service[] }>(`/teams/${encodeURIComponent(id)}/services`),

  // ─────────────────────────────────────────────────────────────────
  // V2: Squad Console endpoints
  // ─────────────────────────────────────────────────────────────────

  /** Get team huddle data (readiness spine, closest wins, top blocker, trajectory) */
  getHuddle: (id: string, params?: { timeWindow?: string }) => {
    const searchParams = new URLSearchParams();
    if (params?.timeWindow) searchParams.set('timeWindow', params.timeWindow);
    const query = searchParams.toString();
    return fetchJson<TeamHuddle>(`/teams/${encodeURIComponent(id)}/huddle${query ? `?${query}` : ''}`);
  },

  /** Get curated team upgrade recommendations */
  getRecommendations: (
    id: string,
    params?: {
      pillar?: string;
      focusMode?: FocusMode;
      max?: number;
    }
  ) => {
    const searchParams = new URLSearchParams();
    if (params?.pillar) searchParams.set('pillar', params.pillar);
    if (params?.focusMode) searchParams.set('focusMode', params.focusMode);
    if (params?.max) searchParams.set('max', String(params.max));
    const query = searchParams.toString();
    return fetchJson<{ recommendations: UpgradeRecommendation[] }>(
      `/teams/${encodeURIComponent(id)}/recommendations${query ? `?${query}` : ''}`
    );
  },

  /** Get enriched services table data for Squad Console */
  getServicesTable: (
    id: string,
    params?: {
      segment?: ServiceSegment;
      search?: string;
      sortBy?: ServiceSortColumn;
      sortDir?: SortDirection;
    }
  ) => {
    const searchParams = new URLSearchParams();
    if (params?.segment) searchParams.set('segment', params.segment);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.sortBy) searchParams.set('sortBy', params.sortBy);
    if (params?.sortDir) searchParams.set('sortDir', params.sortDir);
    const query = searchParams.toString();
    return fetchJson<{ services: TeamServiceRow[] }>(
      `/teams/${encodeURIComponent(id)}/services-table${query ? `?${query}` : ''}`
    );
  },

  /** Get team vitality data (V3: positive lead, counts, degrading circuits) */
  getVitality: (id: string) => {
    return fetchJson<TeamVitality>(`/teams/${encodeURIComponent(id)}/vitality`);
  },

  /** Get closest wins services for drawer (services 1 step away from FLIGHT_READY) */
  getClosestWins: (
    id: string,
    params?: { limit?: number; offset?: number; q?: string }
  ) => {
    const searchParams = new URLSearchParams();
    if (params?.limit != null) searchParams.set('limit', String(params.limit));
    if (params?.offset != null) searchParams.set('offset', String(params.offset));
    if (params?.q != null && params.q.trim()) searchParams.set('q', params.q.trim());
    const query = searchParams.toString();
    return fetchJson<ClosestWinsResponse>(
      `/teams/${encodeURIComponent(id)}/closest-wins${query ? `?${query}` : ''}`
    );
  },

  // ─────────────────────────────────────────────────────────────────
  // Team-altitude upgrade brief endpoints (teamId from path)
  // ─────────────────────────────────────────────────────────────────

  /** Get team-scoped upgrade brief for drawer */
  getUpgradeBrief: (teamId: string, recommendationKey: string, params?: { type?: RecommendationType }) => {
    const searchParams = new URLSearchParams();
    if (params?.type) searchParams.set('type', params.type);
    const query = searchParams.toString();
    return fetchJson<UpgradeBrief>(
      `/teams/${encodeURIComponent(teamId)}/upgrades/${encodeURIComponent(recommendationKey)}/brief${query ? `?${query}` : ''}`
    );
  },

  /** Get team-scoped affected services for upgrade */
  getUpgradeServices: (
    teamId: string,
    recommendationKey: string,
    params?: { limit?: number; offset?: number; q?: string; type?: RecommendationType }
  ) => {
    const searchParams = new URLSearchParams();
    if (params?.limit != null) searchParams.set('limit', String(params.limit));
    if (params?.offset != null) searchParams.set('offset', String(params.offset));
    if (params?.q != null && params.q.trim()) searchParams.set('q', params.q.trim());
    if (params?.type) searchParams.set('type', params.type);
    const query = searchParams.toString();
    return fetchJson<UpgradeServicesResponse>(
      `/teams/${encodeURIComponent(teamId)}/upgrades/${encodeURIComponent(recommendationKey)}/services${query ? `?${query}` : ''}`
    );
  },

  /** Get team-scoped vitality brief */
  getVitalityBrief: (teamId: string, state: 'degrading' | 'down') => {
    return fetchJson<VitalityBrief>(
      `/teams/${encodeURIComponent(teamId)}/vitality/${state}/brief`
    );
  },
};

export const orgApi = {
  /** Get team readiness data (sorted by name by default, not score) */
  getTeams: (params?: { 
    sortBy?: 'name' | 'closestWins'; 
    timeWindow?: string; 
    limit?: number;
    spotlight?: string;
    pillar?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.sortBy) searchParams.set('sortBy', params.sortBy);
    if (params?.timeWindow) searchParams.set('timeWindow', params.timeWindow);
    if (params?.limit) searchParams.set('limit', String(params.limit));
    if (params?.spotlight) searchParams.set('spotlight', params.spotlight);
    if (params?.pillar) searchParams.set('pillar', params.pillar);
    const query = searchParams.toString();
    return fetchJson<{ data: TeamReadinessEntry[] }>(
      `/org/teams${query ? `?${query}` : ''}`
    );
  },

  /** Get organization summary with real readiness distribution */
  getSummary: (params?: { timeWindow?: string; pillar?: string }) => {
    const searchParams = new URLSearchParams();
    if (params?.timeWindow) searchParams.set('timeWindow', params.timeWindow);
    if (params?.pillar) searchParams.set('pillar', params.pillar);
    const query = searchParams.toString();
    return fetchJson<MissionMapSummary>(`/org/summary${query ? `?${query}` : ''}`);
  },

  /** Get org-level deck cards (spotlight + recommendations) */
  getRecommendations: (params?: { pillar?: string; focusMode?: string; max?: number }) => {
    const searchParams = new URLSearchParams();
    if (params?.pillar) searchParams.set('pillar', params.pillar);
    if (params?.focusMode) searchParams.set('focusMode', params.focusMode);
    if (params?.max) searchParams.set('max', String(params.max));
    const query = searchParams.toString();
    return fetchJson<{ data: OrgDeckCard[] }>(`/org/recommendations${query ? `?${query}` : ''}`);
  },

  // ─────────────────────────────────────────────────────────────────
  // Org-altitude upgrade brief endpoints (no teamId)
  // ─────────────────────────────────────────────────────────────────

  /** Get org-scoped upgrade brief for drawer */
  getUpgradeBrief: (recommendationKey: string, params?: { type?: RecommendationType }) => {
    const searchParams = new URLSearchParams();
    if (params?.type) searchParams.set('type', params.type);
    const query = searchParams.toString();
    return fetchJson<UpgradeBrief>(
      `/org/upgrades/${encodeURIComponent(recommendationKey)}/brief${query ? `?${query}` : ''}`
    );
  },

  /** Get org-scoped affected services for upgrade (paginated) */
  getUpgradeServices: (
    recommendationKey: string,
    params?: { limit?: number; offset?: number; q?: string; type?: RecommendationType }
  ) => {
    const searchParams = new URLSearchParams();
    if (params?.limit != null) searchParams.set('limit', String(params.limit));
    if (params?.offset != null) searchParams.set('offset', String(params.offset));
    if (params?.q != null && params.q.trim()) searchParams.set('q', params.q.trim());
    if (params?.type) searchParams.set('type', params.type);
    const query = searchParams.toString();
    return fetchJson<UpgradeServicesResponse>(
      `/org/upgrades/${encodeURIComponent(recommendationKey)}/services${query ? `?${query}` : ''}`
    );
  },

  /** Get org-scoped vitality brief */
  getVitalityBrief: (state: 'degrading' | 'down') => {
    return fetchJson<VitalityBrief>(`/org/vitality/${state}/brief`);
  },

  /** Get org-scoped closest wins brief (services 1 step from FLIGHT_READY) */
  getClosestWins: (params?: { limit?: number; offset?: number; q?: string }) => {
    const searchParams = new URLSearchParams();
    if (params?.limit != null) searchParams.set('limit', String(params.limit));
    if (params?.offset != null) searchParams.set('offset', String(params.offset));
    if (params?.q != null && params.q.trim()) searchParams.set('q', params.q.trim());
    const query = searchParams.toString();
    return fetchJson<ClosestWinsResponse>(
      `/org/closest-wins${query ? `?${query}` : ''}`
    );
  },

  // ─────────────────────────────────────────────────────────────────
  // Spotlight endpoints (org-level focus overlay)
  // ─────────────────────────────────────────────────────────────────

  /** Get enriched active spotlight card data for Mission Map */
  getActiveSpotlight: () =>
    fetchJson<{ spotlight: SpotlightCardSummary | null }>('/org/spotlight/active'),

  /** Get spotlight brief for Focus Area Drawer */
  getSpotlightBrief: (id: string) =>
    fetchJson<SpotlightBrief>(`/org/spotlight/${encodeURIComponent(id)}/brief`),

  /** Get services affected by spotlight scope */
  getSpotlightServices: (id: string, params?: { limit?: number; offset?: number; q?: string }) => {
    const searchParams = new URLSearchParams();
    if (params?.limit != null) searchParams.set('limit', String(params.limit));
    if (params?.offset != null) searchParams.set('offset', String(params.offset));
    if (params?.q != null && params.q.trim()) searchParams.set('q', params.q.trim());
    const query = searchParams.toString();
    return fetchJson<SpotlightServicesResponse>(
      `/org/spotlight/${encodeURIComponent(id)}/services${query ? `?${query}` : ''}`
    );
  },

  // ─────────────────────────────────────────────────────────────────
  // Org-level evidence
  // ─────────────────────────────────────────────────────────────────

  /** Get org-level evidence (spotlight-scoped) */
  getEvidence: (params: { targetType: 'rule' | 'protocol'; targetId: string }) => {
    const searchParams = new URLSearchParams();
    searchParams.set('targetType', params.targetType);
    searchParams.set('targetId', params.targetId);
    return fetchJson<OrgLevelEvidenceResponse>(`/org/evidence?${searchParams.toString()}`);
  },
};

/** Focus mode definition from backend */
export interface FocusModeDefinition {
  id: string;
  label: string;
  description: string;
}

/** Vocabulary entry from backend */
export interface VocabularyEntry {
  id: string;
  label: string;
  description: string;
}

/** Topic vocabulary entry (coaching topics) */
export interface TopicVocabularyEntry {
  id: string;
  label: string;
  description: string;
  shortDescription: string;
}

/** Full vocabulary response from backend */
export interface VocabularyResponse {
  checkStatuses: VocabularyEntry[];
  upgradeTypes: VocabularyEntry[];
  readinessStates: VocabularyEntry[];
  circuitStates: VocabularyEntry[];
  coreStates: VocabularyEntry[];
  protocolStates: VocabularyEntry[];
  badgeTypes: VocabularyEntry[];
  impactLevels: VocabularyEntry[];
  effortLevels: VocabularyEntry[];
  coachingTopics: TopicVocabularyEntry[];
  evidenceConclusionStates: VocabularyEntry[];
  signalLabels: Array<{ contextKey: string; label: string }>;
}

export const configApi = {
  getPillars: () => fetchJson<{ data: PillarConfig[] }>('/config/pillars'),

  /** Extended protocol definitions for Flight Manual */
  getRulepacks: () => fetchJson<{ data: ProtocolDefinition[] }>('/config/rulepacks'),

  /** Get focus mode definitions (labels + descriptions from YAML) */
  getFocusModes: () => fetchJson<{ data: FocusModeDefinition[] }>('/config/focus-modes'),

  /** Get domain vocabulary for filter dropdowns and tooltips */
  getVocabulary: () => fetchJson<VocabularyResponse>('/config/vocabulary'),
};

/** Org-level evidence (no serviceId) for Evidence Drawer from Mission Map */
export interface OrgLevelEvidenceResponse {
  target: { type: string; id: string; title?: string };
  conclusion: { state: string; stateLabel: string; stateDescription: string; summary: string };
  coverage: { evaluatedPct: number; lastEvaluatedAt: string; label: string; description: string };
  signals: unknown[];
  versions: { protocolVersion?: string };
  implication?: string;
  remediation?: string;
  impact?: 'LOW' | 'MEDIUM' | 'HIGH';
  effort?: 'SMALL' | 'MODERATE' | 'SIGNIFICANT';
  orgLevel?: {
    failingServicesCount: number;
    sampleServices: Array<{ serviceId: string; serviceName: string; flightDeckUrl: string }>;
  };
}

// Re-export shared types for convenience
export type {
  EvaluationSnapshot,
  UpgradeRecommendation,
  FocusMode,
  TeamReadinessEntry,
  MissionMapSummary,
  ReadinessStatus,
  RiskDistribution,
  ReadinessDistribution,
  OrgVitality,
  SpotlightDecoration,
  // V2: Team Console types
  TeamHuddle,
  TeamServiceRow,
  TeamVitality,
  ServiceSegment,
  ServiceSortColumn,
  SortDirection,
  ActiveCircuit,
  DegradingCircuit,
  DownCircuit,
  MomentumTrend,
  ClosestWinsResponse,
  ClosestWinService,
  ClosestWinBlockingItem,
  ClosestWinsCoaching,
  ClosestWinsCommonBlocker,
  ClosestWinsReadinessImpact,
  // Flight Deck types
  ServiceDeck,
  ServiceCockpit,
  NextBestUpgrade,
  FlightReadiness,
  ProtocolFilter,
  ProtocolSort,
  ProtocolSummary,
  ProtocolDetail,
  ProtocolRule,
  Core,
  Circuit,
  ReadinessState,
  ProtocolState,
  CircuitState,
  EvidencePayload,
  EvidenceTarget,
  EvidenceOptions,
  ServiceDeckOptions,
} from '@ground-control/shared';

