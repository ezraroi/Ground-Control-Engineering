// apps/web/src/components/shared/FleetCoverageIndicator.tsx
// Ambient fleet context indicator showing service count, optional team count, and coverage.
// Used at both org (Mission Map header) and team (HuddleHeader) altitudes.
// One concept, one component, one look — coverage is context, not a coaching action.

import { cn } from '@/lib/utils';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import type { TopicVocabulary } from '@ground-control/shared';

interface FleetCoverageIndicatorProps {
  /** Total services in the fleet scope */
  totalServices: number;
  /** Signal coverage percentage (0-100) */
  coveragePct: number;
  /** Total teams — shown at org altitude only */
  totalTeams?: number;
  /** Backend-owned vocabulary for "signal coverage" topic */
  vocabulary: TopicVocabulary;
  /** Additional className */
  className?: string;
}

/**
 * FleetCoverageIndicator — ambient status line for fleet size and telemetry coverage.
 *
 * Renders a colored dot (teal at 100%, amber otherwise) + inline context text
 * + tooltip with backend-owned description. Visual weight is intentionally low:
 * coverage is reporting context, not a coaching instrument.
 *
 * All domain text comes from the backend vocabulary contract.
 */
export function FleetCoverageIndicator({
  totalServices,
  coveragePct,
  totalTeams,
  vocabulary,
  className,
}: FleetCoverageIndicatorProps) {
  const isFullCoverage = coveragePct === 100;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className={cn('flex items-center gap-2 text-sm text-muted-foreground cursor-default', className)}>
          <div className={cn(
            'w-2 h-2 rounded-full',
            isFullCoverage
              ? 'bg-[hsl(var(--gc-flight-ready))]'
              : 'bg-[hsl(var(--gc-preflight))]'
          )} />
          {totalServices} services
          {totalTeams !== undefined && ` · ${totalTeams} teams`}
          {' · '}{Math.round(coveragePct)}% {vocabulary.label.toLowerCase()}
        </div>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-xs max-w-[250px]">
        {vocabulary.description}
      </TooltipContent>
    </Tooltip>
  );
}
