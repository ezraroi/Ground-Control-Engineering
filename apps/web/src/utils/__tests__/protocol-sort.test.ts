// apps/web/src/utils/__tests__/protocol-sort.test.ts
// Unit tests for client-side protocol sorting (pure logic — good unit test candidate).
// Follows AAA (Arrange-Act-Assert) and the Testing Diamond philosophy.

import { describe, it, expect } from 'vitest';
import type { ProtocolSummary } from '@ground-control/shared';
import { sortProtocols } from '../protocol-sort';

function makeProtocol(
  overrides: Partial<ProtocolSummary> & { protocolId: string; name: string },
): ProtocolSummary {
  return {
    purpose: '',
    state: 'below',
    stateLabel: '',
    stateDescription: '',
    badgeType: undefined,
    baseline: undefined,
    currentLevel: undefined,
    topRule: undefined,
    urls: undefined,
    requiredForReadiness: true,
    ...overrides,
  };
}

// ── Priority sort ──

describe('sortProtocols — priority', () => {
  it('should sort telemetry_missing protocols first', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'core-a', name: 'Core A', state: 'below', achievementType: 'CORE' }),
      makeProtocol({ protocolId: 'missing-b', name: 'Missing B', state: 'telemetry_missing' }),
      makeProtocol({ protocolId: 'circuit-c', name: 'Circuit C', state: 'below', achievementType: 'CIRCUIT' }),
    ];

    const sorted = sortProtocols(protocols, 'priority');

    expect(sorted[0].protocolId).toBe('missing-b');
  });

  it('should sort Circuits before Cores within below state', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'core-a', name: 'Core A', state: 'below', achievementType: 'CORE' }),
      makeProtocol({ protocolId: 'circuit-b', name: 'Circuit B', state: 'below', achievementType: 'CIRCUIT' }),
    ];

    const sorted = sortProtocols(protocols, 'priority');

    expect(sorted[0].protocolId).toBe('circuit-b');
    expect(sorted[1].protocolId).toBe('core-a');
  });

  it('should sort met protocols last', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'met-a', name: 'Met A', state: 'met', achievementType: 'CORE' }),
      makeProtocol({ protocolId: 'below-b', name: 'Below B', state: 'below', achievementType: 'CORE' }),
    ];

    const sorted = sortProtocols(protocols, 'priority');

    expect(sorted[0].protocolId).toBe('below-b');
    expect(sorted[1].protocolId).toBe('met-a');
  });

  it('should tie-break by blockerCount (fewest first)', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'many', name: 'Many Blockers', state: 'below', achievementType: 'CORE', blockerCount: 5 }),
      makeProtocol({ protocolId: 'few', name: 'Few Blockers', state: 'below', achievementType: 'CORE', blockerCount: 1 }),
    ];

    const sorted = sortProtocols(protocols, 'priority');

    expect(sorted[0].protocolId).toBe('few');
    expect(sorted[1].protocolId).toBe('many');
  });

  it('should use alphabetical tie-breaking within same priority tier', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'z-core', name: 'Z Core', state: 'below', achievementType: 'CORE' }),
      makeProtocol({ protocolId: 'a-core', name: 'A Core', state: 'below', achievementType: 'CORE' }),
    ];

    const sorted = sortProtocols(protocols, 'priority');

    expect(sorted[0].protocolId).toBe('a-core');
    expect(sorted[1].protocolId).toBe('z-core');
  });

  it('should handle full priority cascade: telemetry > circuit > core > met', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'met-1', name: 'Met Protocol', state: 'met', achievementType: 'CORE' }),
      makeProtocol({ protocolId: 'core-1', name: 'Core Protocol', state: 'below', achievementType: 'CORE' }),
      makeProtocol({ protocolId: 'circuit-1', name: 'Circuit Protocol', state: 'below', achievementType: 'CIRCUIT' }),
      makeProtocol({ protocolId: 'telemetry-1', name: 'Telemetry Missing', state: 'telemetry_missing' }),
    ];

    const sorted = sortProtocols(protocols, 'priority');

    expect(sorted.map(p => p.protocolId)).toEqual([
      'telemetry-1',
      'circuit-1',
      'core-1',
      'met-1',
    ]);
  });

  it('should handle empty array', () => {
    expect(sortProtocols([], 'priority')).toEqual([]);
  });

  it('should handle single protocol', () => {
    const protocols = [makeProtocol({ protocolId: 'only', name: 'Only One', state: 'below' })];
    const sorted = sortProtocols(protocols, 'priority');
    expect(sorted).toHaveLength(1);
    expect(sorted[0].protocolId).toBe('only');
  });

  it('should not mutate the input array', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'b', name: 'B', state: 'below', achievementType: 'CORE' }),
      makeProtocol({ protocolId: 'a', name: 'A', state: 'below', achievementType: 'CIRCUIT' }),
    ];
    const original = [...protocols];
    sortProtocols(protocols, 'priority');
    expect(protocols.map(p => p.protocolId)).toEqual(original.map(p => p.protocolId));
  });
});

