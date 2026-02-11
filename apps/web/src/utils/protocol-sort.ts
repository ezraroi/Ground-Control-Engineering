// apps/web/src/utils/protocol-sort.ts
// Pure client-side sort utility for protocol summaries.
// No React dependency — usable in useMemo, tests, or anywhere else.

import type { ProtocolSummary, ProtocolSort } from '@ground-control/shared';

// ── Rank maps for effort/impact sort ──

const EFFORT_RANK: Record<string, number> = { SMALL: 1, MODERATE: 2, SIGNIFICANT: 3 };
const IMPACT_RANK: Record<string, number> = { HIGH: 1, MEDIUM: 2, LOW: 3 };

// ── Priority rank (mirrors original backend logic) ──

function getProtocolPriority(protocol: ProtocolSummary): number {
  if (protocol.state === 'telemetry_missing') return 1;
  if (protocol.state === 'below' && protocol.achievementType === 'CIRCUIT') return 2;
  if (protocol.state === 'below') return 3;
  return 4; // met
}

// ── Sort comparators ──

function byPriority(a: ProtocolSummary, b: ProtocolSummary): number {
  const aPriority = getProtocolPriority(a);
  const bPriority = getProtocolPriority(b);
  if (aPriority !== bPriority) return aPriority - bPriority;
  const aBlockers = a.blockerCount ?? 0;
  const bBlockers = b.blockerCount ?? 0;
  if (aBlockers !== bBlockers) return aBlockers - bBlockers;
  return a.name.localeCompare(b.name);
}

function byPillar(a: ProtocolSummary, b: ProtocolSummary): number {
  const aPillar = a.pillarId ?? '';
  const bPillar = b.pillarId ?? '';
  if (aPillar !== bPillar) return aPillar.localeCompare(bPillar);
  return a.name.localeCompare(b.name);
}

function byEffort(a: ProtocolSummary, b: ProtocolSummary): number {
  const aRank = EFFORT_RANK[a.topBlockerEffort ?? ''] ?? 99;
  const bRank = EFFORT_RANK[b.topBlockerEffort ?? ''] ?? 99;
  if (aRank !== bRank) return aRank - bRank;
  return a.name.localeCompare(b.name);
}

function byImpact(a: ProtocolSummary, b: ProtocolSummary): number {
  const aRank = IMPACT_RANK[a.topBlockerImpact ?? ''] ?? 99;
  const bRank = IMPACT_RANK[b.topBlockerImpact ?? ''] ?? 99;
  if (aRank !== bRank) return aRank - bRank;
  return a.name.localeCompare(b.name);
}

// ── Comparator lookup (OCP-friendly — add a new sort by adding an entry) ──

const SORT_COMPARATORS: Record<ProtocolSort, (a: ProtocolSummary, b: ProtocolSummary) => number> = {
  priority: byPriority,
  pillar: byPillar,
  effort: byEffort,
  impact: byImpact,
};

/**
 * Sort protocol summaries by the given sort mode.
 * Returns a new array — does not mutate the input.
 */
export function sortProtocols(
  protocols: ProtocolSummary[],
  sort: ProtocolSort,
): ProtocolSummary[] {
  const comparator = SORT_COMPARATORS[sort];
  return [...protocols].sort(comparator);
}
