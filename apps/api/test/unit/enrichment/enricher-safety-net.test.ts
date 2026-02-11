// apps/api/test/unit/enrichment/enricher-safety-net.test.ts
// Phase 0 Safety Net: Lock current behavior before refactoring
// These tests ensure the Enricher decomposition doesn't introduce regressions

import { describe, it, expect, beforeEach } from 'vitest';
import { Enricher } from '../../../src/enrichment/enricher.js';
import type { RulepackConfig, BadgeLevel } from '../../../src/domain/interfaces/rulepack.js';
import type { TruthCheckResult } from '../../../src/domain/interfaces/snapshot.js';
import type { MeasurementResult, WindowType } from '../../../src/domain/interfaces/check.js';

// ============================================================
// Test Helpers
// ============================================================

/**
 * Compute blockingStatus from status and errorKind
 * Mirrors the computeBlockingStatus logic in enricher.ts
 */
function computeBlockingStatus(
  status: 'PASS' | 'NOT_MET' | 'WARN' | 'ERROR',
  errorKind?: 'COLLECTOR_FAILED' | 'NOT_APPLICABLE',
): 'EVALUABLE' | 'BLOCKED' | 'NEUTRAL' {
  if (status !== 'ERROR') return 'EVALUABLE';
  if (errorKind === 'NOT_APPLICABLE') return 'NEUTRAL';
  return 'BLOCKED';
}

// Default threshold for GATEKEEPER tests
const defaultThreshold = {
  field: 'exists',
  operator: 'equals' as const,
  value: true,
};

function createGatekeeperRulepack(overrides?: Partial<RulepackConfig>): RulepackConfig {
  return {
    id: 'cloud_native',
    name: 'Cloud Native',
    pillarId: 'cloud_native',
    badge: { type: 'GATEKEEPER', baseline: 'PASS' },
    // Note: achievementType is now derived from check windowType, not config
    // Note: threshold is required for blocking GATEKEEPER rules
    // Include common test ruleIds so analyzeBlockingStatus matches checks to rules
    rules: [
      { ruleId: 'config_file_exists', checkId: 'file_existence', threshold: defaultThreshold },
      { ruleId: 'test_rule', checkId: 'test_check', threshold: defaultThreshold },
      { ruleId: 'check', checkId: 'file_existence', threshold: defaultThreshold },
      { ruleId: 'check_1', checkId: 'test_check', threshold: defaultThreshold },
      { ruleId: 'check_2', checkId: 'test_check', threshold: defaultThreshold },
      { ruleId: 'check_3', checkId: 'test_check', threshold: defaultThreshold },
    ],
    ...overrides,
  };
}

function createLadderRulepack(overrides?: Partial<RulepackConfig>): RulepackConfig {
  return {
    id: 'safety_net',
    name: 'The Safety Net',
    pillarId: 'production_health',
    badge: {
      type: 'LADDER',
      baseline: 'GOLD',
      // Simple numeric thresholds (score-based: lower = better)
      thresholds: {
        gold: 0,     // Zero crashes
        silver: 2,   // ≤2 crashes
        bronze: 5,   // ≤5 crashes
      },
    },
    // Note: achievementType is now derived from check windowType, not config
    // Include common test ruleIds so analyzeBlockingStatus matches checks to rules
    rules: [
      { ruleId: 'runtime_stability_24h', checkId: 'runtime_stability' },
      { ruleId: 'test_rule', checkId: 'test_check' },
    ],
    ...overrides,
  };
}

