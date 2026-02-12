// apps/web/src/hooks/useProtocols.ts
// Protocol data hook — fetches extended config, builds tree, provides search

import { useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { configApi, type PillarConfig, type ProtocolDefinition, type ProtocolRuleMeta } from '@/lib/api';
import type { ManualTarget } from './useFlightManual';

// ─────────────────────────────────────────────────────────────────
// Protocol tree types
// ─────────────────────────────────────────────────────────────────

export interface ProtocolTreePillar {
  id: string;
  name: string;
  description: string;
  rulepacks: ProtocolDefinition[];
}

export interface SearchResult {
  type: 'pillar' | 'rulepack' | 'rule';
  id: string;
  label: string;
  parentLabel?: string;
  score: number;
}

// ─────────────────────────────────────────────────────────────────
// Client-side search (exported for unit testing)
// ─────────────────────────────────────────────────────────────────

/**
 * Simple client-side search across protocol tree.
 * Matches against name, description, rationale, rule names.
 * Returns results sorted by relevance score.
 */
export function searchProtocols(
  pillars: PillarConfig[],
  protocols: ProtocolDefinition[],
  query: string,
): SearchResult[] {
  if (!query.trim()) return [];

  const q = query.toLowerCase().trim();
  const results: SearchResult[] = [];

  // Search pillars
  for (const pillar of pillars) {
    const score = scoreMatch(q, pillar.name, pillar.description);
    if (score > 0) {
      results.push({ type: 'pillar', id: pillar.id, label: pillar.name, score });
    }
  }

  // Search rulepacks and their rules
  for (const protocol of protocols) {
    const rpScore = scoreMatch(q, protocol.name, protocol.description, protocol.rationale);
    if (rpScore > 0) {
      const pillar = pillars.find(p => p.id === protocol.pillarId);
      results.push({
        type: 'rulepack',
        id: protocol.id,
        label: protocol.name,
        parentLabel: pillar?.name,
        score: rpScore,
      });
    }

    for (const rule of protocol.rules) {
      const ruleScore = scoreMatch(q, rule.name, rule.criteria ?? '');
      if (ruleScore > 0) {
        results.push({
          type: 'rule',
          id: rule.ruleId,
          label: rule.name,
          parentLabel: protocol.name,
          score: ruleScore,
        });
      }
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

function scoreMatch(query: string, ...fields: string[]): number {
  let score = 0;
  for (const field of fields) {
    const lower = field.toLowerCase();
    if (lower === query) {
      score += 100; // Exact match
    } else if (lower.startsWith(query)) {
      score += 75; // Prefix match
    } else if (lower.includes(query)) {
      score += 50; // Substring match
    }
  }
  return score;
}

// ─────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────

export function useProtocols() {
  const pillarsQuery = useQuery({
    queryKey: ['config', 'pillars'],
    queryFn: () => configApi.getPillars(),
    staleTime: Infinity, // Config is static
  });

  const protocolsQuery = useQuery({
    queryKey: ['config', 'rulepacks'],
    queryFn: () => configApi.getRulepacks(),
    staleTime: Infinity,
  });

  const pillars = pillarsQuery.data?.data ?? [];
  const protocols = protocolsQuery.data?.data ?? [];

  /** Protocol tree: pillars with nested rulepacks */
  const protocolTree = useMemo<ProtocolTreePillar[]>(() => {
    if (!pillars.length || !protocols.length) return [];

    return pillars.map(pillar => ({
      id: pillar.id,
      name: pillar.name,
      description: pillar.description,
      rulepacks: protocols.filter(rp => rp.pillarId === pillar.id),
    }));
  }, [pillars, protocols]);

  /** Resolve a ManualTarget to its full definition */
  const getProtocol = useCallback((target: ManualTarget): ProtocolDefinition | PillarConfig | ProtocolRuleMeta | null => {
    switch (target.type) {
      case 'pillar':
        return pillars.find(p => p.id === target.id) ?? null;
      case 'rulepack':
        return protocols.find(rp => rp.id === target.id) ?? null;
      case 'rule': {
        for (const rp of protocols) {
          const rule = rp.rules.find(r => r.ruleId === target.id);
          if (rule) return rule;
        }
        return null;
      }
      default:
        return null;
    }
  }, [pillars, protocols]);

  /** Find the parent rulepack of a rule */
  const getRulepackForRule = useCallback((ruleId: string): ProtocolDefinition | null => {
    return protocols.find(rp => rp.rules.some(r => r.ruleId === ruleId)) ?? null;
  }, [protocols]);

  /** Client-side search */
  const search = useCallback((query: string): SearchResult[] => {
    return searchProtocols(pillars, protocols, query);
  }, [pillars, protocols]);

  return {
    protocolTree,
    protocols,
    pillars,
    getProtocol,
    getRulepackForRule,
    search,
    isLoading: pillarsQuery.isLoading || protocolsQuery.isLoading,
  };
}
