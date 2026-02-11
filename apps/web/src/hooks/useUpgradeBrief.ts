// apps/web/src/hooks/useUpgradeBrief.ts
// Altitude-aware data fetching hooks for Upgrade Brief Drawer

import { useQuery } from '@tanstack/react-query';
import { orgApi, teamsApi, servicesApi } from '@/lib/api';
import type { RecommendationType, UpgradeBrief, UpgradeServicesResponse } from '@/lib/api';
import { useAltitude } from './useAltitude';

/**
 * Fetch upgrade brief — dispatches to the correct altitude API automatically.
 * Org: orgApi.getUpgradeBrief
 * Team: teamsApi.getUpgradeBrief (teamId from route)
 * Service: servicesApi.getUpgradeBrief (serviceId from route)
 */
export function useUpgradeBrief(
  recommendationKey: string | null,
  options: { type?: RecommendationType } = {},
) {
  const { altitude, entityId } = useAltitude();
  const { type } = options;

  return useQuery<UpgradeBrief>({
    queryKey: ['upgrade-brief', altitude, entityId, recommendationKey, type],
    queryFn: () => {
      switch (altitude) {
        case 'service':
          return servicesApi.getUpgradeBrief(entityId!, recommendationKey!, { type });
        case 'team':
          return teamsApi.getUpgradeBrief(entityId!, recommendationKey!, { type });
        default:
          return orgApi.getUpgradeBrief(recommendationKey!, { type });
      }
    },
    enabled: !!recommendationKey && (altitude === 'org' || !!entityId),
    staleTime: 60 * 1000, // 1 minute
  });
}

/**
 * Fetch affected services for upgrade (paginated) — altitude-aware.
 * Only available at org and team altitudes.
 */
export function useUpgradeServices(
  recommendationKey: string | null,
  options: {
    enabled?: boolean;
    limit?: number;
    offset?: number;
    q?: string;
    type?: RecommendationType;
  } = {},
) {
  const { altitude, entityId } = useAltitude();
  const { enabled = true, limit = 50, offset = 0, q, type } = options;

  return useQuery<UpgradeServicesResponse>({
    queryKey: ['upgrade-services', altitude, entityId, recommendationKey, limit, offset, q, type],
    queryFn: () => {
      switch (altitude) {
        case 'team':
          return teamsApi.getUpgradeServices(entityId!, recommendationKey!, { limit, offset, q, type });
        default:
          return orgApi.getUpgradeServices(recommendationKey!, { limit, offset, q, type });
      }
    },
    // Not available at service altitude
    enabled: enabled && !!recommendationKey && altitude !== 'service' && (altitude === 'org' || !!entityId),
    staleTime: 60 * 1000, // 1 minute
  });
}
