// apps/web/src/components/service/cockpit/CircuitsCluster.tsx
// Circuits section — live health indicators for the Cockpit Header

import { Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CircuitIndicator } from './CircuitIndicator';
import type { Circuit } from '@ground-control/shared';

interface CircuitsClusterProps {
  circuits: Circuit[];
  onEvidenceClick?: (circuitId: string) => void;
  className?: string;
}

/**
 * Grid columns class based on circuit count:
 * 1-3: single column
 * 4-6: two columns
 * 7-9: three columns
 */
function getGridClass(count: number): string {
  if (count <= 3) return 'grid-cols-1';
  if (count <= 6) return 'grid-cols-2';
  return 'grid-cols-3';
}

/**
 * Sort circuits: DOWN first, then DEGRADING, then NOMINAL (alphabetically within each)
 */
function sortCircuits(circuits: Circuit[]): Circuit[] {
  const stateOrder: Record<Circuit['state'], number> = {
    down: 0,
    degrading: 1,
    nominal: 2,
  };

  return [...circuits].sort((a, b) => {
    const orderDiff = stateOrder[a.state] - stateOrder[b.state];
    if (orderDiff !== 0) return orderDiff;
    return a.title.localeCompare(b.title);
  });
}

/**
 * CircuitsCluster — live health indicator panel for the Cockpit Header.
 *
 * Displays Circuit indicators sorted by urgency (DOWN > DEGRADING > NOMINAL).
 * All-nominal celebration (Tier C) when every circuit is healthy.
 */
export function CircuitsCluster({ circuits, onEvidenceClick, className }: CircuitsClusterProps) {
  const nominalCount = circuits.filter(c => c.state === 'nominal').length;
  const degradingCount = circuits.filter(c => c.state === 'degrading').length;
  const downCount = circuits.filter(c => c.state === 'down').length;

  // allNominal removed — celebration is now handled by CockpitHeader
  const sortedCircuits = sortCircuits(circuits);

  // Limit visible circuits to 9, show overflow count
  const maxVisible = 9;
  const visibleCircuits = sortedCircuits.slice(0, maxVisible);
  const overflowCount = Math.max(0, sortedCircuits.length - maxVisible);
  const overflowNeedsAttention = sortedCircuits.slice(maxVisible).filter(c => c.state !== 'nominal').length;

  // Build state summary for header
  const stateSummary: string[] = [];
  if (downCount > 0) stateSummary.push(`${downCount} down`);
  if (degradingCount > 0) stateSummary.push(`${degradingCount} degrading`);
  if (nominalCount > 0) stateSummary.push(`${nominalCount} nominal`);

  return (
    <div className={cn('flex-1 min-w-[200px] pl-0 first:pl-0', className)} role="status" aria-label={`Circuits: ${stateSummary.join(', ')}`}>
      {/* Header */}
      <div className="flex items-center gap-2 mb-3">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground uppercase tracking-wide">
          <Zap className="h-3.5 w-3.5 text-violet-400/60" />
          Circuits
        </span>
        {circuits.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {stateSummary.join(' · ')}
          </span>
        )}
      </div>

      {/* Circuit grid */}
      {circuits.length > 0 ? (
        <div className={cn('grid gap-3', getGridClass(visibleCircuits.length))}>
          {visibleCircuits.map(circuit => (
            <CircuitIndicator
              key={circuit.id}
              circuit={circuit}
              onEvidenceClick={onEvidenceClick}
            />
          ))}
        </div>
      ) : (
        <div className="text-xs text-muted-foreground/60">
          No circuits configured.
        </div>
      )}

      {/* Overflow indicator */}
      {overflowCount > 0 && (
        <div className="mt-2 text-xs text-muted-foreground">
          +{overflowCount} more
          {overflowNeedsAttention > 0 && (
            <span className="text-[hsl(var(--gc-degrading))]">
              {' '}({overflowNeedsAttention} need attention)
            </span>
          )}
        </div>
      )}

      {/* Celebration removed — CircuitsCluster only knows about circuits.
         Tier-aware celebration is rendered by CockpitHeader which has cross-column awareness. */}
    </div>
  );
}
