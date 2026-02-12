// apps/web/src/hooks/useFlightManual.ts
// Flight Manual URL state hook — parses manual target from URL, provides open/close

import { useCallback, useMemo } from 'react';
import { useViewState } from './useViewState';

// ─────────────────────────────────────────────────────────────────
// Manual target types
// ─────────────────────────────────────────────────────────────────

export type ManualTargetType = 'pillar' | 'rulepack' | 'rule' | 'legend';

export interface ManualTarget {
  type: ManualTargetType;
  id: string;
}

// ─────────────────────────────────────────────────────────────────
// URL parsing helpers (exported for unit testing)
// ─────────────────────────────────────────────────────────────────

const VALID_TYPES: ManualTargetType[] = ['pillar', 'rulepack', 'rule', 'legend'];

/**
 * Parse manual target string from URL param.
 * Format: "type:id" (e.g., "rulepack:ci_performance")
 * Returns null for invalid patterns — NO FALLBACK.
 */
export function parseManualTarget(raw: string | undefined): ManualTarget | null {
  if (!raw) return null;

  const colonIndex = raw.indexOf(':');
  if (colonIndex === -1) return null;

  const type = raw.slice(0, colonIndex) as ManualTargetType;
  const id = raw.slice(colonIndex + 1);

  if (!VALID_TYPES.includes(type)) return null;
  if (!id) return null;

  return { type, id };
}

/**
 * Build manual target string for URL param.
 * Inverse of parseManualTarget.
 */
export function buildManualTarget(target: ManualTarget): string {
  return `${target.type}:${target.id}`;
}

// ─────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────

export function useFlightManual() {
  const { manualTarget, manualTab, manualQ, isManualOpen, openManual: openManualRaw, closeManual, setState } = useViewState();

  const currentTarget = useMemo(
    () => parseManualTarget(manualTarget),
    [manualTarget],
  );

  const openManual = useCallback((target: ManualTarget, tab?: 'standard' | 'legend') => {
    openManualRaw(buildManualTarget(target), tab);
  }, [openManualRaw]);

  /** Navigate within the manual (update target without closing) */
  const navigateManual = useCallback((target: ManualTarget) => {
    setState({ manual: buildManualTarget(target) });
  }, [setState]);

  /** Update manual search query */
  const setManualSearch = useCallback((query: string) => {
    setState({ manualQ: query || undefined });
  }, [setState]);

  return {
    isOpen: isManualOpen,
    currentTarget,
    currentTab: manualTab as 'standard' | 'legend',
    searchQuery: manualQ,
    openManual,
    closeManual,
    navigateManual,
    setManualSearch,
  };
}
