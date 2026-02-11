// apps/api/test/unit/enrichment/enricher-ladder.test.ts
// Unit tests for Enricher LADDER badge evaluation (score-based)

import { describe, it, expect, beforeEach } from 'vitest';
import { Enricher } from '../../../src/enrichment/enricher.js';
import type { RulepackConfig, BadgeLevel } from '../../../src/domain/interfaces/rulepack.js';
import type { TruthCheckResult } from '../../../src/domain/interfaces/snapshot.js';
import type { WindowType } from '../../../src/domain/interfaces/check.js';

// ============================================================
// Test Helpers
// ============================================================

function createLadderRulepack(overrides?: Partial<RulepackConfig>): RulepackConfig {
  return {
    id: 'safety_net',
    name: 'The Safety Net',
    pillarId: 'production_health',
    badge: {
      type: 'LADDER',
      baseline: 'GOLD',
      // Simple numeric thresholds (lower score = better)
      thresholds: {
        gold: 0,     // Zero crashes = GOLD
        silver: 2,   // ≤2 crashes = SILVER
        bronze: 5,   // ≤5 crashes = BRONZE
      },
    },
    rules: [
      { ruleId: 'runtime_stability_24h', checkId: 'runtime_stability' },
    ],
    ...overrides,
  };
}

// Default threshold for GATEKEEPER tests
const defaultThreshold = {
  field: 'exists',
  operator: 'equals' as const,
  value: true,
};

function createGatekeeperRulepack(): RulepackConfig {
  return {
    id: 'cloud_native',
    name: 'Cloud Native',
    pillarId: 'cloud_native',
    badge: { type: 'GATEKEEPER', baseline: 'PASS' },
    rules: [
      { ruleId: 'some_check', checkId: 'file_existence', threshold: defaultThreshold },
    ],
  };
}

/**
 * Derive tier from value using default ladder thresholds (gold=0, silver=2, bronze=5)
 * Mirrors the enricher's tier computation for test convenience
 */
function deriveTierFromValue(value: number): 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET' {
  if (value <= 0) return 'GOLD';
  if (value <= 2) return 'SILVER';
  if (value <= 5) return 'BRONZE';
  return 'NOT_MET';
}

/**
 * Create enriched check with value and tier
 * 
 * Enricher sets check.tier during enrichCheckResult (Step 3).
 * Badge evaluator reads check.tier for aggregation (Step 4).
 * Tests calling evaluateBadge directly must include tier.
 */
function createEnrichedCheckWithValue(
  value: number,
  status: 'PASS' | 'NOT_MET' | 'ERROR' = 'PASS',
  overrides?: Partial<TruthCheckResult>,
): TruthCheckResult {
  return {
    ruleId: 'runtime_stability_24h',
    checkId: 'runtime_stability',
    pillarId: 'production_health',
    rulepackId: 'safety_net',
    status,
    observedValue: {
      value,
      totalCrashes: value,
      maxCrashesPerPod: value > 0 ? 1 : 0,
      podsAffected: value > 0 ? 1 : 0,
      podsAffectedPct: 0.1,
      desiredReplicas: 100,
      window: '2024-01-15T00:00:00Z to 2024-01-16T00:00:00Z',
      breakdown: {
        restarts: value,
        oomKills: 0,
        crashLoops: 0,
      },
    },
    displayValue: value === 0 ? 'Zero crashes' : `${value} crash(es)`,
    message: value === 0 ? 'No crashes detected' : `${value} crash(es) detected`,
    blockingStatus: 'EVALUABLE',
    tier: deriveTierFromValue(value),
    ...overrides,
  };
}

function createErrorCheck(errorKind: 'COLLECTOR_FAILED' | 'NOT_APPLICABLE'): TruthCheckResult {
  return {
    ruleId: 'runtime_stability_24h',
    checkId: 'runtime_stability',
    pillarId: 'production_health',
    rulepackId: 'safety_net',
    status: 'ERROR',
    observedValue: null,
    displayValue: 'N/A',
    message: errorKind === 'COLLECTOR_FAILED' ? 'Datadog API error' : 'Not applicable',
    errorKind,
    missingContextKey: 'datadog',
    blockingStatus: errorKind === 'COLLECTOR_FAILED' ? 'BLOCKED' : 'NEUTRAL',
  };
}

