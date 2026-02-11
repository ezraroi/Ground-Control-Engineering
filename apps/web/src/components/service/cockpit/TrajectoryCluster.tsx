// apps/web/src/components/service/cockpit/TrajectoryCluster.tsx
// Flight Deck - Trajectory Cluster (momentum instruments, P-M1: smallest rightmost cluster)

import { cn } from '@/lib/utils';
import { MomentumDisplay } from '@/components/shared/MomentumDisplay';
import type { MomentumData } from '@ground-control/shared';

interface TrajectoryClusterProps {
  momentum: MomentumData;
  className?: string;
}

/**
 * TrajectoryCluster - Momentum instruments for Cockpit Header
 *
 * Wraps MomentumDisplay with cluster styling.
 * tooltipText flows through MomentumData -> MomentumDisplay (P-M3 inspectability).
 */
export function TrajectoryCluster({ momentum, className }: TrajectoryClusterProps) {
  return (
    <div className={cn('min-w-[150px] shrink-0 pl-6', className)}>
      {/* Header */}
      <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-3">
        Trajectory
      </div>

      {/* Momentum display — tooltipText provided by backend */}
      <MomentumDisplay
        momentum={momentum}
        variant="full"
        sparklineWidth={100}
        sparklineHeight={28}
      />
    </div>
  );
}

export default TrajectoryCluster;
