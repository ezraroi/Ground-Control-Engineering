// apps/web/src/hooks/useSpotlight.ts
// React Query hooks for spotlight data
// - useSpotlightBrief: Focus brief data (for Focus Area Drawer)
// - useSpotlightServices: Services affected by spotlight (for inline list)
//
// Note: The active spotlight card is now embedded in the org deck response
// (GET /org/recommendations) as a polymorphic card with kind: 'spotlight'.
// See useMissionMap.ts and MissionMapView.tsx.

import { useQuery } from '@tanstack/react-query';
import {
  orgApi,
  type SpotlightCardSummary,
  type SpotlightBrief,
  type SpotlightServicesResponse,
} from '@/lib/api';

/**
 * Fetch spotlight brief data for Focus Area Drawer
 * Returns spotlight metadata, top upgrade, and matched protocols
 *
 * @param spotlightId - Spotlight identifier (null = disabled)
 */
export function useSpotlightBrief(spotlightId: string | null) {
  return useQuery({
    queryKey: ['spotlight', 'brief', spotlightId],
    queryFn: () => orgApi.getSpotlightBrief(spotlightId!),
    enabled: !!spotlightId,
    staleTime: 60 * 1000,
  });
}

/**
 * Fetch services affected by spotlight scope
 * Returns paginated list of services with status summary (offset-only, optional q search)
 *
 * @param spotlightId - Spotlight identifier (null = disabled)
 * @param options - Query options
 * @param options.enabled - Whether to enable the query (default: true)
 * @param options.limit - Number of services to fetch (default: 50)
 * @param options.offset - Offset for pagination (default: 0)
 * @param options.q - Search filter (service name or team name substring)
 */
export function useSpotlightServices(
  spotlightId: string | null,
  options?: {
    enabled?: boolean;
    limit?: number;
    offset?: number;
    q?: string;
  }
) {
  const { enabled = true, limit = 50, offset = 0, q } = options ?? {};

  return useQuery({
    queryKey: ['spotlight', 'services', spotlightId, { limit, offset, q }],
    queryFn: () => orgApi.getSpotlightServices(spotlightId!, { limit, offset, q }),
    enabled: !!spotlightId && enabled,
    staleTime: 60 * 1000,
  });
}

export type { SpotlightCardSummary, SpotlightBrief, SpotlightServicesResponse };
