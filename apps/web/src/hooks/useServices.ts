// apps/web/src/hooks/useServices.ts
// React Query hooks for services (Flight Deck)

import { useQuery } from '@tanstack/react-query';
import { servicesApi, orgApi } from '@/lib/api';
import type { FocusMode } from '@ground-control/shared';

// Re-export shared types for components
export type {
  ReadinessState,
  UpgradeType,
  ProtocolState,
  Core,
  Circuit,
  ServiceCockpit,
  NextBestUpgrade,
  FlightReadiness,
  ProtocolSummary,
  ProtocolRule,
  ProtocolDetail,
  ProtocolFilter,
  ProtocolSort,
  ServiceDeck,
} from '@ground-control/shared';

// ─────────────────────────────────────────────────────────────────
// Flight Deck (Service View) hooks
// ─────────────────────────────────────────────────────────────────

/**
 * Combined Flight Deck data - header, upgrade, readiness, protocols
 *
 * Returns all protocols with sort-support fields. Client-side filtering
 * and sorting derive the visible subset based on URL state — no refetch
 * on filter or sort toggle.
 */
export function useServiceDeck(
  serviceId: string,
  params?: {
    pillar?: string;
    focus?: FocusMode;
    timeframe?: '7d' | '30d' | '90d';
  }
) {
  return useQuery({
    queryKey: ['services', serviceId, 'deck', params],
    queryFn: () => servicesApi.getDeck(serviceId, params),
    enabled: !!serviceId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

/**
 * Detailed protocol view with rules
 * V2: Now uses real API endpoint
 */
export function useProtocolDetail(serviceId: string, protocolId: string) {
  return useQuery({
    queryKey: ['services', serviceId, 'protocol', protocolId],
    queryFn: () => servicesApi.getProtocolDetail(serviceId, protocolId),
    enabled: !!serviceId && !!protocolId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

// ─────────────────────────────────────────────────────────────────
// Evidence hook
// ─────────────────────────────────────────────────────────────────

/**
 * Get evidence data for a specific target (service-scoped)
 * V2: Uses real API endpoint
 */
export function useEvidence(
  serviceId: string,
  options: {
    targetType: 'rule' | 'check' | 'protocol' | 'service';
    targetId: string;
    timeframe?: '7d' | '30d' | '90d';
  }
) {
  return useQuery({
    queryKey: ['services', serviceId, 'evidence', options],
    queryFn: () => servicesApi.getEvidence(serviceId, options),
    enabled: !!serviceId && !!options.targetType && !!options.targetId,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Get org-level evidence (no serviceId) for Evidence Drawer from Mission Map
 * Used when drawer=rule:xxx or drawer=rulepack:xxx and no service context
 */
export function useOrgEvidence(
  targetType: 'rule' | 'protocol',
  targetId: string | null
) {
  return useQuery({
    queryKey: ['evidence', 'org', targetType, targetId],
    queryFn: () => orgApi.getEvidence({ targetType, targetId: targetId! }),
    enabled: !!targetId && (targetType === 'rule' || targetType === 'protocol'),
    staleTime: 60 * 1000,
  });
}