// ── Pillar sort ──

describe('sortProtocols — pillar', () => {
  it('should group protocols by pillarId', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'p2', name: 'Proto B', state: 'below', pillarId: 'reliability' }),
      makeProtocol({ protocolId: 'p1', name: 'Proto A', state: 'below', pillarId: 'delivery' }),
      makeProtocol({ protocolId: 'p3', name: 'Proto C', state: 'below', pillarId: 'delivery' }),
    ];

    const sorted = sortProtocols(protocols, 'pillar');

    expect(sorted[0].pillarId).toBe('delivery');
    expect(sorted[1].pillarId).toBe('delivery');
    expect(sorted[2].pillarId).toBe('reliability');
  });

  it('should alphabetize within same pillar', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'z', name: 'Z Protocol', state: 'below', pillarId: 'delivery' }),
      makeProtocol({ protocolId: 'a', name: 'A Protocol', state: 'below', pillarId: 'delivery' }),
    ];

    const sorted = sortProtocols(protocols, 'pillar');

    expect(sorted[0].name).toBe('A Protocol');
    expect(sorted[1].name).toBe('Z Protocol');
  });
});

// ── Effort sort ──

describe('sortProtocols — effort', () => {
  it('should sort by effort: LOW < MEDIUM < HIGH', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'high', name: 'High', state: 'below', topBlockerEffort: 'SIGNIFICANT' }),
      makeProtocol({ protocolId: 'low', name: 'Low', state: 'below', topBlockerEffort: 'SMALL' }),
      makeProtocol({ protocolId: 'med', name: 'Med', state: 'below', topBlockerEffort: 'MODERATE' }),
    ];

    const sorted = sortProtocols(protocols, 'effort');

    expect(sorted.map(p => p.protocolId)).toEqual(['low', 'med', 'high']);
  });

  it('should push protocols with no effort to the end', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'none', name: 'No Effort', state: 'below' }),
      makeProtocol({ protocolId: 'low', name: 'Low', state: 'below', topBlockerEffort: 'SMALL' }),
    ];

    const sorted = sortProtocols(protocols, 'effort');

    expect(sorted[0].protocolId).toBe('low');
    expect(sorted[1].protocolId).toBe('none');
  });
});

// ── Impact sort ──

describe('sortProtocols — impact', () => {
  it('should sort by impact: HIGH < MEDIUM < LOW', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'low', name: 'Low', state: 'below', topBlockerImpact: 'LOW' }),
      makeProtocol({ protocolId: 'high', name: 'High', state: 'below', topBlockerImpact: 'HIGH' }),
      makeProtocol({ protocolId: 'med', name: 'Med', state: 'below', topBlockerImpact: 'MEDIUM' }),
    ];

    const sorted = sortProtocols(protocols, 'impact');

    expect(sorted.map(p => p.protocolId)).toEqual(['high', 'med', 'low']);
  });

  it('should push protocols with no impact to the end', () => {
    const protocols: ProtocolSummary[] = [
      makeProtocol({ protocolId: 'none', name: 'No Impact', state: 'below' }),
      makeProtocol({ protocolId: 'high', name: 'High', state: 'below', topBlockerImpact: 'HIGH' }),
    ];

    const sorted = sortProtocols(protocols, 'impact');

    expect(sorted[0].protocolId).toBe('high');
    expect(sorted[1].protocolId).toBe('none');
  });
});
