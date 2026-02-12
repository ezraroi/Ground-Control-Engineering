// apps/web/src/components/service/cockpit/TrajectoryCluster.tsx
// Flight Deck - Trajectory Cluster (momentum instruments, P-M1: smallest rightmost cluster)

import { cn } from '@/lib/utils';
import { MomentumDisplay } from '@/components/shared/MomentumDisplay';
import { TRAJECTORY_ICON, TRAJECTORY_SECTION_LABEL, SPARKLINE_SIZES } from '@/lib/momentum-visuals';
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
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide mb-3">
        <TRAJECTORY_ICON className="h-3.5 w-3.5" />
        {TRAJECTORY_SECTION_LABEL}
      </div>

      {/* Momentum display — tooltipText provided by backend */}
      <MomentumDisplay
        momentum={momentum}
        variant="full"
        sparklineWidth={SPARKLINE_SIZES.full.width}
        sparklineHeight={SPARKLINE_SIZES.full.height}
      />
    </div>
  );
}

export default TrajectoryCluster;
