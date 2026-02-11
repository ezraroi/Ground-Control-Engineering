// apps/api/test/unit/spotlight/spotlight-scope.test.ts
// Unit tests for spotlight scope computation — pure algorithmic logic

import { describe, it, expect } from 'vitest';
import {
  getMatchedProtocols,
  computeSpotlightScope,
  findStartHereUpgrade,
} from '../../../src/view-layer/spotlight-scope.js';
import type { SpotlightConfig } from '../../../src/config/spotlight-schemas.js';
import type { RulepackConfig } from '../../../src/domain/interfaces/rulepack.js';
import type { SpotlightScanRow } from '../../../src/db/queries/types.js';
import { ConfigResolver } from '../../../src/config/config-resolver.js';

// ─────────────────────────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────────────────────────

const spotlight: SpotlightConfig = {
  id: 'test-spotlight',
  title: 'Test',
  description: 'Test spotlight',
  enabled: true,
  multiplier: 1.5,
  matchAny: {
    pillarIds: ['production_health'],
    rulepackIds: ['safety_net'],
  },
};

function makeRulepack(overrides: Partial<RulepackConfig> = {}): RulepackConfig {
  return {
    id: overrides.id ?? 'safety_net',
    name: overrides.name ?? 'Safety Net',
    pillarId: overrides.pillarId ?? 'production_health',
    description: overrides.description ?? 'Production safety',
    badge: overrides.badge ?? { type: 'LADDER', thresholds: { gold: 0, silver: 2, bronze: 5 } },
    rules: overrides.rules ?? [{
      ruleId: 'runtime_stability_24h',
      name: 'Runtime Stability',
      checkId: 'runtime_stability',
      implication: 'Restarts hurt user experience',
      remediation: 'Investigate crash signature',
      impact: 'HIGH',
      effort: 'MODERATE',
      tags: ['faster-recovery'],
    }],
  } as RulepackConfig;
}

function makeScanRow(overrides: Partial<SpotlightScanRow> & { data?: unknown } = {}): SpotlightScanRow {
  return {
    serviceId: overrides.serviceId ?? 'svc-1',
    teamIdAtScan: overrides.teamIdAtScan ?? 'team-1',
    readinessStatus: overrides.readinessStatus ?? 'PRE_FLIGHT',
    globalScore: overrides.globalScore ?? 70,
    data: overrides.data ?? null,
    createdAt: overrides.createdAt ?? new Date(),
    isClosestWin: overrides.isClosestWin ?? false,
  };
}

function failingData(rulepackId = 'safety_net') {
  return {
    rulepackResults: [{
      rulepackId,
      pillarId: 'production_health',
      badge: { baselineMet: false },
      checks: [{ ruleId: 'runtime_stability_24h', status: 'NOT_MET' }],
    }],
  };
}

function passingData(rulepackId = 'safety_net') {
  return {
    rulepackResults: [{
      rulepackId,
      pillarId: 'production_health',
      badge: { baselineMet: true },
      checks: [{ ruleId: 'runtime_stability_24h', status: 'PASS' }],
    }],
  };
}

// ─────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────

describe('getMatchedProtocols', () => {
  it('filters rulepacks that match spotlight via matchAny', () => {
    const rulepacks = [
      makeRulepack({ id: 'safety_net', pillarId: 'production_health' }),
      makeRulepack({ id: 'cloud_native', pillarId: 'cloud_native', name: 'Cloud Native' }),
    ];

    const matched = getMatchedProtocols(spotlight, rulepacks);
    expect(matched).toHaveLength(1);
    expect(matched[0].id).toBe('safety_net');
    expect(matched[0].name).toBe('Safety Net');
  });

  it('matches by pillarId', () => {
    const rulepacks = [
      makeRulepack({ id: 'another_rulepack', pillarId: 'production_health', name: 'Another' }),
    ];

    const matched = getMatchedProtocols(spotlight, rulepacks);
    expect(matched).toHaveLength(1);
    expect(matched[0].id).toBe('another_rulepack');
  });

  it('returns empty array when no rulepacks match', () => {
    const rulepacks = [
      makeRulepack({ id: 'unrelated', pillarId: 'unrelated_pillar', name: 'Unrelated' }),
    ];

    const matched = getMatchedProtocols(spotlight, rulepacks);
    expect(matched).toHaveLength(0);
  });
});

