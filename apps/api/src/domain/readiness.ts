// apps/api/src/domain/readiness.ts
// Pure domain functions for readiness derivation and fleet coverage
//
// DESIGN: Pure functions with no dependencies — easy to test,
// impossible to couple to infrastructure.

import type { ReadinessStatus } from './interfaces/snapshot.js';
import type { ReadinessDistribution } from '@ground-control/shared';

/**
 * Derive the overall service readiness from per-pillar readiness states.
 *
 * Rules:
 * - ALL pillars TELEMETRY_MISSING → TELEMETRY_MISSING (truly blind)
 * - ALL pillars FLIGHT_READY → FLIGHT_READY
 * - Otherwise → PRE_FLIGHT
 *
 * Edge case: empty pillar map → PRE_FLIGHT (no data yet)
 */
export function deriveServiceReadiness(
  pillarReadiness: Record<string, ReadinessStatus>,
): ReadinessStatus {
  const states = Object.values(pillarReadiness);

  if (states.length === 0) {
    return 'PRE_FLIGHT';
  }

  if (states.every(s => s === 'TELEMETRY_MISSING')) {
    return 'TELEMETRY_MISSING';
  }

  if (states.every(s => s === 'FLIGHT_READY')) {
    return 'FLIGHT_READY';
  }

  return 'PRE_FLIGHT';
}

/**
 * Compute fleet-level telemetry coverage percentage.
 *
 * Coverage = services with telemetry / total registered services.
 * "With telemetry" means readiness is FLIGHT_READY or PRE_FLIGHT (not TELEMETRY_MISSING).
 *
 * This is the single source of truth for coverage computation —
 * used by both org-level and team-level aggregators.
 */
export function computeFleetCoveragePct(
  withTelemetry: number,
  totalServices: number,
): number {
  if (totalServices <= 0) return 0;
  return Math.min(100, Math.round((withTelemetry / totalServices) * 100));
}

/**
 * Compute per-pillar readiness distributions from service-level pillar readiness maps.
 *
 * For each pillar, counts how many services are in each readiness state.
 * Services missing a pillar key are counted as TELEMETRY_MISSING.
 *
 * This is the backend counterpart of the frontend `aggregatePillarReadiness()` —
 * operating on services (not teams) and living in the domain layer where it belongs.
 */
export function computePillarReadinessDistributions(
  services: ReadonlyArray<{ pillarReadiness: Record<string, ReadinessStatus> }>,
  pillarIds: readonly string[],
): Record<string, ReadinessDistribution> {
  if (services.length === 0 || pillarIds.length === 0) return {};

  const result: Record<string, ReadinessDistribution> = {};

  for (const pillarId of pillarIds) {
    const dist: ReadinessDistribution = {
      flightReady: 0,
      preFlight: 0,
      telemetryMissing: 0,
    };

    for (const service of services) {
      const state = service.pillarReadiness[pillarId];
      switch (state) {
        case 'FLIGHT_READY':
          dist.flightReady++;
          break;
        case 'PRE_FLIGHT':
          dist.preFlight++;
          break;
        case 'TELEMETRY_MISSING':
        default:
          dist.telemetryMissing++;
          break;
      }
    }

    result[pillarId] = dist;
  }

  return result;
}
