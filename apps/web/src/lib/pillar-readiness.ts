// apps/web/src/lib/pillar-readiness.ts
// Pure aggregation logic for per-pillar readiness distribution.
// Used by MissionMapView to compute org-wide pillar "charge" without
// exposing per-team data (avoids league-table / police-hat dynamics).

import type { ReadinessStatus, ReadinessDistribution } from '@ground-control/shared';

/**
 * Aggregate per-pillar readiness distribution across all teams.
 *
 * Each team's `pillarReadiness` record maps pillarId → ReadinessStatus.
 * For each requested pillar, this counts how many teams are in each state.
 *
 * Teams missing a pillar key are counted as TELEMETRY_MISSING for that pillar
 * (they have no visibility into it).
 *
 * @param teams  - Array of objects with `pillarReadiness` records
 * @param pillarIds - Pillar IDs to aggregate (determines output keys)
 * @returns Record mapping pillarId → ReadinessDistribution
 */
export function aggregatePillarReadiness(
  teams: ReadonlyArray<{ pillarReadiness: Record<string, ReadinessStatus> }>,
  pillarIds: readonly string[],
): Record<string, ReadinessDistribution> {
  if (teams.length === 0 || pillarIds.length === 0) return {};

  const result: Record<string, ReadinessDistribution> = {};

  for (const pillarId of pillarIds) {
    const dist: ReadinessDistribution = {
      flightReady: 0,
      preFlight: 0,
      telemetryMissing: 0,
    };

    for (const team of teams) {
      const state = team.pillarReadiness[pillarId];
      switch (state) {
        case 'FLIGHT_READY':
          dist.flightReady++;
          break;
        case 'PRE_FLIGHT':
          dist.preFlight++;
          break;
        case 'TELEMETRY_MISSING':
        default:
          // Missing key or unknown state → telemetry missing
          dist.telemetryMissing++;
          break;
      }
    }

    result[pillarId] = dist;
  }

  return result;
}
