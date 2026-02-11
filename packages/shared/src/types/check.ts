// packages/shared/src/types/check.ts
// Check-related types

export type CheckStatus = 'PASS' | 'NOT_MET' | 'WARN' | 'ERROR';
export type ErrorKind = 'COLLECTOR_FAILED' | 'NOT_APPLICABLE';
export type BadgeType = 'GATEKEEPER' | 'LADDER';
export type BadgeLevel = 'PASS' | 'NOT_MET' | 'BRONZE' | 'SILVER' | 'GOLD' | 'NOT_EVALUATED';
export type ReadinessStatus = 'FLIGHT_READY' | 'PRE_FLIGHT' | 'TELEMETRY_MISSING';
export type ImpactLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type EffortLevel = 'SMALL' | 'MODERATE' | 'SIGNIFICANT';

/**
 * Blocking status - determines how the check affects evaluation and readiness
 * - EVALUABLE: Check ran successfully (PASS/FAIL/WARN), can be evaluated
 * - BLOCKED: COLLECTOR_FAILED - telemetry missing, blocks readiness
 * - NEUTRAL: NOT_APPLICABLE - excluded from evaluation, never blocks
 */
export type BlockingStatus = 'EVALUABLE' | 'BLOCKED' | 'NEUTRAL';

/**
 * V2: Achievement type (Core/Circuit model)
 * - CORE: Permanent achievement (foundation)
 * - CIRCUIT: Temporary, windowed achievement (vitality)
 */
export type AchievementType = 'CORE' | 'CIRCUIT';

/**
 * V2: Risk level for service/team
 * - NOMINAL: Default healthy state
 * - WATCHLIST: Needs attention (medium urgency)
 * - HOLD: Requires immediate action (high urgency)
 */
export type RiskLevel = 'NOMINAL' | 'WATCHLIST' | 'HOLD';

// ─────────────────────────────────────────────────────────────────
// Evidence V2 - Extended evidence for check results
// ─────────────────────────────────────────────────────────────────

/**
 * A link to an external resource for evidence verification
 * Check authors provide the best verification paths (pipelines, dashboards, repo files, docs)
 */
export interface EvidenceLink {
  /** Human-readable link title */
  title: string;
  /** URL to the resource */
  url: string;
  /** Freeform link type (e.g., 'gitlab', 'datadog', 'docs', 'repo') */
  kind?: string;
  /** Optional note explaining the link's relevance */
  note?: string;
}

/**
 * Extended evidence attached to a check result
 * 
 * This enables the Evidence Drawer's "raw facts + versioning + links" requirements
 * while keeping the system OCP-compliant (check authors own evidence content).
 */
export interface CheckEvidence {
  /** Links to external resources for verification (pipelines, dashboards, docs) */
  links?: EvidenceLink[];
  /** Check-owned debug/provenance object (query details, sampled IDs, window bounds) */
  raw?: Record<string, unknown>;
  /** Optional version marker for evidence structure evolution */
  version?: string;
}
