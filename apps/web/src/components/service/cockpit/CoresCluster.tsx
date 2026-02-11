// apps/web/src/components/service/cockpit/CoresCluster.tsx
// Cores section — iconic badge grid for the Cockpit Header
//
// Displays all Cores as a grid of iconic badges.
// Earned cores are "lit up", unearned cores show dim outlines.
// The full possibility space is always visible.

import { Shield } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CoreBadge } from './CoreBadge';
import type { Core } from '@ground-control/shared';

interface CoresClusterProps {
  cores: Core[];
  totalAvailable: number;
  /** Number of cores required for Flight Ready (from backend) */
  totalRequired: number;
  /** Earned → view evidence/details */
  onViewDetails?: (core: Core) => void;
  /** Not Earned → view upgrade path */
  onViewUpgradePath?: (core: Core) => void;
  /** Telemetry Missing → connect signals */
  onConnectTelemetry?: (core: Core) => void;
  className?: string;
}

/**
 * Sort cores: earned first, then by title
 */
function sortCores(cores: Core[]): Core[] {
  return [...cores].sort((a, b) => {
    if (a.state === 'earned' && b.state !== 'earned') return -1;
    if (a.state !== 'earned' && b.state === 'earned') return 1;
    return a.title.localeCompare(b.title);
  });
}

/**
 * Grid columns class based on core count:
 * 1-3: single row (3 cols)
 * 4-6: two rows (3 cols) — e.g. 6 cores = 3×2 grid
 * 7-9: three rows (3 cols)
 */
function getGridClass(count: number): string {
  if (count <= 2) return 'grid-cols-2';
  return 'grid-cols-3';
}

/**
 * CoresCluster — iconic badge grid for the Cockpit Header.
 *
 * Replaces the old Foundation dots with distinct, recognizable icon badges.
 * Each Core is a compact visual unit: icon + label, earned or dim.
 * The full possibility space is always visible — creating a natural pull
 * toward completion.
 */
export function CoresCluster({
  cores,
  totalAvailable,
  totalRequired,
  onViewDetails,
  onViewUpgradePath,
  onConnectTelemetry,
  className,
}: CoresClusterProps) {
  const earnedRequiredCount = cores.filter(c => c.state === 'earned' && c.requiredForReadiness).length;
  const sortedCores = sortCores(cores);

  return (
    <div className={cn('flex-1 min-w-[150px] pl-6 flex flex-col', className)}>
      {/* Header */}
      <div className="flex items-center gap-2 mb-3">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground uppercase tracking-wide">
          <Shield className="h-3.5 w-3.5 text-sky-400/60" />
          Cores
        </span>
        {totalAvailable > 0 && (
          <span className="text-xs">
            <span className="text-foreground">{earnedRequiredCount}</span>
            <span className="text-muted-foreground/60"> of {totalRequired} required</span>
          </span>
        )}
      </div>

      {/* Badge grid — centered within column */}
      {cores.length > 0 ? (
        <div className={cn(
          'grid gap-x-2 gap-y-1 place-items-center mx-auto',
          getGridClass(sortedCores.length),
        )}>
          {sortedCores.map(core => (
            <CoreBadge
              key={core.id}
              core={core}
              onViewDetails={onViewDetails}
              onViewUpgradePath={onViewUpgradePath}
              onConnectTelemetry={onConnectTelemetry}
            />
          ))}
        </div>
      ) : (
        <div className="text-xs text-muted-foreground/60">
          No cores configured.
        </div>
      )}
    </div>
  );
}
