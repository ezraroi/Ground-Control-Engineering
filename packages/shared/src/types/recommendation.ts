// packages/shared/src/types/recommendation.ts
// Upgrade recommendation types

import type { ImpactLevel, EffortLevel } from './check.js';

/**
 * V3: Added PROTECT_VITALITY type for degrading Circuits
 */
export type UpgradeType = 
  | 'UNBLOCK_TELEMETRY' 
  | 'REACH_BASELINE' 
  | 'PROTECT_VITALITY'  // V3: For degrading/down Circuits
  | 'REDUCE_FRICTION' 
  | 'OPTIMIZE';

/**
 * V2: Focus modes for filtering/reordering recommendations
 */
export type FocusMode = 
  | 'REDUCE_FRICTION'  // Prioritize effort-saving improvements
  | 'SHIP_FASTER'      // Prioritize deployment/CI related checks
  | 'BREAK_LESS'       // Prioritize stability-related checks
  | 'BASELINE_READY';  // Prioritize mastery blockers

/**
 * V3: Move kind for upgrade tracking
 */
export type MoveKind = 'telemetry' | 'baseline' | 'vitality' | 'friction' | 'optimize';

/**
 * V3: Move metadata describing what the upgrade accomplishes
 */
export interface UpgradeMove {
  kind: MoveKind;
  description: string;
  /** 1 if this completes the final baseline item for Go/No-Go */
  delta?: number;
}

/**
 * Spotlight decoration when recommendation matches active org focus
 * Backend-computed; frontend should render badge when this field exists
 */
export interface SpotlightDecoration {
  /** Spotlight identifier */
  id: string;
  /** Display title for badge tooltip */
  title: string;
  /** Kind of spotlight (future-proofing) */
  kind?: 'org_focus';
}

/**
 * Base upgrade recommendation - canonical type for all upgrade/recommendation data
 * Used by: TopBlocker, TopUpgrade, ClosestWin, team upgrades, org upgrades, service upgrades
 */
export interface UpgradeRecommendation {
  // Identity (REQUIRED for drawer routing)
  /** Upgrade type determines drawer behavior and UI styling */
  type: UpgradeType;
  /** Unique key for drawer routing - format: pillarId:rulepackId:ruleId */
  recommendationKey: string;

  // Display
  /** Human-readable title */
  title: string;
  /** Specific rule name for subtitle display (single-rule recommendations only) */
  upgradeTitle?: string;

  // Backend-owned vocabulary (following MomentumDataSchema pattern)
  /** Human-readable label for the upgrade type (e.g., "Reach Baseline") */
  typeLabel: string;
  /** Tooltip text explaining what this upgrade type means */
  typeDescription: string;

  // Coaching payload
  /** Action to take (how to fix) */
  action?: string;
  /** Why this matters (risk/cost of not fixing) */
  implication?: string;
  /** How to fix in practical terms */
  remediation?: string;

  // Prioritization
  /** Impact level for prioritization */
  impact?: ImpactLevel;
  /** Effort level for prioritization */
  effort?: EffortLevel;
  /** Numeric priority for sorting */
  priority?: number;

  // Lineage (for navigation and evidence)
  /** Pillar ID */
  pillarId?: string;
  /** Rulepack/protocol ID */
  rulepackId?: string;
  /** Rule ID */
  ruleId?: string;
  /** Check ID */
  checkId?: string;

  // Scope (context-dependent)
  /** Number of services affected (team/org context) */
  affectedServicesCount?: number;
  /** Evidence summary string */
  evidence?: string;

  // Tags & decoration
  /** Tags for filtering/categorization */
  tags?: string[];
  /** Spotlight decoration if recommendation matches active org focus (backend-computed) */
  spotlight?: SpotlightDecoration;
}

/**
 * V3: Enhanced candidate upgrade with explainability and scoring metadata
 */
export interface CandidateUpgrade extends UpgradeRecommendation {
  /** Computed leverage score (impact/effort * confidence * multipliers) */
  score: number;
  /** True if this is the only remaining blocker for pillar/protocol completion */
  isClosestWin: boolean;
  /** True if completing this makes pillar Go/No-Go → Flight Ready */
  completesGoNoGo: boolean;
  /** Move metadata describing what this upgrade accomplishes */
  moves: UpgradeMove;
  /** Human-readable explanations for why this upgrade was chosen */
  explainWhyChosen: string[];
  /** Confidence level based on telemetry coverage (0.3 - 1.0) */
  confidence: number;
}

/**
 * V3: Next Best Upgrade result with primary selection and alternatives
 */
export interface NextBestUpgradeResult {
  /** The highest-leverage upgrade, or null if no candidates */
  primary: CandidateUpgrade | null;
  /** 2-3 alternative upgrades after the primary */
  alternatives: CandidateUpgrade[];
  /** ISO timestamp when this result was computed */
  computedAtTs: string;
}
