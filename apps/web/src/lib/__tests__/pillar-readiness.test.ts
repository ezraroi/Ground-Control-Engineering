// apps/web/src/lib/__tests__/pillar-readiness.test.ts
// Unit tests for per-pillar readiness aggregation.
// Pure function with clear input/output — testing philosophy: "algorithmic logic, many edge cases."

import { describe, it, expect } from 'vitest';
import { aggregatePillarReadiness } from '../pillar-readiness';
import type { ReadinessStatus } from '@ground-control/shared';

function createTeam(pillarReadiness: Record<string, ReadinessStatus>) {
  return { pillarReadiness };
}

describe('aggregatePillarReadiness', () => {
  const PILLARS = ['prod_health', 'delivery_confidence', 'cloud_native', 'ai_readiness'];

  it('returns empty record when teams array is empty', () => {
    const result = aggregatePillarReadiness([], PILLARS);
    expect(result).toEqual({});
  });

  it('returns empty record when pillarIds is empty', () => {
    const teams = [createTeam({ prod_health: 'FLIGHT_READY' })];
    const result = aggregatePillarReadiness(teams, []);
    expect(result).toEqual({});
  });

  it('counts single team with all pillars FLIGHT_READY', () => {
    const teams = [
      createTeam({
        prod_health: 'FLIGHT_READY',
        delivery_confidence: 'FLIGHT_READY',
        cloud_native: 'FLIGHT_READY',
        ai_readiness: 'FLIGHT_READY',
      }),
    ];

    const result = aggregatePillarReadiness(teams, PILLARS);

    for (const pillarId of PILLARS) {
      expect(result[pillarId]).toEqual({
        flightReady: 1,
        preFlight: 0,
        telemetryMissing: 0,
      });
    }
  });

  it('distributes mixed states across multiple teams', () => {
    const teams = [
      createTeam({ prod_health: 'FLIGHT_READY', delivery_confidence: 'PRE_FLIGHT' }),
      createTeam({ prod_health: 'PRE_FLIGHT', delivery_confidence: 'TELEMETRY_MISSING' }),
      createTeam({ prod_health: 'FLIGHT_READY', delivery_confidence: 'FLIGHT_READY' }),
    ];

    const result = aggregatePillarReadiness(teams, ['prod_health', 'delivery_confidence']);

    expect(result.prod_health).toEqual({
      flightReady: 2,
      preFlight: 1,
      telemetryMissing: 0,
    });
    expect(result.delivery_confidence).toEqual({
      flightReady: 1,
      preFlight: 1,
      telemetryMissing: 1,
    });
  });

  it('counts team with missing pillar key as telemetry_missing', () => {
    const teams = [
      createTeam({ prod_health: 'FLIGHT_READY' }),
      // This team has no delivery_confidence key
      createTeam({ prod_health: 'PRE_FLIGHT' }),
    ];

    const result = aggregatePillarReadiness(teams, ['prod_health', 'delivery_confidence']);

    expect(result.prod_health).toEqual({
      flightReady: 1,
      preFlight: 1,
      telemetryMissing: 0,
    });
    // Both teams lack delivery_confidence → both counted as telemetry_missing
    expect(result.delivery_confidence).toEqual({
      flightReady: 0,
      preFlight: 0,
      telemetryMissing: 2,
    });
  });

  it('handles pillar IDs not present in any team', () => {
    const teams = [createTeam({ prod_health: 'FLIGHT_READY' })];

    const result = aggregatePillarReadiness(teams, ['nonexistent_pillar']);

    expect(result.nonexistent_pillar).toEqual({
      flightReady: 0,
      preFlight: 0,
      telemetryMissing: 1,
    });
  });

  it('only aggregates requested pillar IDs', () => {
    const teams = [
      createTeam({
        prod_health: 'FLIGHT_READY',
        delivery_confidence: 'PRE_FLIGHT',
        cloud_native: 'TELEMETRY_MISSING',
      }),
    ];

    // Only request prod_health — others should not appear in result
    const result = aggregatePillarReadiness(teams, ['prod_health']);

    expect(Object.keys(result)).toEqual(['prod_health']);
    expect(result.prod_health).toEqual({
      flightReady: 1,
      preFlight: 0,
      telemetryMissing: 0,
    });
  });
});
