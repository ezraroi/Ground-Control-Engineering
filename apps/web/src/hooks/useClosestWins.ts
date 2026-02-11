// apps/web/src/hooks/useClosestWins.ts
// Altitude-aware hook for fetching closest wins data

import { useQuery } from '@tanstack/react-query';
import { orgApi, teamsApi } from '@/lib/api';
import type { ClosestWinsResponse } from '@/lib/api';
import { useAltitude } from './useAltitude';

/**
 * Fetch closest wins services for the Closest Wins Drawer.
 * Altitude-aware: org calls orgApi, team calls teamsApi.
 * Not available at service altitude.
 */
export function useClosestWins(
  options: {
    enabled?: boolean;
    limit?: number;
    offset?: number;
    q?: string;
  } = {},
) {
  const { altitude, entityId } = useAltitude();
  const { enabled = true, limit = 30, offset = 0, q } = options;

  return useQuery<ClosestWinsResponse>({
    queryKey: ['closest-wins', altitude, entityId, limit, offset, q],
    queryFn: () => {
      switch (altitude) {
        case 'team':
          return teamsApi.getClosestWins(entityId!, { limit, offset, q });
        default:
          return orgApi.getClosestWins({ limit, offset, q });
      }
    },
    enabled: enabled && altitude !== 'service' && (altitude === 'org' || !!entityId),
    staleTime: 60_000,
  });
}