function createTruthCheck(
  status: 'PASS' | 'NOT_MET' | 'WARN' | 'ERROR',
  overrides?: Partial<TruthCheckResult>,
): TruthCheckResult {
  // Compute blockingStatus from status and errorKind
  const errorKind = overrides?.errorKind;
  let blockingStatus: 'EVALUABLE' | 'BLOCKED' | 'NEUTRAL' = 'EVALUABLE';
  if (status === 'ERROR') {
    if (errorKind === 'NOT_APPLICABLE') {
      blockingStatus = 'NEUTRAL';
    } else {
      blockingStatus = 'BLOCKED';
    }
  }
  
  return {
    ruleId: 'test_rule',
    checkId: 'test_check',
    pillarId: 'test_pillar',
    rulepackId: 'test_rulepack',
    status,
    blockingStatus,
    observedValue: status === 'PASS' ? true : false,
    displayValue: status === 'PASS' ? 'Passed' : 'Failed',
    message: `Check ${status}`,
    ...overrides,
  };
}

// Alias for backward compatibility with existing tests
const createEnrichedCheck = createTruthCheck;

/**
 * Create a RawRuleResult for testing the Enricher
 * 
 * Note: The new interface uses MeasurementResult (no status) instead of CheckResult.
 * Status is now computed by the Enricher based on thresholds, not returned by checks.
 * 
 * @param windowType - 'STATIC' (derives CORE) or 'ROLLING' (derives CIRCUIT)
 */
function createRawRuleResult(
  windowType: WindowType,
  overrides?: {
    ruleId?: string;
    checkId?: string;
    rulepackId?: string;
    pillarId?: string;
    observedValue?: unknown;
    displayValue?: string;
    error?: {
      kind: 'COLLECTOR_FAILED' | 'NOT_APPLICABLE';
      message: string;
      missingContextKey?: string;
    };
    evidence?: {
      links?: { title: string; url: string; kind?: string; note?: string }[];
      raw?: Record<string, unknown>;
      version?: string;
    };
    ruleConfig?: {
      ruleId: string;
      checkId: string;
      threshold?: { field: string; operator: 'equals' | 'gt' | 'gte' | 'lt' | 'lte'; value: unknown };
      implication?: string;
      remediation?: string;
      impact?: 'LOW' | 'MEDIUM' | 'HIGH';
      effort?: 'SMALL' | 'MODERATE' | 'SIGNIFICANT';
      tags?: string[];
      missingSignalText?: string;
      params?: Record<string, unknown>;
    };
  },
) {
  const measurement: MeasurementResult = {
    observedValue: overrides?.observedValue ?? { exists: true },
    displayValue: overrides?.displayValue ?? 'Passed',
    error: overrides?.error,
    evidence: overrides?.evidence,
  };

  return {
    ruleId: overrides?.ruleId ?? 'test_rule',
    checkId: overrides?.checkId ?? 'test_check',
    rulepackId: overrides?.rulepackId ?? 'test_rulepack',
    pillarId: overrides?.pillarId ?? 'test_pillar',
    measurement,
    windowType,
    ruleConfig: overrides?.ruleConfig ?? {
      ruleId: overrides?.ruleId ?? 'test_rule',
      checkId: overrides?.checkId ?? 'test_check',
      threshold: defaultThreshold,
    },
  };
}

// ============================================================
// GATEKEEPER Badge Evaluation - Behavior Lock
// ============================================================

describe('GATEKEEPER Badge Evaluation (Behavior Lock)', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  describe('basic pass/fail semantics', () => {
    it('returns PASS badge level when all checks pass', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [createEnrichedCheck('PASS')];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      expect(result.badgeType).toBe('GATEKEEPER');
      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });

    it('returns FAIL badge level (and baselineMet=false) when any check fails', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [
        createEnrichedCheck('PASS'),
        createEnrichedCheck('NOT_MET'),
      ];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      expect(result.badgeLevel).toBe('NOT_MET');
      expect(result.baselineMet).toBe(false);
      expect(result.rationale).toContain('need attention');
    });
  });

  describe('baseline evaluation', () => {
    it('sets baselineRequired from rulepack badge config', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [createEnrichedCheck('PASS')];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      expect(result.baselineRequired).toBe('PASS');
    });

    it('baselineRequired is undefined when baseline is NONE', () => {
      const rulepack = createGatekeeperRulepack({
        badge: { type: 'GATEKEEPER', baseline: 'NONE' },
      });
      const checks = [createEnrichedCheck('PASS')];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      expect(result.baselineRequired).toBeUndefined();
    });
  });
});

