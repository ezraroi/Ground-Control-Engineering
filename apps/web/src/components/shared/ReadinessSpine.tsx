// apps/web/src/components/shared/ReadinessSpine.tsx
// V2 Readiness Spine - Horizontal bar showing org/team readiness distribution

import { cn } from '@/lib/utils';
import { InfoTooltip } from '@/components/ui/tooltip';
import { useVocabulary } from '@/hooks/useConfig';
import type { ReadinessStatus } from '@ground-control/shared';

export interface ReadinessDistribution {
  flightReady: number;
  preFlight: number;
  telemetryMissing: number;
}

interface ReadinessSpineProps {
  /** Distribution of services across readiness states */
  distribution: ReadinessDistribution;
  /** Variant: 'full' for main view, 'mini' for team rows */
  variant?: 'full' | 'mini';
  /** Show labels inline */
  showLabels?: boolean;
  /** Show counts */
  showCounts?: boolean;
  /** Additional className */
  className?: string;
  /** Click handler for segments */
  onSegmentClick?: (state: ReadinessStatus) => void;
}

/**
 * Readiness Spine component
 * Visual representation of service distribution across mastery states
 */
export function ReadinessSpine({
  distribution,
  variant = 'full',
  showLabels = true,
  showCounts = true,
  className,
  onSegmentClick,
}: ReadinessSpineProps) {
  const { data: vocabulary } = useVocabulary();
  const total = distribution.flightReady + distribution.preFlight + distribution.telemetryMissing;
  
  if (total === 0) {
    return (
      <div className={cn('h-2 rounded-full bg-muted/50', className)}>
        <span className="sr-only">No services</span>
      </div>
    );
  }

  // Build label/description lookup from vocabulary, indexed by both
  // lowercase IDs (flight_ready) and uppercase ReadinessStatus (FLIGHT_READY)
  const readinessLookup: Record<string, { label: string; description: string }> = {};
  const READINESS_UPPER_MAP: Record<string, string> = {
    flight_ready: 'FLIGHT_READY',
    preflight: 'PRE_FLIGHT',
    telemetry_missing: 'TELEMETRY_MISSING',
  };
  if (vocabulary?.readinessStates) {
    for (const entry of vocabulary.readinessStates) {
      const data = { label: entry.label, description: entry.description };
      readinessLookup[entry.id] = data;
      const upper = READINESS_UPPER_MAP[entry.id];
      if (upper) readinessLookup[upper] = data;
    }
  }

  const allSegments: Array<{
    state: ReadinessStatus;
    count: number;
    pct: number;
    label: string;
    colorClass: string;
    tooltip?: string;
  }> = [
    {
      state: 'FLIGHT_READY' as const,
      count: distribution.flightReady,
      pct: (distribution.flightReady / total) * 100,
      label: readinessLookup['FLIGHT_READY']?.label ?? '',
      colorClass: 'bg-[hsl(var(--gc-flight-ready))]',
    },
    {
      state: 'PRE_FLIGHT' as const,
      count: distribution.preFlight,
      pct: (distribution.preFlight / total) * 100,
      label: readinessLookup['PRE_FLIGHT']?.label ?? '',
      colorClass: 'bg-[hsl(var(--gc-preflight))]',
    },
    {
      state: 'TELEMETRY_MISSING' as const,
      count: distribution.telemetryMissing,
      pct: (distribution.telemetryMissing / total) * 100,
      label: readinessLookup['TELEMETRY_MISSING']?.label ?? '',
      colorClass: 'bg-[hsl(var(--gc-telemetry-missing))]',
      tooltip: readinessLookup['TELEMETRY_MISSING']?.description,
    },
  ];

  const segments = allSegments.filter(s => s.count > 0);

  const isMini = variant === 'mini';
  const barHeight = isMini ? 'h-1.5' : 'h-3';

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* Bar */}
      <div
        className={cn('flex rounded-full overflow-hidden', barHeight)}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={distribution.flightReady}
        aria-label={`${distribution.flightReady} of ${total} services flight ready`}
      >
        {segments.map((segment, idx) => {
          const segmentClasses = cn(
            segment.colorClass,
            'transition-all hover:brightness-110',
            onSegmentClick && 'cursor-pointer',
            idx === 0 && 'rounded-l-full',
            idx === segments.length - 1 && 'rounded-r-full'
          );

          // Only render as button when onSegmentClick is provided
          // This prevents invalid nested buttons when used inside TeamRow
          if (onSegmentClick) {
            return (
              <button
                key={segment.state}
                type="button"
                className={segmentClasses}
                style={{ width: `${segment.pct}%` }}
                onClick={() => onSegmentClick(segment.state)}
                aria-label={`${segment.label}: ${segment.count} services (${segment.pct.toFixed(0)}%)`}
              />
            );
          }

          return (
            <div
              key={segment.state}
              className={segmentClasses}
              style={{ width: `${segment.pct}%` }}
              role="presentation"
              aria-label={`${segment.label}: ${segment.count} services (${segment.pct.toFixed(0)}%)`}
            />
          );
        })}
      </div>

      {/* Labels (only for full variant) */}
      {!isMini && showLabels && (
        <div className="flex justify-between text-xs">
          {segments.map(segment => (
            <div
              key={segment.state}
              className="flex items-center gap-1.5"
            >
              <div className={cn('w-2 h-2 rounded-full', segment.colorClass)} />
              <span className="text-muted-foreground">{segment.label}</span>
              {segment.tooltip && (
                <InfoTooltip content={segment.tooltip} />
              )}
              {showCounts && (
                <span className="font-medium text-foreground">{segment.count}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Calculate readiness distribution from mastery states
 */
export function calculateReadinessDistribution(
  masteryStates: Record<string, ReadinessStatus>[] | ReadinessStatus[]
): ReadinessDistribution {
  const distribution: ReadinessDistribution = {
    flightReady: 0,
    preFlight: 0,
    telemetryMissing: 0,
  };

  const states = Array.isArray(masteryStates[0])
    ? masteryStates
    : (masteryStates as ReadinessStatus[]);

  for (const item of states) {
    if (typeof item === 'string') {
      // Simple array of states
      switch (item) {
        case 'FLIGHT_READY':
          distribution.flightReady++;
          break;
        case 'PRE_FLIGHT':
          distribution.preFlight++;
          break;
        case 'TELEMETRY_MISSING':
          distribution.telemetryMissing++;
          break;
      }
    } else {
      // Record<pillarId, state> - use worst state per service
      const serviceStates = Object.values(item as Record<string, ReadinessStatus>);
      if (serviceStates.includes('TELEMETRY_MISSING')) {
        distribution.telemetryMissing++;
      } else if (serviceStates.includes('PRE_FLIGHT')) {
        distribution.preFlight++;
      } else if (serviceStates.every(s => s === 'FLIGHT_READY')) {
        distribution.flightReady++;
      }
    }
  }

  return distribution;
}

export default ReadinessSpine;
