// packages/shared/src/types/team-console.ts
// V3 Squad Console types for team-level views

import type { ReadinessStatus } from './check.js';
import type { Celebration } from './flight-deck.js';
import type { ReadinessDistribution, TopicVocabulary } from './mission-map.js';
import type { UpgradeRecommendation } from './recommendation.js';

/**
 * Timeframe for momentum data
 */
export type MomentumTimeframe = '7d' | '30d' | '90d';

/**
 * Momentum trend direction
 * Simple indicator of whether trajectory is improving, declining, or stable
 */
export type MomentumTrend = 'up' | 'down' | 'flat';

/**
 * Momentum data structure
 * Hybrid model: Core bursts (one-time) + Circuit daily accrual
 * Used across all views: Mission Map, Team Console, Flight Deck
 * 
 * Altitude-aware fields (optional):
 * - Team view: deltaPerService, serviceCount
 * - Org view: gainingFleetPct, gainingServiceCount
 */
export interface MomentumData {
  /** Timeframe for the trajectory data */
  timeframe: MomentumTimeframe;
  /** Daily momentum values (not cumulative) */
  series: number[];
  /** Sum of momentum over the window */
  delta: number;
  /** Trend direction: up/down/flat */
  trend: MomentumTrend;
  /** Current daily rate (latest day's momentum) */
  dailyRate: number;

  // ── Display labels (backend-computed, altitude-aware) ──────────
  /** Primary display text — direction word at all altitudes (P-M4: direction over magnitude) */
  headlineLabel: string;
  /** Secondary context line (timeframe + trend arrow) */
  subtextLabel: string;
  /** Human-readable explanation of what drives this momentum (P-M3 inspectability) */
  tooltipText: string;
  /** Human-readable one-word direction (P-M8: shape-first, inspectable via tooltip) */
  directionLabel: string;
  
  // ── Raw altitude-aware fields (optional, for data consumers) ───
  /** Team view: delta normalized by service count */
  deltaPerService?: number;
  /** Team/Org view: number of services in the calculation */
  serviceCount?: number;
  /** Org view: percentage of services gaining momentum (delta > 0) */
  gainingFleetPct?: number;
  /** Org view: count of services gaining momentum (delta > 0) */
  gainingServiceCount?: number;
}

/**
 * Per-pillar readiness data for the team's service fleet.
 * Backend-owned: includes pillar metadata so the frontend renders without config lookups.
 */
export interface PillarReadinessData {
  /** Per-pillar service readiness distributions */
  distributions: Record<string, ReadinessDistribution>;
  /** Ordered pillar IDs (determines display order) */
  pillarOrder: string[];
  /** Pillar display names keyed by pillar ID */
  pillarNames: Record<string, string>;
  /** Pillar descriptions keyed by pillar ID (for tooltips) */
  pillarDescriptions: Record<string, string>;
  /** Total services included in the distributions */
  totalServices: number;
}

/**
 * Team Huddle data - orientation panel at top of Squad Console
 * Shows readiness spine, pillar readiness, closest wins, coverage, top blocker, trajectory
 */
export interface TeamHuddle {
  teamId: string;
  teamName: string;
  /** Readiness distribution across services */
  readinessDistribution: ReadinessDistribution;
  /** Total number of services in the team */
  totalServices: number;
  /** Number of services exactly 1 step away from FLIGHT_READY */
  closestWinsCount: number;
  /** Percentage of services with telemetry (0-100) */
  coveragePct: number;
  /** ISO timestamp of most recent evaluation */
  lastEvaluatedAt: string;
  /** Top blocker affecting the most services, or null if none - uses unified UpgradeRecommendation */
  topBlocker: UpgradeRecommendation | null;
  /** Momentum trajectory data */
  momentum: MomentumData;
  /** Per-pillar readiness distributions with pillar metadata */
  pillarReadiness: PillarReadinessData;

  /** Backend-owned coaching topic labels for stat cards */
  coachingLabels: {
    signalCoverage: TopicVocabulary;
    closestWins: TopicVocabulary;
    nominalCircuits: TopicVocabulary;
  };
}

/**
 * Team service row - enriched service data for the services table
 */
export interface TeamServiceRow {
  /** Service identifier */
  serviceId: string;
  /** Service display name */
  serviceName: string;
  /** Overall readiness status */
  readinessStatus: ReadinessStatus;
  /** Whether service has telemetry connected */
  hasTelemetry: boolean;
  /** Merged coaching action: closestWin (priority) or topUpgrade fallback */
  nextStep: UpgradeRecommendation | null;
  /** Total Cores earned */
  coreCount: number;
  /** Total nominal Circuits */
  circuitCount: number;
  /** Circuits needing attention (degrading or down) */
  attentionCircuitCount: number;
  /** Momentum trajectory data */
  momentum: MomentumData;
}

/**
 * Nominal circuit information
 */
