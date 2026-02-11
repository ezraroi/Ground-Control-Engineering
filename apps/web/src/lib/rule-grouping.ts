// apps/web/src/lib/rule-grouping.ts
// Hybrid rule grouping utility for ProtocolDetail
//
// Groups rules into three categories:
// 1. Blockers: rules where isBaselineCritical === true (backend-computed)
// 2. Vitality: rules from CIRCUIT rulepack (achievementType derived from check windowType)
// 3. Optimization: everything else

import type { ProtocolRule, AchievementType } from '@ground-control/shared';

export interface GroupedRules {
  blockers: ProtocolRule[];
  vitality: ProtocolRule[];
  optimization: ProtocolRule[];
}

/**
 * Group rules using hybrid logic:
 * - Blockers: rules where isBaselineCritical === true (backend-computed)
 * - Vitality: rules from CIRCUIT rulepack (achievementType is derived from check windowType)
 * - Optimization: everything else that's NOT passing
 *
 * Note: Passing rules (state === 'pass') are excluded from all groups.
 * They are handled separately in ProtocolDetail as "Passing checks".
 *
 * Blockers take priority over vitality classification.
 *
 * achievementType is derived from check windowType:
 * - STATIC window -> CORE (permanent badges)
 * - ROLLING window -> CIRCUIT (must maintain)
 */
export function groupRules(
  rules: ProtocolRule[],
  achievementType?: AchievementType
): GroupedRules {
  const blockers: ProtocolRule[] = [];
  const vitality: ProtocolRule[] = [];
  const optimization: ProtocolRule[] = [];

  for (const rule of rules) {
    // Skip passing rules - they are shown separately in "Passing checks"
    if (rule.state === 'pass') {
      continue;
    }

    // Skip missing_signal rules - they are shown separately in "Telemetry missing"
    if (rule.state === 'missing_signal') {
      continue;
    }

    // Blockers: backend says this rule blocks baseline
    if (rule.isBaselineCritical) {
      blockers.push(rule);
      continue;
    }

    // Vitality: rulepack is CIRCUIT (derived from check windowType)
    if (achievementType === 'CIRCUIT') {
      vitality.push(rule);
      continue;
    }

    // Everything else: optimization (improvements)
    optimization.push(rule);
  }

  return { blockers, vitality, optimization };
}