describe('computeSpotlightScope', () => {
  it('counts affected services and teams', () => {
    const matchedRulepackIds = new Set(['safety_net']);
    const scans = [
      makeScanRow({ serviceId: 'svc-1', teamIdAtScan: 'team-1', data: failingData() }),
      makeScanRow({ serviceId: 'svc-2', teamIdAtScan: 'team-2', data: failingData() }),
    ];

    const scope = computeSpotlightScope(matchedRulepackIds, scans);
    expect(scope.servicesAffected).toBe(2);
    expect(scope.teamsAffected).toBe(2);
  });

  it('counts closest wins from real isClosestWin flag on affected services', () => {
    const matchedRulepackIds = new Set(['safety_net', 'safe_releases']);
    const scans = [
      makeScanRow({
        serviceId: 'svc-1',
        isClosestWin: true,
        data: {
          rulepackResults: [
            { rulepackId: 'safety_net', badge: { baselineMet: false }, checks: [] },
            { rulepackId: 'safe_releases', badge: { baselineMet: true }, checks: [] },
          ],
        },
      }),
    ];

    const scope = computeSpotlightScope(matchedRulepackIds, scans);
    expect(scope.closestWinsCount).toBe(1);
  });

  it('does not count service as closest win when failing 1 matched rulepack but isClosestWin is false', () => {
    // The exact bug scenario: service fails 1 spotlight rulepack but fails more globally
    const matchedRulepackIds = new Set(['safety_net']);
    const scans = [
      makeScanRow({
        serviceId: 'svc-1',
        isClosestWin: false, // fails other rulepacks outside spotlight scope
        data: failingData(),
      }),
    ];

    const scope = computeSpotlightScope(matchedRulepackIds, scans);
    expect(scope.servicesAffected).toBe(1);
    expect(scope.closestWinsCount).toBe(0);
  });

  it('counts service as closest win when isClosestWin is true even if failing multiple matched rulepacks', () => {
    // Trust the real flag regardless of spotlight-local failing count
    const matchedRulepackIds = new Set(['safety_net', 'safe_releases']);
    const scans = [
      makeScanRow({
        serviceId: 'svc-1',
        isClosestWin: true,
        data: {
          rulepackResults: [
            { rulepackId: 'safety_net', badge: { baselineMet: false }, checks: [] },
            { rulepackId: 'safe_releases', badge: { baselineMet: false }, checks: [] },
          ],
        },
      }),
    ];

    const scope = computeSpotlightScope(matchedRulepackIds, scans);
    expect(scope.servicesAffected).toBe(1);
    expect(scope.closestWinsCount).toBe(1);
  });

  it('handles empty scans', () => {
    const scope = computeSpotlightScope(new Set(['safety_net']), []);
    expect(scope.servicesAffected).toBe(0);
    expect(scope.teamsAffected).toBe(0);
    expect(scope.closestWinsCount).toBe(0);
  });

  it('handles scans with no failing matched rulepacks', () => {
    const scans = [makeScanRow({ data: passingData() })];
    const scope = computeSpotlightScope(new Set(['safety_net']), scans);
    expect(scope.servicesAffected).toBe(0);
  });

  it('deduplicates teams correctly', () => {
    const scans = [
      makeScanRow({ serviceId: 'svc-1', teamIdAtScan: 'team-1', data: failingData() }),
      makeScanRow({ serviceId: 'svc-2', teamIdAtScan: 'team-1', data: failingData() }),
    ];
    const scope = computeSpotlightScope(new Set(['safety_net']), scans);
    expect(scope.servicesAffected).toBe(2);
    expect(scope.teamsAffected).toBe(1);
  });
});

describe('findStartHereUpgrade', () => {
  it('returns the first failing check with hydrated config fields', () => {
    const rulepack = makeRulepack();
    const resolver = new ConfigResolver([rulepack]);
    const scans = [makeScanRow({ data: failingData() })];

    const result = findStartHereUpgrade(new Set(['safety_net']), scans, resolver);

    expect(result).not.toBeNull();
    expect(result!.title).toBe('Restarts hurt user experience');
    expect(result!.action).toBe('Investigate crash signature');
    expect(result!.impact).toBe('HIGH');
    expect(result!.effort).toBe('MODERATE');
    expect(result!.rulepackId).toBe('safety_net');
    expect(result!.ruleId).toBe('runtime_stability_24h');
  });

  it('returns null when no failing checks exist', () => {
    const resolver = new ConfigResolver([makeRulepack()]);
    const scans = [makeScanRow({ data: passingData() })];

    const result = findStartHereUpgrade(new Set(['safety_net']), scans, resolver);
    expect(result).toBeNull();
  });

  it('returns null for empty scans', () => {
    const resolver = new ConfigResolver([makeRulepack()]);
    const result = findStartHereUpgrade(new Set(['safety_net']), [], resolver);
    expect(result).toBeNull();
  });

  it('skips checks when config resolver cannot find the rule', () => {
    // Resolver has no rulepacks → cannot hydrate
    const resolver = new ConfigResolver([]);
    const scans = [makeScanRow({ data: failingData() })];

    const result = findStartHereUpgrade(new Set(['safety_net']), scans, resolver);
    expect(result).toBeNull();
  });
});
