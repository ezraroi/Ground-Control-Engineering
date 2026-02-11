// apps/web/src/components/service/FlightReadinessStrip.tsx
// Flight Readiness Strip — compact progress bar replacing the Mastery Ladder
// Answers "how close am I to Flight Ready?" in one glance

import { cn } from '@/lib/utils';
import type { FlightReadiness } from '@/hooks/useServices';

interface FlightReadinessStripProps {
  flightReadiness: FlightReadiness;
  className?: string;
}

/**
 * FlightReadinessStrip — segmented progress bar with summary text
 *
 * Visual spec:
 * - Each segment = one protocol, 1-2px gap between
 * - Filled = teal accent, Unfilled = dark surface at 15%
 * - Summary: "6 of 10 protocols met · 4 below baseline"
 */
export function FlightReadinessStrip({ flightReadiness, className }: FlightReadinessStripProps) {
  const { totalProtocols, metCount, belowCount, isFlightReady } = flightReadiness;

  // Build segment array for the progress bar
  const segments = Array.from({ length: totalProtocols }, (_, i) => i < metCount);

  return (
    <div className={cn('p-6 bg-card rounded-lg border border-border', className)}>
      {/* Section header — CAPS subdued style matching other Flight Deck headers */}
      <h3 className="text-xs font-semibold tracking-widest text-muted-foreground uppercase mb-3">
        Flight Readiness
      </h3>

      {/* Segmented progress bar */}
      {totalProtocols > 0 ? (
        <div className="flex gap-[2px] mb-3" role="progressbar" aria-valuenow={metCount} aria-valuemax={totalProtocols}>
          {segments.map((isMet, idx) => (
            <div
              key={idx}
              className={cn(
                'h-[6px] rounded-sm flex-1 transition-colors',
                isMet
                  ? 'bg-[hsl(var(--gc-flight-ready))]'
                  : 'bg-muted/15',
                isFlightReady && 'bg-[hsl(var(--gc-flight-ready))]',
              )}
            />
          ))}
        </div>
      ) : (
        <div className="h-[6px] rounded-sm bg-muted/15 mb-3" />
      )}

      {/* Summary text */}
      <p className="text-sm">
        <span className="text-foreground">
          {metCount} of {totalProtocols} protocols met
        </span>
        <span className="text-muted-foreground mx-1.5">·</span>
        {isFlightReady ? (
          <span className="text-[hsl(var(--gc-flight-ready))] font-medium">Flight Ready</span>
        ) : (
          <span className="text-[hsl(var(--gc-preflight))]">
            {belowCount} below baseline
          </span>
        )}
      </p>
    </div>
  );
}

export default FlightReadinessStrip;
