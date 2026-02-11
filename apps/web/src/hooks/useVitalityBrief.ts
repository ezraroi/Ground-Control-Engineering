// apps/web/src/hooks/useVitalityBrief.ts
// Altitude-aware hook for fetching vitality brief data

import { useQuery } from '@tanstack/react-query';
import { orgApi, teamsApi } from '@/lib/api';
import type { VitalityBrief } from '@/lib/api';
import { useAltitude } from './useAltitude';

// Re-export types for consumers
export type { VitalityBrief, VitalityCircuitInfo, VitalityServiceItem } from '@/lib/api';

interface UseVitalityBriefOptions {
  enabled?: boolean;
}

/**
 * Fetch vitality brief — altitude-aware.
 * Org: orgApi.getVitalityBrief
 * Team: teamsApi.getVitalityBrief (teamId from route)
 * Not available at service altitude.
 */
export function useVitalityBrief(
  state: 'degrading' | 'down' | null,
  options: UseVitalityBriefOptions = {},
) {
  const { altitude, entityId } = useAltitude();
  const { enabled = true } = options;

  return useQuery<VitalityBrief>({
    queryKey: ['vitality-brief', altitude, entityId, state],
    queryFn: () => {
      if (!state) throw new Error('State is required');
      switch (altitude) {
        case 'team':
          return teamsApi.getVitalityBrief(entityId!, state);
        default:
          return orgApi.getVitalityBrief(state);
      }
    },
    // Not available at service altitude
    enabled: enabled && !!state && altitude !== 'service' && (altitude === 'org' || !!entityId),
    staleTime: 30_000, // 30 seconds
  });
}