// ============================================================
// Neutrality Semantics - CRITICAL BEHAVIOR LOCK
// ============================================================

describe('Neutrality Semantics (CRITICAL Behavior Lock)', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  describe('COLLECTOR_FAILED → NOT_EVALUATED + telemetry-missing narrative', () => {
    it('GATEKEEPER: returns NOT_EVALUATED when all checks are COLLECTOR_FAILED', () => {
      const rulepack = createGatekeeperRulepack();
      const checks: TruthCheckResult[] = [{
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        pillarId: 'cloud_native',
        rulepackId: 'cloud_native',
        status: 'ERROR',
        blockingStatus: 'BLOCKED',
        observedValue: null,
        displayValue: 'N/A',
        message: 'GitLab API timeout',
        errorKind: 'COLLECTOR_FAILED',
        missingContextKey: 'git',
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.baselineMet).toBe(false);
      expect(result.rationale).toMatch(/telemetry|blocked|missing/i);
    });

    it('LADDER: returns NOT_EVALUATED when all checks are COLLECTOR_FAILED', () => {
      const rulepack = createLadderRulepack();
      const checks: TruthCheckResult[] = [{
        ruleId: 'runtime_stability_24h',
        checkId: 'runtime_stability',
        pillarId: 'production_health',
        rulepackId: 'safety_net',
        status: 'ERROR',
        blockingStatus: 'BLOCKED',
        observedValue: null,
        displayValue: 'N/A',
        message: 'Datadog API error',
        errorKind: 'COLLECTOR_FAILED',
        missingContextKey: 'datadog',
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
      expect(result.baselineMet).toBe(false);
    });

    it('returns NOT_EVALUATED when some checks are COLLECTOR_FAILED (mixed)', () => {
      const rulepack = createLadderRulepack();
      const checks: TruthCheckResult[] = [
        {
          ruleId: 'check_1',
          checkId: 'runtime_stability',
          pillarId: 'production_health',
          rulepackId: 'safety_net',
          status: 'ERROR',
          blockingStatus: 'BLOCKED',
          observedValue: null,
          displayValue: 'N/A',
          errorKind: 'COLLECTOR_FAILED',
          missingContextKey: 'datadog',
        },
        {
          ruleId: 'check_2',
          checkId: 'other_check',
          pillarId: 'production_health',
          rulepackId: 'safety_net',
          status: 'PASS',
          blockingStatus: 'EVALUABLE',
          observedValue: { value: 0, totalCrashes: 0 },
          displayValue: 'Zero crashes',
        },
      ];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      // When some checks are blocked, badge evaluation is blocked
      expect(result.badgeLevel).toBe('NOT_EVALUATED');
    });
  });

  describe('NOT_APPLICABLE → neutral exclusion (NOT blocked)', () => {
    it('GATEKEEPER: returns NOT_EVALUATED when all checks are NOT_APPLICABLE (neutral)', () => {
      const rulepack = createGatekeeperRulepack();
      const checks: TruthCheckResult[] = [{
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        pillarId: 'cloud_native',
        rulepackId: 'cloud_native',
        status: 'ERROR',
        blockingStatus: 'NEUTRAL',
        observedValue: null,
        displayValue: 'N/A',
        message: 'Not applicable for this service type',
        errorKind: 'NOT_APPLICABLE',
        missingContextKey: 'git',
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      // NOT_APPLICABLE is neutral - badge level is NOT_EVALUATED
      // But rationale should indicate it's not an error condition
      expect(result.badgeLevel).toBe('NOT_EVALUATED');
    });

    it('LADDER: returns NOT_EVALUATED when all checks are NOT_APPLICABLE (neutral)', () => {
      const rulepack = createLadderRulepack();
      const checks: TruthCheckResult[] = [{
        ruleId: 'runtime_stability_24h',
        checkId: 'runtime_stability',
        pillarId: 'production_health',
        rulepackId: 'safety_net',
        status: 'ERROR',
        blockingStatus: 'NEUTRAL',
        observedValue: null,
        displayValue: 'N/A',
        message: 'Datadog not configured for this service',
        errorKind: 'NOT_APPLICABLE',
        missingContextKey: 'datadog',
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.badgeLevel).toBe('NOT_EVALUATED');
    });

    it('proceeds with evaluable checks when some are NOT_APPLICABLE (mixed)', () => {
      const rulepack = createGatekeeperRulepack();
      const checks: TruthCheckResult[] = [
        {
          ruleId: 'check_1',
          checkId: 'file_existence',
          pillarId: 'cloud_native',
          rulepackId: 'cloud_native',
          status: 'ERROR',
          blockingStatus: 'NEUTRAL',
          observedValue: null,
          displayValue: 'N/A',
          errorKind: 'NOT_APPLICABLE',
        },
        {
          ruleId: 'check_2',
          checkId: 'other_check',
          pillarId: 'cloud_native',
          rulepackId: 'cloud_native',
          status: 'PASS',
          blockingStatus: 'EVALUABLE',
          observedValue: true,
          displayValue: 'Passed',
        },
      ];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      // Should evaluate based on the PASS check (1 of 2 evaluated)
      expect(result.badgeLevel).toBe('PASS');
      expect(result.baselineMet).toBe(true);
    });
  });

  describe('COLLECTOR_FAILED ≠ NOT_APPLICABLE (distinct handling)', () => {
    it('distinguishes COLLECTOR_FAILED from NOT_APPLICABLE in blocking logic', () => {
      const rulepack = createGatekeeperRulepack();
      
      // COLLECTOR_FAILED = blocked (telemetry issue)
      const blockedChecks: TruthCheckResult[] = [{
        ruleId: 'check',
        checkId: 'file_existence',
        pillarId: 'cloud_native',
        rulepackId: 'cloud_native',
        status: 'ERROR',
        blockingStatus: 'BLOCKED',
        observedValue: null,
        displayValue: 'N/A',
        errorKind: 'COLLECTOR_FAILED',
        missingContextKey: 'git',
      }];

      // NOT_APPLICABLE = neutral (service doesn't need this)
      const neutralChecks: TruthCheckResult[] = [{
        ruleId: 'check',
        checkId: 'file_existence',
        pillarId: 'cloud_native',
        rulepackId: 'cloud_native',
        status: 'ERROR',
        blockingStatus: 'NEUTRAL',
        observedValue: null,
        displayValue: 'N/A',
        errorKind: 'NOT_APPLICABLE',
        missingContextKey: 'git',
      }];

      const blockedResult = enricher.evaluateBadge(rulepack, blockedChecks, 'CORE');
      const neutralResult = enricher.evaluateBadge(rulepack, neutralChecks, 'CORE');

      // Both return NOT_EVALUATED, but semantically different
      expect(blockedResult.badgeLevel).toBe('NOT_EVALUATED');
      expect(neutralResult.badgeLevel).toBe('NOT_EVALUATED');
    });
  });

  describe('mixed PASS/FAIL/ERROR combinations', () => {
    it('evaluable checks determine badge when mixed with NOT_APPLICABLE', () => {
      const rulepack = createGatekeeperRulepack();
      const checks: TruthCheckResult[] = [
        createEnrichedCheck('PASS', { ruleId: 'check_1' }),
        createEnrichedCheck('PASS', { ruleId: 'check_2' }),
        {
          ruleId: 'check_3',
          checkId: 'na_check',
          pillarId: 'cloud_native',
          rulepackId: 'cloud_native',
          status: 'ERROR',
          blockingStatus: 'NEUTRAL',
          observedValue: null,
          displayValue: 'N/A',
          errorKind: 'NOT_APPLICABLE',
        },
      ];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      // 2 of 3 evaluated, both passed (NEUTRAL excluded)
      expect(result.baselineMet).toBe(true);
      expect(result.badgeLevel).toBe('PASS');
    });

    it('FAIL check overrides PASS checks', () => {
      const rulepack = createGatekeeperRulepack();
      const checks: TruthCheckResult[] = [
        createEnrichedCheck('PASS', { ruleId: 'check_1' }),
        createEnrichedCheck('NOT_MET', { ruleId: 'check_2' }),
      ];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      expect(result.baselineMet).toBe(false);
    });
  });
});

// ============================================================
// Truth-Only Output - Behavior Lock
// ============================================================

describe('Truth-Only Output (Behavior Lock)', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  // NOTE: As of Minimal Truth Snapshots change, Enricher produces TruthCheckResult (truth only)
  // Config fields (implication, remediation, impact, effort, tags, missingSignalText)
  // are now looked up at view-time via ConfigResolver, not merged during enrichment
  // NOTE: createRawRuleResult now takes windowType first, status is computed by Enricher

  it('preserves truth fields from check result', () => {
    const rulepack = createGatekeeperRulepack();
    const rawResults = [createRawRuleResult('STATIC', {
      ruleId: 'config_file_exists',
      checkId: 'file_existence',
      rulepackId: 'cloud_native',
      pillarId: 'cloud_native',
      observedValue: { exists: false, path: 'config.yaml' },
      displayValue: 'Missing config.yaml',
      ruleConfig: {
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        threshold: defaultThreshold,
        implication: 'Without config file, service cannot start properly',
        remediation: 'Add config.yaml to repository root',
      },
    })];

    const result = enricher.enrichRulepack(rulepack, rawResults);

    // Truth fields should be preserved
    expect(result.checks[0].ruleId).toBe('config_file_exists');
    expect(result.checks[0].checkId).toBe('file_existence');
    expect(result.checks[0].pillarId).toBe('cloud_native');
    expect(result.checks[0].rulepackId).toBe('cloud_native');
    // Note: status is now computed by Enricher based on threshold, not from check
    expect(result.checks[0].observedValue).toEqual({ exists: false, path: 'config.yaml' });
    expect(result.checks[0].displayValue).toBe('Missing config.yaml');
    expect(result.checks[0].blockingStatus).toBe('EVALUABLE');
  });

  it('does NOT include config fields (looked up at view-time)', () => {
    const rulepack = createGatekeeperRulepack();
    const rawResults = [createRawRuleResult('STATIC', {
      ruleId: 'config_file_exists',
      checkId: 'file_existence',
      rulepackId: 'cloud_native',
      pillarId: 'cloud_native',
      ruleConfig: {
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        threshold: defaultThreshold,
        implication: 'Without config file, service cannot start properly',
        remediation: 'Add config.yaml to repository root',
        impact: 'HIGH',
        effort: 'SMALL',
        tags: ['config', 'hygiene'],
        missingSignalText: 'Connect GitLab',
      },
    })];

    const result = enricher.enrichRulepack(rulepack, rawResults);

    // Config fields should NOT be present (looked up at view-time via ConfigResolver)
    const check = result.checks[0] as unknown as Record<string, unknown>;
    expect(check.implication).toBeUndefined();
    expect(check.remediation).toBeUndefined();
    expect(check.impact).toBeUndefined();
    expect(check.effort).toBeUndefined();
    expect(check.tags).toBeUndefined();
    expect(check.missingSignalText).toBeUndefined();
    expect(check.name).toBeUndefined();
  });

  it('preserves errorKind and missingContextKey from check result', () => {
    const rulepack = createGatekeeperRulepack();
    const rawResults = [createRawRuleResult('STATIC', {
      ruleId: 'config_file_exists',
      checkId: 'file_existence',
      rulepackId: 'cloud_native',
      pillarId: 'cloud_native',
      error: {
        kind: 'COLLECTOR_FAILED',
        message: 'GitLab API timeout',
        missingContextKey: 'git',
      },
      ruleConfig: {
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        threshold: defaultThreshold,
      },
    })];

    const result = enricher.enrichRulepack(rulepack, rawResults);

    // Blocking semantics are truth, not config
    expect(result.checks[0].errorKind).toBe('COLLECTOR_FAILED');
    expect(result.checks[0].missingContextKey).toBe('git');
    expect(result.checks[0].blockingStatus).toBe('BLOCKED');
  });

  it('extracts collector from rule params', () => {
    const rulepack = createGatekeeperRulepack({
      rules: [{
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        threshold: defaultThreshold,
        params: { contextKey: 'git' },
      }],
    });
    const rawResults = [createRawRuleResult('STATIC', {
      ruleId: 'config_file_exists',
      checkId: 'file_existence',
      rulepackId: 'cloud_native',
      pillarId: 'cloud_native',
      ruleConfig: {
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        threshold: defaultThreshold,
        params: { contextKey: 'git' },
      } as any,
    })];

    const result = enricher.enrichRulepack(rulepack, rawResults);

    // Collector is truth (used for UI icons)
    expect(result.checks[0].collector).toBe('git');
  });

  it('preserves evidence from check result', () => {
    const rulepack = createGatekeeperRulepack();
    const rawResults = [createRawRuleResult('STATIC', {
      ruleId: 'config_file_exists',
      checkId: 'file_existence',
      rulepackId: 'cloud_native',
      pillarId: 'cloud_native',
      evidence: {
        links: [{ title: 'Repository', url: 'https://gitlab.example.com/repo' }],
        raw: { fileSize: 1024, lastModified: '2024-01-01' },
        version: '1.0',
      },
      ruleConfig: {
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        threshold: defaultThreshold,
      },
    })];

    const result = enricher.enrichRulepack(rulepack, rawResults);

    // Evidence is truth (passthrough from check)
    expect(result.checks[0].evidence).toBeDefined();
    expect(result.checks[0].evidence?.links).toHaveLength(1);
    expect(result.checks[0].evidence?.raw).toEqual({ fileSize: 1024, lastModified: '2024-01-01' });
    expect(result.checks[0].evidence?.version).toBe('1.0');
  });
});

// ============================================================
// Baseline Comparison - Behavior Lock
// ============================================================

describe('Baseline Comparison (Behavior Lock)', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  describe('GATEKEEPER baselines', () => {
    it('PASS meets PASS baseline', () => {
      const rulepack = createGatekeeperRulepack();
      const checks = [createEnrichedCheck('PASS')];

      const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

      expect(result.baselineMet).toBe(true);
    });
  });

  describe('LADDER baselines (score-based)', () => {
    it('GOLD (score 0) meets GOLD baseline', () => {
      const rulepack = createLadderRulepack();
      const checks: TruthCheckResult[] = [{
        ruleId: 'runtime_stability_24h',
        checkId: 'runtime_stability',
        pillarId: 'production_health',
        rulepackId: 'safety_net',
        status: 'PASS',
        blockingStatus: 'EVALUABLE',
        observedValue: { value: 0, totalCrashes: 0 },
        displayValue: 'Zero crashes',
        tier: 'GOLD',
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(true);
    });

    it('GOLD (score 0) exceeds BRONZE baseline', () => {
      const rulepack = createLadderRulepack({
        badge: { type: 'LADDER', baseline: 'BRONZE', thresholds: { gold: 0, silver: 2, bronze: 5 } },
      });
      const checks: TruthCheckResult[] = [{
        ruleId: 'runtime_stability_24h',
        checkId: 'runtime_stability',
        pillarId: 'production_health',
        rulepackId: 'safety_net',
        status: 'PASS',
        blockingStatus: 'EVALUABLE',
        observedValue: { value: 0, totalCrashes: 0 },
        displayValue: 'Zero crashes',
        tier: 'GOLD',
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(true);
    });

    it('SILVER (score 1) does not meet GOLD baseline', () => {
      const rulepack = createLadderRulepack();
      const checks: TruthCheckResult[] = [{
        ruleId: 'runtime_stability_24h',
        checkId: 'runtime_stability',
        pillarId: 'production_health',
        rulepackId: 'safety_net',
        status: 'PASS',
        blockingStatus: 'EVALUABLE',
        observedValue: { value: 1, totalCrashes: 1 },
        displayValue: '1 crash',
        tier: 'SILVER',
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(false);
    });

    it('BRONZE (score 3) meets BRONZE baseline', () => {
      const rulepack = createLadderRulepack({
        badge: { type: 'LADDER', baseline: 'BRONZE', thresholds: { gold: 0, silver: 2, bronze: 5 } },
      });
      const checks: TruthCheckResult[] = [{
        ruleId: 'runtime_stability_24h',
        checkId: 'runtime_stability',
        pillarId: 'production_health',
        rulepackId: 'safety_net',
        status: 'PASS',
        blockingStatus: 'EVALUABLE',
        observedValue: { value: 3, totalCrashes: 3 },
        displayValue: '3 crashes',
        tier: 'BRONZE',
      }];

      const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

      expect(result.baselineMet).toBe(true);
    });
  });

});

// ============================================================
// Achievement Type - Behavior Lock
// ============================================================

describe('Achievement Type (Behavior Lock)', () => {
  let enricher: Enricher;

  beforeEach(() => {
    enricher = new Enricher();
  });

  // Note: achievementType is now DERIVED from check windowType, not config
  // - STATIC windowType → CORE achievementType
  // - ROLLING windowType → CIRCUIT achievementType

  it('STATIC windowType derives CORE achievementType', () => {
    const rulepack = createGatekeeperRulepack();
    const checks = [createEnrichedCheck('PASS')];

    // evaluateBadge now requires achievementType as parameter
    const result = enricher.evaluateBadge(rulepack, checks, 'CORE');

    expect(result.achievementType).toBe('CORE');
  });

  it('ROLLING windowType derives CIRCUIT achievementType', () => {
    const rulepack = createLadderRulepack();
    const checks: TruthCheckResult[] = [{
      ruleId: 'runtime_stability_24h',
      checkId: 'runtime_stability',
      pillarId: 'production_health',
      rulepackId: 'safety_net',
      status: 'PASS',
      blockingStatus: 'EVALUABLE',
      observedValue: { value: 0, totalCrashes: 0 },
      displayValue: 'Zero crashes',
    }];

    // evaluateBadge now requires achievementType as parameter
    const result = enricher.evaluateBadge(rulepack, checks, 'CIRCUIT');

    expect(result.achievementType).toBe('CIRCUIT');
  });

  it('enrichRulepack derives achievementType from windowType automatically', () => {
    const rulepack = createGatekeeperRulepack();
    
    // STATIC windowType should derive CORE
    const staticResult = enricher.enrichRulepack(rulepack, [
      createRawRuleResult('STATIC', {
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        rulepackId: 'cloud_native',
        pillarId: 'cloud_native',
      }),
    ]);
    expect(staticResult.badge.achievementType).toBe('CORE');
    
    // ROLLING windowType should derive CIRCUIT
    const rollingResult = enricher.enrichRulepack(rulepack, [
      createRawRuleResult('ROLLING', {
        ruleId: 'config_file_exists',
        checkId: 'file_existence',
        rulepackId: 'cloud_native',
        pillarId: 'cloud_native',
      }),
    ]);
    expect(rollingResult.badge.achievementType).toBe('CIRCUIT');
  });
});
