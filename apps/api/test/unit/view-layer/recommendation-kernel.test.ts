// apps/api/test/unit/view-layer/recommendation-kernel.test.ts
// Unit tests for the Recommendation Kernel — shared predicates and canonical priority

import { describe, it, expect } from 'vitest';
import {
  CANONICAL_PRIORITY,
  needsVitalityProtection,
  isHighImpactLowEffort,
  isBaselineGapCandidate,
  classifyRulepack,
  applyFocusModeBoost,
  applyTypeDiversityCap,
} from '../../../src/view-layer/recommendation-kernel.js';
import type { RulepackResult } from '../../../src/domain/interfaces/snapshot.js';
import type { UpgradeRecommendation, UpgradeType, FocusMode } from '@ground-control/shared';

// ═══════════════════════════════════════════════════════════════════════════════
// TEST HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

function createRulepackResult(overrides: {
  achievementType?: 'CORE' | 'CIRCUIT';
  baselineMet?: boolean;
  lastPassedAt?: string;
}): RulepackResult {
  return {
    rulepackId: 'test_rulepack',
    pillarId: 'test_pillar',
    badge: {
      rulepackId: 'test_rulepack',
      pillarId: 'test_pillar',
      badgeType: 'LADDER',
      badgeLevel: 'GOLD',
      achievementType: overrides.achievementType ?? 'CIRCUIT',
      baselineMet: overrides.baselineMet ?? true,
      baselineRequired: 'PASS',
      lastPassedAt: overrides.lastPassedAt,
    },
    checks: [],
  };
}

