// apps/api/test/unit/domain/pillar-readiness-distributions.test.ts
// Unit tests for computePillarReadinessDistributions — pure domain logic.
//
// Validates per-pillar readiness aggregation from service-level data:
// - Empty inputs produce empty results
// - Correct counting per readiness state
// - Missing pillar keys default to TELEMETRY_MISSING
// - All-FLIGHT_READY and all-TELEMETRY_MISSING edge cases

import { describe, it, expect } from 'vitest';
import { computePillarReadinessDistributions } from '../../../src/domain/readiness.js';
import type { ReadinessStatus } from '../../../src/domain/interfaces/snapshot.js';

const PILLARS = ['production-health', 'delivery-confidence', 'cloud-native'] as const;

function makeService(pillarReadiness: Record<string, ReadinessStatus>) {
  return { pillarReadiness };
}

describe('computePillarReadinessDistributions', () => {
  // ─── Empty inputs ────────────────────────────────────────────

  it('returns empty object when services array is empty', () => {
    const result = computePillarReadinessDistributions([], PILLARS);
    expect(result).toEqual({});
  });

  it('returns empty object when pillarIds array is empty', () => {
    const services = [makeService({ 'production-health': 'FLIGHT_READY' })];
    const result = computePillarReadinessDistributions(services, []);
    expect(result).toEqual({});
  });

  // ─── Single service ──────────────────────────────────────────

  it('counts a single FLIGHT_READY service correctly', () => {
    const services = [
      makeService({
        'production-health': 'FLIGHT_READY',
        'delivery-confidence': 'PRE_FLIGHT',
        'cloud-native': 'TELEMETRY_MISSING',
      }),
    ];

    const result = computePillarReadinessDistributions(services, PILLARS);

    expect(result['production-health']).toEqual({ flightReady: 1, preFlight: 0, telemetryMissing: 0 });
    expect(result['delivery-confidence']).toEqual({ flightReady: 0, preFlight: 1, telemetryMissing: 0 });
    expect(result['cloud-native']).toEqual({ flightReady: 0, preFlight: 0, telemetryMissing: 1 });
  });

  // ─── Multiple services with mixed states ─────────────────────

  it('aggregates across multiple services with mixed states', () => {
    const services = [
      makeService({
        'production-health': 'FLIGHT_READY',
        'delivery-confidence': 'PRE_FLIGHT',
        'cloud-native': 'FLIGHT_READY',
      }),
      makeService({
        'production-health': 'PRE_FLIGHT',
        'delivery-confidence': 'FLIGHT_READY',
        'cloud-native': 'TELEMETRY_MISSING',
      }),
      makeService({
        'production-health': 'FLIGHT_READY',
        'delivery-confidence': 'TELEMETRY_MISSING',
        'cloud-native': 'PRE_FLIGHT',
      }),
    ];

    const result = computePillarReadinessDistributions(services, PILLARS);

    expect(result['production-health']).toEqual({ flightReady: 2, preFlight: 1, telemetryMissing: 0 });
    expect(result['delivery-confidence']).toEqual({ flightReady: 1, preFlight: 1, telemetryMissing: 1 });
    expect(result['cloud-native']).toEqual({ flightReady: 1, preFlight: 1, telemetryMissing: 1 });
  });

  // ─── Missing pillar keys ─────────────────────────────────────

  it('counts missing pillar key as TELEMETRY_MISSING', () => {
    const services = [
      makeService({ 'production-health': 'FLIGHT_READY' }),
      makeService({ 'production-health': 'FLIGHT_READY', 'delivery-confidence': 'PRE_FLIGHT' }),
    ];

    const result = computePillarReadinessDistributions(services, PILLARS);

    // delivery-confidence: 1 service has it (PRE_FLIGHT), 1 service missing → TELEMETRY_MISSING
    expect(result['delivery-confidence']).toEqual({ flightReady: 0, preFlight: 1, telemetryMissing: 1 });
    // cloud-native: both services missing → both TELEMETRY_MISSING
    expect(result['cloud-native']).toEqual({ flightReady: 0, preFlight: 0, telemetryMissing: 2 });
  });

  // ─── All same state ──────────────────────────────────────────

  it('handles all services FLIGHT_READY for all pillars', () => {
    const services = [
      makeService({ 'production-health': 'FLIGHT_READY', 'delivery-confidence': 'FLIGHT_READY' }),
      makeService({ 'production-health': 'FLIGHT_READY', 'delivery-confidence': 'FLIGHT_READY' }),
    ];

    const result = computePillarReadinessDistributions(services, ['production-health', 'delivery-confidence']);

    expect(result['production-health']).toEqual({ flightReady: 2, preFlight: 0, telemetryMissing: 0 });
    expect(result['delivery-confidence']).toEqual({ flightReady: 2, preFlight: 0, telemetryMissing: 0 });
  });

  it('handles all services TELEMETRY_MISSING for all pillars', () => {
    const services = [
      makeService({ 'production-health': 'TELEMETRY_MISSING', 'delivery-confidence': 'TELEMETRY_MISSING' }),
      makeService({ 'production-health': 'TELEMETRY_MISSING', 'delivery-confidence': 'TELEMETRY_MISSING' }),
    ];

    const result = computePillarReadinessDistributions(services, ['production-health', 'delivery-confidence']);

    expect(result['production-health']).toEqual({ flightReady: 0, preFlight: 0, telemetryMissing: 2 });
    expect(result['delivery-confidence']).toEqual({ flightReady: 0, preFlight: 0, telemetryMissing: 2 });
  });

  // ─── Subset of pillarIds ─────────────────────────────────────

  it('only computes distributions for requested pillar IDs', () => {
    const services = [
      makeService({
        'production-health': 'FLIGHT_READY',
        'delivery-confidence': 'PRE_FLIGHT',
        'cloud-native': 'TELEMETRY_MISSING',
      }),
    ];

    const result = computePillarReadinessDistributions(services, ['production-health']);

    expect(Object.keys(result)).toEqual(['production-health']);
    expect(result['production-health']).toEqual({ flightReady: 1, preFlight: 0, telemetryMissing: 0 });
  });
});