// ============================================================
// LADDER Badge Evaluation Tests (Score-Based)
// ============================================================

describe('Enricher LADDER badge evaluation (score-based)', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  describe('score to tier mapping', () => {
    it('maps score 0 to GOLD tier (score <= gold threshold)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(0)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('GOLD');
      expect(result.badgeType).toBe('LADDER');
      expect(result.rationale).toContain('Gold achieved');
    });

    it('maps score 1 to SILVER tier (score <= silver threshold)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(1)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('SILVER');
    });

    it('maps score 2 to SILVER tier (exactly at silver threshold)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(2)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('SILVER');
    });

    it('maps score 3 to BRONZE tier (score <= bronze threshold)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(3)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('BRONZE');
    });

    it('maps score 5 to BRONZE tier (exactly at bronze threshold)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(5)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('BRONZE');
    });

    it('maps score > bronze to FAIL badge level', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(10)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      // FAIL is now a distinct badge level (unified model fix)
      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
    });
  });

  describe('baseline evaluation', () => {
    it('baselineMet is true when achieved tier meets required baseline (GOLD)', () => {
      const rulepack = createLadderRulepack(); // default baseline: GOLD
      const checks = [createEnrichedCheckWithValue(0)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(true);
      expect(result.baselineRequired).toBe('GOLD');
    });

    it('baselineMet is false when achieved tier is below required baseline', () => {
      const rulepack = createLadderRulepack(); // default baseline: GOLD
      const checks = [createEnrichedCheckWithValue(1)]; // SILVER

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(false);
    });

    it('baselineMet is true when achieved SILVER meets SILVER baseline', () => {
      const rulepack = createLadderRulepack({
        badge: { type: 'LADDER', baseline: 'SILVER', thresholds: { gold: 0, silver: 2, bronze: 5 } },
      });
      const checks = [createEnrichedCheckWithValue(1)]; // SILVER

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(true);
    });

    it('baselineMet is true when achieved GOLD exceeds BRONZE baseline', () => {
      const rulepack = createLadderRulepack({
        badge: { type: 'LADDER', baseline: 'BRONZE', thresholds: { gold: 0, silver: 2, bronze: 5 } },
      });
      const checks = [createEnrichedCheckWithValue(0)]; // GOLD

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(true);
    });

    it('baselineMet is false when score exceeds bronze threshold (FAIL)', () => {
      const rulepack = createLadderRulepack({
        badge: { type: 'LADDER', baseline: 'BRONZE', thresholds: { gold: 0, silver: 2, bronze: 5 } },
      });
      const checks = [createEnrichedCheckWithValue(10)]; // FAIL

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(false);
    });
  });

  describe('error handling', () => {
    it('returns NOT_EVALUATED when all checks are ERROR (COLLECTOR_FAILED)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createErrorCheck('COLLECTOR_FAILED')];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.baselineMet).toBe(false);
    });

    it('returns NOT_EVALUATED when all checks are ERROR (NOT_APPLICABLE)', () => {
      const rulepack = createLadderRulepack();
      const checks = [createErrorCheck('NOT_APPLICABLE')];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
    });

    it('returns NOT_EVALUATED when no check has tier set', () => {
      const rulepack = createLadderRulepack();
      const checks: TruthCheckResult[] = [{
        ruleId: 'other_check',
        checkId: 'other',
        pillarId: 'production_health',
        rulepackId: 'safety_net',
        status: 'PASS',
        observedValue: { someOtherField: true },
        displayValue: 'Some value',
        blockingStatus: 'EVALUABLE',
        // No tier — enricher didn't produce one
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rationale).toContain('No tier data');
    });
  });

  describe('rationale messages', () => {
    it('includes value and threshold for GOLD tier', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(0)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.rationale).toContain('Gold achieved');
      expect(result.rationale).toContain('0 ≤ 0');
    });

    it('includes value and next threshold for non-GOLD tier', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(1)]; // SILVER

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.rationale).toContain('Silver achieved');
      expect(result.rationale).toContain('Next: Gold');
    });

    it('indicates below all tiers for FAIL', () => {
      const rulepack = createLadderRulepack();
      const checks = [createEnrichedCheckWithValue(10)];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.rationale).toContain('Below all tiers');
    });
  });
});