function createRecommendation(
  type: UpgradeType,
  overrides: Partial<UpgradeRecommendation> = {},
): UpgradeRecommendation {
  return {
    type,
    typeLabel: type,
    typeDescription: '',
    title: `Test ${type}`,
    action: 'Test action',
    priority: CANONICAL_PRIORITY[type],
    pillarId: 'test_pillar',
    rulepackId: 'test_rulepack',
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// CANONICAL PRIORITY
// ═══════════════════════════════════════════════════════════════════════════════

describe('CANONICAL_PRIORITY', () => {
  it('contains all 5 recommendation types', () => {
    const expectedTypes: UpgradeType[] = [
      'PROTECT_VITALITY',
      'UNBLOCK_TELEMETRY',
      'REACH_BASELINE',
      'REDUCE_FRICTION',
      'OPTIMIZE',
    ];

    for (const type of expectedTypes) {
      expect(CANONICAL_PRIORITY[type]).toBeDefined();
    }
    expect(Object.keys(CANONICAL_PRIORITY)).toHaveLength(5);
  });

  it('PROTECT_VITALITY has highest priority', () => {
    const maxPriority = Math.max(...Object.values(CANONICAL_PRIORITY));
    expect(CANONICAL_PRIORITY.PROTECT_VITALITY).toBe(maxPriority);
  });

  it('preserves correct ordering: PV > UT > RB > RF > OPT', () => {
    expect(CANONICAL_PRIORITY.PROTECT_VITALITY).toBeGreaterThan(CANONICAL_PRIORITY.UNBLOCK_TELEMETRY);
    expect(CANONICAL_PRIORITY.UNBLOCK_TELEMETRY).toBeGreaterThan(CANONICAL_PRIORITY.REACH_BASELINE);
    expect(CANONICAL_PRIORITY.REACH_BASELINE).toBeGreaterThan(CANONICAL_PRIORITY.REDUCE_FRICTION);
    expect(CANONICAL_PRIORITY.REDUCE_FRICTION).toBeGreaterThan(CANONICAL_PRIORITY.OPTIMIZE);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// needsVitalityProtection
// ═══════════════════════════════════════════════════════════════════════════════

describe('needsVitalityProtection', () => {
  it('returns false for CORE achievement type', () => {
    const pack = createRulepackResult({ achievementType: 'CORE', baselineMet: false });
    expect(needsVitalityProtection(pack, undefined)).toBe(false);
  });

  it('returns false for CIRCUIT that passed recently (NOMINAL)', () => {
    const pack = createRulepackResult({
      achievementType: 'CIRCUIT',
      baselineMet: true,
      lastPassedAt: hoursAgo(1),
    });
    expect(needsVitalityProtection(pack, undefined)).toBe(false);
  });

  it('returns true for CIRCUIT that has been failing beyond degrading threshold', () => {
    // Default thresholds: degradingAfterHours=24, downAfterHours=72
    const pack = createRulepackResult({
      achievementType: 'CIRCUIT',
      baselineMet: false,
      lastPassedAt: hoursAgo(48), // 48h ago = DEGRADING
    });
    expect(needsVitalityProtection(pack, undefined)).toBe(true);
  });

  it('returns true for CIRCUIT that has been failing beyond down threshold', () => {
    const pack = createRulepackResult({
      achievementType: 'CIRCUIT',
      baselineMet: false,
      lastPassedAt: hoursAgo(100), // 100h ago = DOWN
    });
    expect(needsVitalityProtection(pack, undefined)).toBe(true);
  });

  it('returns true for CIRCUIT that never passed (no lastPassedAt, baselineMet=false)', () => {
    const pack = createRulepackResult({
      achievementType: 'CIRCUIT',
      baselineMet: false,
    });
    // Never passed means DOWN
    expect(needsVitalityProtection(pack, undefined)).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// isHighImpactLowEffort
// ═══════════════════════════════════════════════════════════════════════════════

describe('isHighImpactLowEffort', () => {
  it('returns true for HIGH impact + SMALL effort', () => {
    expect(isHighImpactLowEffort('HIGH', 'SMALL')).toBe(true);
  });

  it('returns true for HIGH impact + MODERATE effort', () => {
    expect(isHighImpactLowEffort('HIGH', 'MODERATE')).toBe(true);
  });

  it('returns true for MEDIUM impact + SMALL effort', () => {
    expect(isHighImpactLowEffort('MEDIUM', 'SMALL')).toBe(true);
  });

  it('returns true for MEDIUM impact + MODERATE effort', () => {
    expect(isHighImpactLowEffort('MEDIUM', 'MODERATE')).toBe(true);
  });

  it('returns false for LOW impact + SMALL effort', () => {
    expect(isHighImpactLowEffort('LOW', 'SMALL')).toBe(false);
  });

  it('returns false for HIGH impact + SIGNIFICANT effort', () => {
    expect(isHighImpactLowEffort('HIGH', 'SIGNIFICANT')).toBe(false);
  });

  it('returns false for undefined impact', () => {
    expect(isHighImpactLowEffort(undefined, 'SMALL')).toBe(false);
  });

  it('returns false for undefined effort', () => {
    expect(isHighImpactLowEffort('HIGH', undefined)).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// isBaselineGapCandidate
// ═══════════════════════════════════════════════════════════════════════════════

describe('isBaselineGapCandidate', () => {
  it('returns true for CORE rulepack with failing baseline', () => {
    const pack = createRulepackResult({
      achievementType: 'CORE',
      baselineMet: false,
    });
    expect(isBaselineGapCandidate(pack)).toBe(true);
  });

  it('returns false for CIRCUIT rulepack even with failing baseline', () => {
    const pack = createRulepackResult({
      achievementType: 'CIRCUIT',
      baselineMet: false,
    });
    expect(isBaselineGapCandidate(pack)).toBe(false);
  });

  it('returns false when baselineMet is true', () => {
    const pack = createRulepackResult({
      achievementType: 'CORE',
      baselineMet: true,
    });
    expect(isBaselineGapCandidate(pack)).toBe(false);
  });

  it('returns false when baselineRequired is undefined', () => {
    const pack = {
      rulepackId: 'test_rulepack',
      pillarId: 'test_pillar',
      badge: {
        rulepackId: 'test_rulepack',
        pillarId: 'test_pillar',
        badgeType: 'LADDER' as const,
        badgeLevel: 'NOT_MET' as const,
        achievementType: 'CORE' as const,
        baselineMet: false,
        // baselineRequired intentionally omitted
      },
      checks: [],
    };
    expect(isBaselineGapCandidate(pack)).toBe(false);
  });

  it('returns false when badgeLevel is NOT_EVALUATED', () => {
    const pack = {
      rulepackId: 'test_rulepack',
      pillarId: 'test_pillar',
      badge: {
        rulepackId: 'test_rulepack',
        pillarId: 'test_pillar',
        badgeType: 'LADDER' as const,
        badgeLevel: 'NOT_EVALUATED' as const,
        achievementType: 'CORE' as const,
        baselineMet: false,
        baselineRequired: 'PASS',
      },
      checks: [],
    };
    expect(isBaselineGapCandidate(pack)).toBe(false);
  });

  it('returns false when badge is undefined', () => {
    const pack = {
      rulepackId: 'test_rulepack',
      pillarId: 'test_pillar',
      checks: [],
    };
    expect(isBaselineGapCandidate(pack)).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// classifyRulepack
// ═══════════════════════════════════════════════════════════════════════════════

describe('classifyRulepack', () => {
  it('returns BASELINE for a CORE rulepack with failing baseline', () => {
    const pack = createRulepackResult({
      achievementType: 'CORE',
      baselineMet: false,
    });
    // Override badge to match baseline gap shape
    pack.badge!.badgeLevel = 'NOT_MET';
    pack.badge!.baselineRequired = 'PASS';

    expect(classifyRulepack(pack, undefined)).toBe('BASELINE');
  });

  it('returns VITALITY for a CIRCUIT with no lastPassedAt (DOWN)', () => {
    const pack = createRulepackResult({
      achievementType: 'CIRCUIT',
      baselineMet: false,
      lastPassedAt: undefined,
    });

    expect(classifyRulepack(pack, undefined)).toBe('VITALITY');
  });

  it('returns RULE_LEVEL for a CORE rulepack with met baseline', () => {
    const pack = createRulepackResult({
      achievementType: 'CORE',
      baselineMet: true,
    });

    expect(classifyRulepack(pack, undefined)).toBe('RULE_LEVEL');
  });

  it('returns VITALITY (not BASELINE) for a CIRCUIT with failing baseline and no lastPassedAt', () => {
    // CIRCUIT with baselineMet=false — should be VITALITY, not BASELINE.
    // isBaselineGapCandidate excludes CIRCUITs, so classifyRulepack falls through to vitality.
    const pack = createRulepackResult({
      achievementType: 'CIRCUIT',
      baselineMet: false,
      lastPassedAt: undefined,
    });
    pack.badge!.badgeLevel = 'NOT_MET';
    pack.badge!.baselineRequired = 'PASS';

    expect(classifyRulepack(pack, undefined)).toBe('VITALITY');
  });

  it('returns RULE_LEVEL for a healthy CIRCUIT (NOMINAL)', () => {
    const pack = createRulepackResult({
      achievementType: 'CIRCUIT',
      baselineMet: true,
      lastPassedAt: hoursAgo(1), // recently passing → NOMINAL
    });

    expect(classifyRulepack(pack, undefined)).toBe('RULE_LEVEL');
  });

  it('returns BASELINE before VITALITY when both could match (but cannot for CIRCUITs)', () => {
    // A CORE rulepack with failing baseline — always BASELINE, never checks vitality
    const pack = createRulepackResult({
      achievementType: 'CORE',
      baselineMet: false,
      lastPassedAt: undefined,
    });
    pack.badge!.badgeLevel = 'NOT_MET';
    pack.badge!.baselineRequired = 'PASS';

    expect(classifyRulepack(pack, undefined)).toBe('BASELINE');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// applyFocusModeBoost
// ═══════════════════════════════════════════════════════════════════════════════

describe('applyFocusModeBoost', () => {
  it('boosts UNBLOCK_TELEMETRY and REACH_BASELINE for BASELINE_READY mode', () => {
    const recs = [
      createRecommendation('UNBLOCK_TELEMETRY'),
      createRecommendation('REACH_BASELINE'),
      createRecommendation('REDUCE_FRICTION'),
    ];

    const boosted = applyFocusModeBoost(recs, 'BASELINE_READY');

    expect(boosted[0].priority).toBe(CANONICAL_PRIORITY.UNBLOCK_TELEMETRY + 50);
    expect(boosted[1].priority).toBe(CANONICAL_PRIORITY.REACH_BASELINE + 50);
    expect(boosted[2].priority).toBe(CANONICAL_PRIORITY.REDUCE_FRICTION); // No boost
  });

  it('boosts recommendations with matching tags for REDUCE_FRICTION mode', () => {
    const recs = [
      createRecommendation('OPTIMIZE', { tags: ['better-dx'] }),
      createRecommendation('OPTIMIZE', { tags: ['unrelated-tag'] }),
    ];

    const boosted = applyFocusModeBoost(recs, 'REDUCE_FRICTION');

    expect(boosted[0].priority).toBe(CANONICAL_PRIORITY.OPTIMIZE + 30);
    expect(boosted[1].priority).toBe(CANONICAL_PRIORITY.OPTIMIZE); // No boost
  });

  it('boosts recommendations with matching tags for SHIP_FASTER mode', () => {
    const recs = [
      createRecommendation('REDUCE_FRICTION', { tags: ['faster-delivery'] }),
    ];

    const boosted = applyFocusModeBoost(recs, 'SHIP_FASTER');
    expect(boosted[0].priority).toBe(CANONICAL_PRIORITY.REDUCE_FRICTION + 30);
  });

  it('boosts recommendations with matching tags for BREAK_LESS mode', () => {
    const recs = [
      createRecommendation('OPTIMIZE', { tags: ['safer-deploys'] }),
    ];

    const boosted = applyFocusModeBoost(recs, 'BREAK_LESS');
    expect(boosted[0].priority).toBe(CANONICAL_PRIORITY.OPTIMIZE + 30);
  });

  it('does not mutate original recommendations', () => {
    const original = createRecommendation('UNBLOCK_TELEMETRY');
    const originalPriority = original.priority;

    applyFocusModeBoost([original], 'BASELINE_READY');

    expect(original.priority).toBe(originalPriority);
  });

  it('preserves extended properties on recommendations', () => {
    const rec = { ...createRecommendation('REACH_BASELINE'), recommendationKey: 'reach_baseline:test' };
    const boosted = applyFocusModeBoost([rec], 'BASELINE_READY');

    expect(boosted[0].recommendationKey).toBe('reach_baseline:test');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// applyTypeDiversityCap
// ═══════════════════════════════════════════════════════════════════════════════

describe('applyTypeDiversityCap', () => {
  function makeItem(type: UpgradeType, id: number) {
    return { type, id, priority: CANONICAL_PRIORITY[type] };
  }

  it('returns empty array for empty input', () => {
    expect(applyTypeDiversityCap([], 6)).toEqual([]);
  });

  it('returns empty array when max is 0', () => {
    const items = [makeItem('PROTECT_VITALITY', 1)];
    expect(applyTypeDiversityCap(items, 0)).toEqual([]);
  });

  it('gives all slots to a single type when only one type has candidates', () => {
    const items = [
      makeItem('PROTECT_VITALITY', 1),
      makeItem('PROTECT_VITALITY', 2),
      makeItem('PROTECT_VITALITY', 3),
      makeItem('PROTECT_VITALITY', 4),
    ];

    const result = applyTypeDiversityCap(items, 6);

    // All 4 items returned (no artificial suppression), all same type
    expect(result).toHaveLength(4);
    expect(result.every(r => r.type === 'PROTECT_VITALITY')).toBe(true);
  });

  it('returns all candidates when all 5 types have 1 candidate each', () => {
    const items = [
      makeItem('PROTECT_VITALITY', 1),
      makeItem('UNBLOCK_TELEMETRY', 2),
      makeItem('REACH_BASELINE', 3),
      makeItem('REDUCE_FRICTION', 4),
      makeItem('OPTIMIZE', 5),
    ];

    const result = applyTypeDiversityCap(items, 6);

    expect(result).toHaveLength(5);
    const types = new Set(result.map(r => r.type));
    expect(types.size).toBe(5);
  });

  it('caps dominant type when 2 types compete (type A=10, type B=2, max=6)', () => {
    const items = [
      // Pre-sorted by priority: all PV first (priority 100), then RB (priority 80)
      ...Array.from({ length: 10 }, (_, i) => makeItem('PROTECT_VITALITY', i)),
      makeItem('REACH_BASELINE', 100),
      makeItem('REACH_BASELINE', 101),
    ];

    const result = applyTypeDiversityCap(items, 6);

    // maxPerType = ceil(6 / 2) = 3
    const pvCount = result.filter(r => r.type === 'PROTECT_VITALITY').length;
    const rbCount = result.filter(r => r.type === 'REACH_BASELINE').length;
    expect(pvCount).toBe(3);
    expect(rbCount).toBe(2);
    expect(result).toHaveLength(5);
  });

  it('distributes slots fairly across 3 competing types (max=6)', () => {
    const items = [
      ...Array.from({ length: 5 }, (_, i) => makeItem('PROTECT_VITALITY', i)),
      ...Array.from({ length: 5 }, (_, i) => makeItem('UNBLOCK_TELEMETRY', 10 + i)),
      ...Array.from({ length: 5 }, (_, i) => makeItem('REACH_BASELINE', 20 + i)),
    ];

    const result = applyTypeDiversityCap(items, 6);

    // maxPerType = ceil(6 / 3) = 2
    const pvCount = result.filter(r => r.type === 'PROTECT_VITALITY').length;
    const utCount = result.filter(r => r.type === 'UNBLOCK_TELEMETRY').length;
    const rbCount = result.filter(r => r.type === 'REACH_BASELINE').length;
    expect(pvCount).toBe(2);
    expect(utCount).toBe(2);
    expect(rbCount).toBe(2);
    expect(result).toHaveLength(6);
  });

  it('returns all candidates when max is larger than total candidates', () => {
    const items = [
      makeItem('PROTECT_VITALITY', 1),
      makeItem('REACH_BASELINE', 2),
    ];

    const result = applyTypeDiversityCap(items, 100);

    expect(result).toHaveLength(2);
  });

  it('preserves priority ordering within each type', () => {
    const items = [
      { type: 'PROTECT_VITALITY' as UpgradeType, id: 1, priority: 100, affectedServicesCount: 50 },
      { type: 'PROTECT_VITALITY' as UpgradeType, id: 2, priority: 100, affectedServicesCount: 30 },
      { type: 'PROTECT_VITALITY' as UpgradeType, id: 3, priority: 100, affectedServicesCount: 10 },
      { type: 'REACH_BASELINE' as UpgradeType, id: 4, priority: 80, affectedServicesCount: 90 },
    ];

    const result = applyTypeDiversityCap(items, 6);

    // PV items should appear in their original order (id 1, 2, 3)
    const pvItems = result.filter(r => r.type === 'PROTECT_VITALITY');
    expect(pvItems.map(r => r.id)).toEqual([1, 2, 3]);
  });

  it('preserves extended properties on generic items', () => {
    const items = [
      {
        type: 'PROTECT_VITALITY' as UpgradeType,
        recommendationKey: 'protect_vitality:ci_stability',
        affectedServicesCount: 76,
        priority: 100,
      },
    ];

    const result = applyTypeDiversityCap(items, 6);

    expect(result[0].recommendationKey).toBe('protect_vitality:ci_stability');
    expect(result[0].affectedServicesCount).toBe(76);
  });
});
