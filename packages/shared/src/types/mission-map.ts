// packages/shared/src/types/mission-map.ts
// Mission Map types

import type { ReadinessStatus, RiskLevel } from './check.js';
import type { Celebration } from './flight-deck.js';
import type { MomentumData, MomentumTimeframe } from './team-console.js';
import type { UpgradeRecommendation } from './recommendation.js';

/** V2: Risk level distribution for a team */
export interface RiskDistribution {
  nominal: number;
  watchlist: number;
  hold: number;
}

/** Readiness distribution across services */
export interface ReadinessDistribution {
  flightReady: number;
  preFlight: number;
  telemetryMissing: number;
}

/** Team readiness entry for Mission Map */
export interface TeamReadinessEntry {
  teamId: string;
  teamName: string;
  pillarScores: Record<string, number>;
  pillarReadiness: Record<string, ReadinessStatus>;
  serviceCount: number;
  masteryCount: number;
  
  /** Total nominal Circuits for team */
  circuitCount: number;
  
  // V11: Curated coaching action per team (cross-service rulepack aggregation)
  /** Top upgrade recommendation for this team, or null if all passing */
  topUpgrade: UpgradeRecommendation | null;
  
  // V2: Risk distribution
  /** Risk level distribution across services */
  riskDistribution: RiskDistribution;
  
  // V2: Per-team readiness distribution (real counts)
  readinessDistribution: ReadinessDistribution;
  
  // V2: Coaching metrics per team
  closestWinsCount: number;
  coveragePct: number;
  
  // V3: Vitality detail (time-based state derivation)
  /** Number of circuits in DEGRADING state for this team */
  circuitsDegradingCount: number;
  /** Number of circuits in DOWN state for this team */
  circuitsDownCount: number;
  
  // V2: Momentum trajectory data
  momentum: MomentumData;
}

/**
 * V3: Org-wide vitality aggregation with time-based state derivation
 * 
 * Vitality represents current operational health (NOW), not trajectory over time.
 * For trajectory/trend information, see MomentumData.
 */
export interface OrgVitality {
  /** Total circuits in NOMINAL state across org */
  nominalCircuitsCount: number;
  /** Total circuits in DEGRADING state across org */
  degradingCircuitsCount: number;
  /** Total circuits in DOWN state across org */
  downCircuitsCount: number;
  /** Total circuit count across org */
  totalCircuitsCount: number;
  /** Percentage of services with all circuits NOMINAL (0-100) */
  nominalPct: number;
  /** True when 100% services have all circuits nominal */
  allNominal: boolean;
  /** Celebration data — tier-aware (crew_encouragement or earned_celebration) */
  celebration?: Celebration;
}

/** Backend-owned label + description + short description for a coaching topic */
export interface TopicVocabulary {
  label: string;
  description: string;
  shortDescription: string;
}

/** Mission Map summary (org-wide) */
export interface MissionMapSummary {
  masteryPct: number;
  totalServices: number;
  /** Number of services evaluated within the freshness window */
  totalEvaluated: number;
  totalTeams: number;
  
  // V2: Organization-wide achievement metrics
  /** Total Cores earned across org */
  totalCores: number;
  /** Total nominal Circuits across org */
  totalCircuits: number;
  
  // V2: Organization-wide risk distribution
  /** Risk level distribution across all services */
  riskDistribution: RiskDistribution;
  
  // V2: Real readiness distribution
  readinessDistribution: ReadinessDistribution;
  
  // V2: Coaching metrics
  closestWinsCount: number;
  coveragePct: number;
  lastEvalTs: string;
  
  // V2: Momentum trajectory data
  momentum: MomentumData;
  
  // V2: Vitality aggregation
  vitality: OrgVitality;

  // V10: Backend-owned coaching topic labels for stat cards
  coachingLabels: {
    signalCoverage: TopicVocabulary;
    closestWins: TopicVocabulary;
    nominalCircuits: TopicVocabulary;
  };
}

// Re-export types for frontend convenience
export type { MomentumTimeframe } from './team-console.js';