// ============================================================
// LADDER Rule Status & Tier Propagation Tests
// ============================================================

describe('Enricher LADDER rule status and tier propagation', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  function createRawResult(value: number) {
    return {
      ruleId: 'runtime_stability_24h',
      checkId: 'runtime_stability',
      rulepackId: 'safety_net',
      pillarId: 'production_health',
      measurement: {
        observedValue: { value, totalCrashes: value },
        displayValue: `${value} crash(es)`,
      },
      windowType: 'ROLLING' as WindowType,
      ruleConfig: { ruleId: 'runtime_stability_24h', checkId: 'runtime_stability' },
    };
  }

  it('sets status=FAIL and tier=FAIL when value is below all tiers', () => {
    const rulepack = createLadderRulepack(); // bronze = 5
    const result = enricher.enrichRulepack(rulepack, [createRawResult(10)]);

    const check = result.checks[0];
    expect(check.status).toBe('NOT_MET');
    expect(check.tier).toBe('NOT_MET');
  });

  it('sets status=PASS and tier=BRONZE when value meets BRONZE', () => {
    const rulepack = createLadderRulepack(); // bronze = 5
    const result = enricher.enrichRulepack(rulepack, [createRawResult(5)]);

    const check = result.checks[0];
    expect(check.status).toBe('PASS');
    expect(check.tier).toBe('BRONZE');
  });

  it('sets status=PASS and tier=SILVER when value meets SILVER', () => {
    const rulepack = createLadderRulepack(); // silver = 2
    const result = enricher.enrichRulepack(rulepack, [createRawResult(1)]);

    const check = result.checks[0];
    expect(check.status).toBe('PASS');
    expect(check.tier).toBe('SILVER');
  });

  it('sets status=PASS and tier=GOLD when value meets GOLD', () => {
    const rulepack = createLadderRulepack(); // gold = 0
    const result = enricher.enrichRulepack(rulepack, [createRawResult(0)]);

    const check = result.checks[0];
    expect(check.status).toBe('PASS');
    expect(check.tier).toBe('GOLD');
  });

  it('does not set tier for GATEKEEPER rules', () => {
    const rulepack = createGatekeeperRulepack();
    const rawResults = [{
      ruleId: 'some_check',
      checkId: 'file_existence',
      rulepackId: 'cloud_native',
      pillarId: 'cloud_native',
      measurement: {
        observedValue: { exists: true },
        displayValue: 'File exists',
      },
      windowType: 'STATIC' as WindowType,
      ruleConfig: { ruleId: 'some_check', checkId: 'file_existence', threshold: defaultThreshold },
    }];

    const result = enricher.enrichRulepack(rulepack, rawResults);

    const check = result.checks[0];
    expect(check.tier).toBeUndefined();
  });
});

// ============================================================
// Rulepack Result Structure Tests
// ============================================================

