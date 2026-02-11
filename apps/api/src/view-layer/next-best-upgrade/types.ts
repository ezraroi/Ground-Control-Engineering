// apps/api/src/view-layer/next-best-upgrade/types.ts
// Shared types for the Next Best Upgrade algorithm

import type { UpgradeType, MoveKind, ImpactLevel, EffortLevel } from '@ground-control/shared';
import type { SpotlightConfig } from '../../config/spotlight-schemas.js';
import type { FocusModeConfig } from '../../config/focus-mode-schemas.js';
import type { ConfigResolver } from '../../config/config-resolver.js';
import type { RulepackConfig } from '../../domain/interfaces/rulepack.js';

/**
 * Readiness configuration interface for checking pillar requirements
 */
export interface ReadinessConfig {
  isRulepackRequiredForPillar(pillarId: string, rulepackId: string): boolean;
}

/**
 * Raw candidate before scoring
 * Note: impact and effort are REQUIRED (config validation ensures they exist)
 */
export interface RawCandidate {
  type: UpgradeType;
  title: string;
  action: string;
  pillarId: string;
  rulepackId: string;
  ruleId?: string;
  checkId?: string;
  evidence?: string;
  impact: ImpactLevel; // REQUIRED (config guaranteed)
  effort: EffortLevel; // REQUIRED (config guaranteed)
  tags?: string[];
  /** For UNBLOCK_TELEMETRY: the missing context key for key generation */
  missingContextKey?: string;
  
  // Candidate-specific metadata
  moveKind: MoveKind;
  moveDescription: string;
  isClosestWin: boolean;
  completesGoNoGo: boolean;
  blocksBaseline: boolean;
}

/**
 * Result of matching a candidate to a spotlight
 */
export interface SpotlightMatchResult {
  /** Whether the candidate matched the spotlight */
  matched: boolean;
  /** ID of the matching spotlight (if matched) */
  spotlightId?: string;
  /** Title of the matching spotlight (for explainability) */
  spotlightTitle?: string;
  /** Multiplier to apply (1.0 if no match) */
  multiplier: number;
}

/**
 * Scored candidate with leverage score, confidence, and spotlight match
 * spotlightMatch is computed once and passed through for explainability + tag decoration
 */
export interface ScoredCandidate extends RawCandidate {
  score: number;
  confidence: number;
  /** Spotlight match result (computed once, reused for explainability + tags) */
  spotlightMatch?: SpotlightMatchResult;
}

/**
 * Options for selecting next best upgrade
 */
export interface SelectOptions {
  /** Focus mode configuration from YAML (optional - no default behavior) */
  focusModeConfig?: FocusModeConfig;
  /** Maximum number of alternatives to return (default: 3) */
  maxAlternatives?: number;
  /** Active spotlight to apply scoring bias (null = no spotlight) */
  activeSpotlight?: SpotlightConfig | null;
  /** ConfigResolver for hydrating check config fields (required — no fallback) */
  configResolver: ConfigResolver;
  /** Rulepack configs for vitality threshold resolution */
  rulepacks: RulepackConfig[];
}

/**
 * Options for scoring candidates
 */
export interface ScoreOptions {
  /** Focus mode configuration from YAML (optional - no default behavior) */
  focusModeConfig?: FocusModeConfig;
  activeSpotlight?: SpotlightConfig | null;
  /** Rulepack configs for vitality threshold resolution (required for damper computation) */
  rulepacks: RulepackConfig[];
}

/**
 * Options for generating candidates
 */
export interface GenerateCandidatesOptions {
  configResolver: ConfigResolver;
  rulepacks: RulepackConfig[];
}