export interface ActiveCircuit {
  /** Unique identifier */
  id: string;
  /** Human-readable title */
  title: string;
  /** ISO timestamp when earned */
  earnedAt: string;
  /** Source rulepack ID */
  rulepackId?: string;
}

/**
 * Degrading circuit information
 */
export interface DegradingCircuit {
  /** Unique identifier */
  id: string;
  /** Human-readable title */
  title: string;
  /** ISO timestamp when it will expire */
  expiresAt: string;
  /** Percentage remaining (0-100) */
  pctRemaining: number;
  /** Source rulepack ID */
  rulepackId?: string;
  /** Service ID where this circuit is degrading */
  serviceId: string;
  /** Human-readable service name */
  serviceName: string;
}

/**
 * Down circuit information
 */
export interface DownCircuit {
  /** Unique identifier */
  id: string;
  /** Human-readable title */
  title: string;
  /** ISO timestamp when lost */
  lostAt: string;
  /** Source rulepack ID */
  rulepackId?: string;
  /** Service ID where this circuit went down */
  serviceId?: string;
}

// TeamVitalityCelebration removed — replaced by shared Celebration type from flight-deck.ts

/**
 * Team vitality data - V3 Circuits view
 * Positive lead with counts, max 3 degrading circuits for attention
 */
export interface TeamVitality {
  /** Number of services where ALL circuits are NOMINAL */
  servicesFullyNominalCount: number;
  /** Total services with at least one circuit */
  totalServicesWithCircuits: number;
  /** Total degrading circuits count */
  degradingCount: number;
  /** Total down circuits count */
  downCount: number;
  /** Top 3 degrading circuits sorted by expiresAt ASC (soonest first) */
  degradingCircuits: DegradingCircuit[];
  /** True when all services are fully nominal */
  allNominal: boolean;
  /** Celebration data — tier-aware (crew_encouragement or earned_celebration) */
  celebration?: Celebration;
}

/**
 * Segment filter for services table
 */
export type ServiceSegment = 'all' | 'flight_ready' | 'preflight' | 'telemetry_missing';

/**
 * Sort column for services table
 */
export type ServiceSortColumn = 'name' | 'nextStep';

/**
 * Sort direction
 */
export type SortDirection = 'asc' | 'desc';

// ─────────────────────────────────────────────────────────────────
// Closest Wins Drawer types
// ─────────────────────────────────────────────────────────────────

/**
 * Blocking item for closest win service
 * Represents the single rulepack/rule that blocks the service from FLIGHT_READY
 */
export interface ClosestWinBlockingItem {
  rulepackId: string;
  rulepackName: string;
  ruleId?: string;
  ruleName?: string;
  /** Pillar this rulepack belongs to */
  pillarId: string;
  pillarName: string;
  /** Coaching context from rule config (hydrated at view-time) */
  impact?: 'LOW' | 'MEDIUM' | 'HIGH';
  effort?: 'SMALL' | 'MODERATE' | 'SIGNIFICANT';
  implication?: string;
}

/**
 * Service in the closest wins list
 * A service that is exactly 1 step away from FLIGHT_READY
 */
export interface ClosestWinService {
  serviceId: string;
  serviceName: string;
  teamId: string;
  teamName: string;
  blockingItem: ClosestWinBlockingItem;
  /** Progress framing: how many baselines are already met vs required */
  progress: {
    baselinesMetCount: number;
    baselinesRequiredCount: number;
  };
}

/**
 * Backend-owned coaching text for the closest wins drawer
 * Context-specific, computed from team state — not a generic vocabulary repeat
 */
export interface ClosestWinsCoaching {
  /** Impact headline (e.g., "Completing these moves your team from 60% to 85% Flight Ready") */
  headline: string;
  /** Team-specific coaching guidance */
  guidance: string;
}

/**
 * Common blocking pattern detected across closest-win services
 */
export interface ClosestWinsCommonBlocker {
  rulepackId: string;
  rulepackName: string;
  /** Number of closest-win services blocked by this rulepack */
  servicesCount: number;
}

/**
 * Projected readiness impact if all closest wins are completed
 */
export interface ClosestWinsReadinessImpact {
  currentFlightReadyCount: number;
  currentFlightReadyPct: number;
  projectedFlightReadyCount: number;
  projectedFlightReadyPct: number;
  totalServices: number;
}

/**
 * Response for closest wins endpoint
 */
export interface ClosestWinsResponse {
  count: number;
  services: ClosestWinService[];
  pagination: {
    total: number;
    offset: number;
    limit: number;
  };
  /** Backend-owned coaching text (context-specific, not generic vocabulary) */
  coaching: ClosestWinsCoaching;
  /** Projected readiness impact of completing all closest wins */
  readinessImpact: ClosestWinsReadinessImpact;
  /** Top blocking patterns across closest-win services */
  commonBlockers: ClosestWinsCommonBlocker[];
  /** ISO timestamp of most recent evaluation */
  lastEvaluatedAt: string;
}
