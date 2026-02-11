// apps/api/src/view-layer/recommendation-dedup.ts
// Pure functions for recommendation deduplication logic

export interface RuleIdentifier {
  pillarId: string;
  rulepackId: string;
  ruleId?: string;
}

/**
 * Build a consistent rule key for deduplication.
 * Format: pillarId:rulepackId:ruleId (or _none if ruleId is undefined)
 */
export function buildRuleKey(rule: RuleIdentifier): string {
  return `${rule.pillarId}:${rule.rulepackId}:${rule.ruleId ?? '_none'}`;
}

/**
 * Build a telemetry key for UNBLOCK_TELEMETRY recommendations.
 * Format: telemetry:<missingContextKey>
 * Used to deduplicate telemetry recommendations so that multiple rulepacks
 * blocking on the same signal produce one recommendation.
 */
export function buildTelemetryKey(missingContextKey: string | undefined): string {
  return `telemetry:${missingContextKey ?? 'unknown'}`;
}

/**
 * Build a consistent title for UNBLOCK_TELEMETRY recommendations.
 * Single source of truth for telemetry title format.
 *
 * Title Contract: All UNBLOCK_TELEMETRY recommendations must use this format
 * to ensure consistency between list views and drawer content.
 */
export function buildTelemetryTitle(missingContextKey: string | undefined): string {
  return `Connect telemetry: ${missingContextKey ?? 'unknown'}`;
}

// ─────────────────────────────────────────────────────────────────
// Recommendation Key Builder (API Routing)
// ─────────────────────────────────────────────────────────────────

export type RecommendationType =
  | 'UNBLOCK_TELEMETRY'
  | 'REACH_BASELINE'
  | 'PROTECT_VITALITY'
  | 'REDUCE_FRICTION'
  | 'OPTIMIZE';

export interface RecommendationKeyIdentifiers {
  rulepackId: string;
  ruleId?: string;
  missingContextKey?: string;
}

/**
 * Build a recommendation key for API routing.
 * Single source of truth for key format.
 * Must match parseRecommendationKey in readiness-aggregator.ts
 *
 * Key Format Contract:
 * - UNBLOCK_TELEMETRY: telemetry:<missingContextKey>
 * - REACH_BASELINE: reach_baseline:<rulepackId>
 * - PROTECT_VITALITY: protect_vitality:<rulepackId>
 * - REDUCE_FRICTION: reduce_friction:<rulepackId>:<ruleId>
 * - OPTIMIZE: optimize:<rulepackId>:<ruleId>
 */
export function buildRecommendationKey(
  type: RecommendationType,
  identifiers: RecommendationKeyIdentifiers,
): string {
  switch (type) {
    case 'UNBLOCK_TELEMETRY':
      return buildTelemetryKey(identifiers.missingContextKey);
    case 'REACH_BASELINE':
      return `reach_baseline:${identifiers.rulepackId}`;
    case 'PROTECT_VITALITY':
      return `protect_vitality:${identifiers.rulepackId}`;
    case 'REDUCE_FRICTION':
      return `reduce_friction:${identifiers.rulepackId}:${identifiers.ruleId ?? 'unknown'}`;
    case 'OPTIMIZE':
      return `optimize:${identifiers.rulepackId}:${identifiers.ruleId ?? 'unknown'}`;
  }
}

/**
 * Build a Set of rule keys from higher-priority issues.
 * Used to exclude rules that already appear in a higher-priority category.
 */
export function buildExclusionSet(issues: RuleIdentifier[]): Set<string> {
  const keys = new Set<string>();
  for (const issue of issues) {
    if (issue.ruleId) {
      keys.add(buildRuleKey(issue));
    }
  }
  return keys;
}

/**
 * Check if a rule should be excluded because it exists in a higher-priority category.
 * Rules without ruleId cannot be deduped (returns false).
 */
export function shouldExclude(rule: RuleIdentifier, exclusionSet: Set<string>): boolean {
  if (!rule.ruleId) return false;
  return exclusionSet.has(buildRuleKey(rule));
}
