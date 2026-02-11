// apps/web/src/hooks/useMissionMap.ts
// React Query hooks for Mission Map

import { useQuery } from '@tanstack/react-query';
import { orgApi } from '@/lib/api';

/**
 * Fetch team readiness entries (sorted by name by default, not score)
 * V2: Includes readinessDistribution, closestWinsCount, coveragePct, momentumHistory
 */
export function useTeamReadiness(params?: { 
  sortBy?: 'name' | 'closestWins'; 
  timeWindow?: string;
  limit?: number;
  pillar?: string;
}) {
  return useQuery({
    queryKey: ['mission-map', 'teams', params],
    queryFn: () => orgApi.getTeams(params),
    staleTime: 2 * 60 * 1000, // 2 minutes
  });
}

/**
 * Fetch organization-wide summary
 * V2: Includes readinessDistribution, closestWinsCount, coveragePct, vitality, momentumHistory
 */
export function useMissionMapSummary(params?: { timeWindow?: string; pillar?: string }) {
  return useQuery({
    queryKey: ['mission-map', 'summary', params],
    queryFn: () => orgApi.getSummary(params),
    staleTime: 2 * 60 * 1000,
  });
}

/**
 * Fetch org-level upgrade recommendations
 * Aggregates upgrade recommendations across all services, with spotlight decoration.
 */
export function useOrgRecommendations(params?: { pillar?: string; focusMode?: string }) {
  return useQuery({
    queryKey: ['mission-map', 'recommendations', params],
    queryFn: () => orgApi.getRecommendations(params),
    staleTime: 2 * 60 * 1000, // 2 minutes
  });
}

