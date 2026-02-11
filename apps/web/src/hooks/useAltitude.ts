// apps/web/src/hooks/useAltitude.ts
// Derives current view altitude from route params

import { useParams, useLocation } from 'react-router-dom';

export type Altitude = 'org' | 'team' | 'service';

export interface AltitudeContext {
  altitude: Altitude;
  entityId: string | undefined;
}

/**
 * Derive the current altitude (org / team / service) from the URL.
 * Used by drawer hooks and components to select the correct API endpoint.
 */
export function useAltitude(): AltitudeContext {
  const params = useParams<{ serviceId?: string; teamId?: string }>();
  const location = useLocation();

  // Service routes: /service/:serviceId
  if (params.serviceId || location.pathname.startsWith('/service/')) {
    return { altitude: 'service', entityId: params.serviceId };
  }

  // Team routes: /team/:teamId
  if (params.teamId || location.pathname.startsWith('/team/')) {
    return { altitude: 'team', entityId: params.teamId };
  }

  // Default: org (Mission Map at /)
  return { altitude: 'org', entityId: undefined };
}
