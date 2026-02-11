// apps/web/src/hooks/useConfig.ts
// React Query hooks for config (pillars, rulepacks, focus modes, vocabulary)

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { configApi, type PillarConfig } from '@/lib/api';

/**
 * Fetch all pillars from the backend config
 */
export function usePillars() {
  return useQuery({
    queryKey: ['config', 'pillars'],
    queryFn: () => configApi.getPillars(),
    staleTime: 5 * 60 * 1000, // Config rarely changes, cache for 5 min
  });
}

/**
 * Fetch all rulepacks from the backend config
 */
export function useRulepacks() {
  return useQuery({
    queryKey: ['config', 'rulepacks'],
    queryFn: () => configApi.getRulepacks(),
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Pillar type for frontend use (with optional caption for UI display)
 */
export interface Pillar {
  id: string;
  name: string;
  description?: string;
  caption?: string; // Derived from description for compact display
}

/**
 * Transform backend pillar config to frontend-friendly format.
 * Array order from the API is the display contract (matches YAML position).
 */
export function transformPillars(pillars: PillarConfig[]): Pillar[] {
  return pillars.map(p => ({
    id: p.id,
    name: p.name,
    description: p.description,
    // Use first sentence of description as caption, or generate one
    caption: p.description?.split('.')[0] || p.name,
  }));
}

/**
 * Fetch focus mode definitions from backend
 * Replaces hardcoded FOCUS_MODE_LABELS in useViewState
 */
export function useFocusModes() {
  return useQuery({
    queryKey: ['config', 'focus-modes'],
    queryFn: async () => {
      const res = await configApi.getFocusModes();
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Fetch domain vocabulary from backend
 * Used for filter dropdowns and tooltips where labels are needed
 * without a specific resource response
 */
export function useVocabulary() {
  return useQuery({
    queryKey: ['config', 'vocabulary'],
    queryFn: () => configApi.getVocabulary(),
    staleTime: 10 * 60 * 1000, // Vocabulary changes very rarely
  });
}

/**
 * Resolve pillarId → pillarName from cached config.
 * Returns a stable Map built from the pillars config endpoint.
 * Zero-cost at render time — React Query serves from cache.
 */
export function usePillarLookup(): Map<string, string> {
  const { data } = usePillars();
  return useMemo(() => {
    const map = new Map<string, string>();
    if (data?.data) {
      for (const p of data.data) map.set(p.id, p.name);
    }
    return map;
  }, [data]);
}

/**
 * Resolve pillarId → pillarDescription from cached config.
 * Same cache as usePillarLookup — zero additional network cost.
 */
export function usePillarDescriptions(): Map<string, string> {
  const { data } = usePillars();
  return useMemo(() => {
    const map = new Map<string, string>();
    if (data?.data) {
      for (const p of data.data) {
        if (p.description) map.set(p.id, p.description);
      }
    }
    return map;
  }, [data]);
}
