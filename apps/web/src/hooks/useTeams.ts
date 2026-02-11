// apps/web/src/hooks/useTeams.ts
// React Query hooks for teams (V2)

import { useQuery } from '@tanstack/react-query';
import { teamsApi } from '@/lib/api';
import type {
  TeamHuddle,
  TeamServiceRow,
  TeamVitality,
  FocusMode,
  ServiceSegment,
  ServiceSortColumn,
  SortDirection,
} from '@ground-control/shared';

// Re-export shared types for backward compatibility
export type { TeamHuddle, TeamServiceRow, TeamVitality };

// ─────────────────────────────────────────────────────────────────
// V2 Squad Console hooks
// ─────────────────────────────────────────────────────────────────

/**
 * Fetch a single team by ID
 */
export function useTeam(id: string) {
  return useQuery({
    queryKey: ['teams', id],
    queryFn: () => teamsApi.get(id),
    enabled: !!id,
  });
}

/**
 * Team Huddle data - orientation panel at top of Squad Console
 * Returns readiness spine, closest wins, top blocker, trajectory
 */
export function useTeamHuddle(teamId: string, params?: { timeWindow?: string }) {
  return useQuery({
    queryKey: ['teams', teamId, 'huddle', params],
    queryFn: () => teamsApi.getHuddle(teamId, params),
    enabled: !!teamId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

/**
 * Team upgrade recommendations - curated list for upgrade cards
 * Returns 3-5 categorized recommendations in priority order:
 * 1. Unblock Telemetry (if services missing telemetry)
 * 2. Reach Baseline (closest win mover)
 * 3. Protect Vitality (if circuits degrading)
 * 4. Reduce Friction
 * 5. Optimize
 */
export function useTeamUpgrades(
  teamId: string,
  params?: {
    pillar?: string;
    focusMode?: FocusMode;
    max?: number;
  }
) {
  return useQuery({
    queryKey: ['teams', teamId, 'upgrades', params],
    queryFn: () => teamsApi.getRecommendations(teamId, params),
    enabled: !!teamId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

/**
 * Team services for the Services Table - enriched for Squad Console
 * Supports filtering by segment, search, and sorting
 */
export function useTeamServicesTable(
  teamId: string,
  params?: {
    segment?: ServiceSegment;
    search?: string;
    sortBy?: ServiceSortColumn;
    sortDir?: SortDirection;
  }
) {
  return useQuery({
    queryKey: ['teams', teamId, 'services-table', params],
    queryFn: () => teamsApi.getServicesTable(teamId, params),
    enabled: !!teamId,
    staleTime: 2 * 60 * 1000, // 2 minutes
  });
}

/**
 * Team vitality data - V3
 * Returns positive lead counts, top 3 degrading circuits, celebration state
 */
export function useTeamVitality(teamId: string) {
  return useQuery({
    queryKey: ['teams', teamId, 'vitality'],
    queryFn: () => teamsApi.getVitality(teamId),
    enabled: !!teamId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}