describe('Enricher rulepack result structure', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  describe('badge facts only (no scoring)', () => {
    it('returns badge with correct badgeLevel for GOLD tier', () => {
      const rulepack = createLadderRulepack();
      const rawResults = [{
        ruleId: 'runtime_stability_24h',
        checkId: 'runtime_stability',
        rulepackId: 'safety_net',
        pillarId: 'production_health',
        measurement: {
          observedValue: { value: 0, totalCrashes: 0 },
          displayValue: 'Zero crashes',
        },
        windowType: 'ROLLING' as WindowType,
        ruleConfig: { ruleId: 'runtime_stability_24h', checkId: 'runtime_stability' },
      }];

      const result = enricher.enrichRulepack(rulepack, rawResults);

      expect(result.badge.badgeLevel).toBe('GOLD');
      expect(result.rulepackScore).toBeUndefined();
    });

    it('returns badge with correct badgeLevel for NOT_EVALUATED', () => {
      const rulepack = createLadderRulepack();
      const rawResults = [{
        ruleId: 'runtime_stability_24h',
        checkId: 'runtime_stability',
        rulepackId: 'safety_net',
        pillarId: 'production_health',
        measurement: {
          observedValue: null,
          displayValue: 'N/A',
          error: {
            kind: 'COLLECTOR_FAILED' as const,
            message: 'Datadog unavailable',
            missingContextKey: 'datadog',
          },
        },
        windowType: 'ROLLING' as WindowType,
        ruleConfig: { ruleId: 'runtime_stability_24h', checkId: 'runtime_stability' },
      }];

      const result = enricher.enrichRulepack(rulepack, rawResults);

      expect(result.badge.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.rulepackScore).toBeUndefined();
    });
  });

  describe('GATEKEEPER badge facts', () => {
    it('returns PASS badge level when all checks pass', () => {
      const rulepack = createGatekeeperRulepack();
      const rawResults = [{
        ruleId: 'some_check',
        checkId: 'file_existence',
        rulepackId: 'cloud_native',
        pillarId: 'cloud_native',
        measurement: {
          observedValue: { exists: true },
          displayValue: 'File exists',
        },
        windowType: 'STATIC' as WindowType,
        ruleConfig: { ruleId: 'some_check', checkId: 'file_existence', threshold: defaultThreshold },
      }];

      const result = enricher.enrichRulepack(rulepack, rawResults);

      expect(result.badge.badgeLevel).toBe('PASS');
      expect(result.badge.baselineMet).toBe(true);
      expect(result.rulepackScore).toBeUndefined();
    });

    it('returns FAIL badge level when checks fail', () => {
      const rulepack = createGatekeeperRulepack();
      const rawResults = [{
        ruleId: 'some_check',
        checkId: 'file_existence',
        rulepackId: 'cloud_native',
        pillarId: 'cloud_native',
        measurement: {
          observedValue: { exists: false },
          displayValue: 'File not found',
        },
        windowType: 'STATIC' as WindowType,
        ruleConfig: { ruleId: 'some_check', checkId: 'file_existence', threshold: defaultThreshold },
      }];

      const result = enricher.enrichRulepack(rulepack, rawResults);

      expect(result.badge.badgeLevel).toBe('NOT_MET');
      expect(result.badge.baselineMet).toBe(false);
      expect(result.rulepackScore).toBeUndefined();
    });
  });
});

// ============================================================
// Full enrichRulepack Integration Tests
// ============================================================

describe('Enricher enrichRulepack with baseline', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  it('reads baselineRequired from rulepack badge config', () => {
    const rulepack = createLadderRulepack(); // default baseline: GOLD
    const rawResults = [{
      ruleId: 'runtime_stability_24h',
      checkId: 'runtime_stability',
      rulepackId: 'safety_net',
      pillarId: 'production_health',
      measurement: {
        observedValue: { value: 0, totalCrashes: 0 },
        displayValue: 'Zero crashes',
      },
      windowType: 'ROLLING' as WindowType,
      ruleConfig: { ruleId: 'runtime_stability_24h', checkId: 'runtime_stability' },
    }];

    const result = enricher.enrichRulepack(rulepack, rawResults);

    expect(result.badge.baselineRequired).toBe('GOLD');
    expect(result.badge.baselineMet).toBe(true);
  });

  it('correctly evaluates non-met baseline for SILVER vs GOLD required', () => {
    const rulepack = createLadderRulepack(); // default baseline: GOLD
    const rawResults = [{
      ruleId: 'runtime_stability_24h',
      checkId: 'runtime_stability',
      rulepackId: 'safety_net',
      pillarId: 'production_health',
      measurement: {
        observedValue: { value: 1, totalCrashes: 1 }, // SILVER
        displayValue: '1 crash',
      },
      windowType: 'ROLLING' as WindowType,
      ruleConfig: { ruleId: 'runtime_stability_24h', checkId: 'runtime_stability' },
    }];

    const result = enricher.enrichRulepack(rulepack, rawResults);

    expect(result.badge.badgeLevel).toBe('SILVER');
    expect(result.badge.baselineRequired).toBe('GOLD');
    expect(result.badge.baselineMet).toBe(false);
    expect(result.rulepackScore).toBeUndefined();
  });
});
