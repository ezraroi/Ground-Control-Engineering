// apps/api/src/view-layer/baseline-gap-helpers.ts
// Pure helper functions for extracting baseline gap metadata
// Extracted for testability and reuse across aggregators

import type { ImpactLevel, EffortLevel } from '../domain/interfaces/rulepack.js';
import { CHECK_STATUS } from '../domain/schemas/enums.js';

/**
 * Check result with blocking status (subset of TruthCheckResult)
 */
export interface CheckWithBlockingStatus {
  ruleId: string;
  status: 'PASS' | 'NOT_MET' | 'WARN' | 'ERROR';
  blockingStatus?: 'EVALUABLE' | 'BLOCKED' | 'NEUTRAL';
  implication?: string;
  remediation?: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  tags?: string[];
}

/**
 * Rulepack config for fallback metadata (subset of RulepackConfig)
 */
export interface RulepackMetadataConfig {
  rationale?: string;
}

/**
 * Extracted metadata for baseline gap or broken circuit
 */
export interface BaselineGapMetadata {
  ruleId?: string;
  implication?: string;
  remediation?: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  tags?: string[];
}

/**
 * Extract metadata from checks with fallback logic:
 * 1. Look for FAIL check first (primary)
 * 2. Fall back to BLOCKED check when no FAIL check exists
 * 3. Use rulepack rationale as ultimate fallback for implication
 * 4. Use sensible defaults for impact/effort when not available
 * 
 * This function is pure and deterministic for testability.
 */
export function extractBaselineGapMetadata(
  checks: CheckWithBlockingStatus[] | undefined,
  rulepackConfig?: RulepackMetadataConfig,
): BaselineGapMetadata {
  // Look for NOT_MET check first, fall back to BLOCKED check
  const failingCheck = checks?.find(c => c.status === CHECK_STATUS.NOT_MET);
  const blockedCheck = checks?.find(c => c.blockingStatus === 'BLOCKED');
  const relevantCheck = failingCheck ?? blockedCheck;

  return {
    ruleId: relevantCheck?.ruleId,
    implication: relevantCheck?.implication ?? rulepackConfig?.rationale,
    remediation: relevantCheck?.remediation,
    impact: relevantCheck?.impact,
    effort: relevantCheck?.effort,
    tags: relevantCheck?.tags,
  };
}
