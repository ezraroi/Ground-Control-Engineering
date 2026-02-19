// apps/web/src/components/team/TeamPillarReadiness.tsx
// Per-pillar readiness distribution panel for the Squad Console Huddle.
// Shows how "charged" each pillar is across the team's services.
// Pure renderer — receives all data via props, no hooks or domain logic.

import { cn } from '@/lib/utils';
import { ReadinessSpine } from '@/components/shared/ReadinessSpine';
import { InfoTooltip } from '@/components/ui/tooltip';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import type { PillarReadinessData } from '@ground-control/shared';

interface TeamPillarReadinessProps {
  /** Pre-computed pillar readiness data from TeamHuddle */
  pillarReadiness: PillarReadinessData;
  /** Additional className */
  className?: string;
}

/**
 * TeamPillarReadiness — one ReadinessSpine bar per pillar, scoped to team services.
 *
 * Answers the TL question: "Which pillars are my team strong/weak on?"
 * Similar pattern to PillarReadinessOverview but counts services (not teams).
 *
 * Renders nothing when there are no distributions or no pillars.
 */
export function TeamPillarReadiness({
  pillarReadiness,
  className,
}: TeamPillarReadinessProps) {
  const { distributions, pillarOrder, pillarNames, pillarDescriptions, totalServices } = pillarReadiness;

  if (pillarOrder.length === 0 || Object.keys(distributions).length === 0) {
    return null;
  }

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Pillar Readiness
        </span>
        <span className="text-xs text-muted-foreground">
          {totalServices} service{totalServices !== 1 ? 's' : ''}
        </span>
      </div>

      {pillarOrder.map(pillarId => {
        const dist = distributions[pillarId];
        const name = pillarNames[pillarId];
        if (!dist || !name) return null;

        const total = dist.flightReady + dist.preFlight + dist.telemetryMissing;
        if (total === 0) return null;

        return (
          <div key={pillarId} className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-sm font-medium text-foreground">
                <ManualEntryLink target={{ type: 'pillar', id: pillarId }}>
                  {name}
                </ManualEntryLink>
                {pillarDescriptions[pillarId] && (
                  <InfoTooltip content={pillarDescriptions[pillarId]} />
                )}
              </span>
            </div>
            <ReadinessSpine
              distribution={dist}
              variant="mini"
              showLabels={false}
              showCounts={false}
            />
            {/* Compact inline counts */}
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              {dist.flightReady > 0 && (
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--gc-flight-ready))]" />
                  {dist.flightReady}
                </span>
              )}
              {dist.preFlight > 0 && (
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--gc-preflight))]" />
                  {dist.preFlight}
                </span>
              )}
              {dist.telemetryMissing > 0 && (
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--gc-telemetry-missing))]" />
                  {dist.telemetryMissing}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
