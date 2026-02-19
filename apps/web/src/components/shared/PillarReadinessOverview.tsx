// apps/web/src/components/shared/PillarReadinessOverview.tsx
// Per-pillar aggregate readiness bars for the Mission Map.
// Shows how "charged" each pillar is org-wide without naming teams.
// Pure renderer — receives all data via props, no hooks or domain logic.

import { cn } from '@/lib/utils';
import { ReadinessSpine, type ReadinessDistribution } from './ReadinessSpine';
import { InfoTooltip } from '@/components/ui/tooltip';
import { ManualEntryLink } from './ManualEntryLink';

interface PillarReadinessOverviewProps {
  /** Per-pillar readiness distributions (pre-aggregated by caller) */
  distributions: Record<string, ReadinessDistribution>;
  /** Pillar ID → display name mapping */
  pillarNames: Map<string, string>;
  /** Ordered pillar IDs (YAML position = display contract) */
  pillarOrder: string[];
  /** Pillar ID → description mapping (shown as tooltip next to pillar name) */
  pillarDescriptions?: Map<string, string>;
  /** Total team count — shown once at top, avoids per-row repetition */
  totalTeams?: number;
  /** Additional className */
  className?: string;
}

/**
 * PillarReadinessOverview — one ReadinessSpine bar per pillar.
 *
 * Answers the org leader question: "How charged is each pillar across the fleet?"
 * without revealing per-team data (no league table, no police hat).
 *
 * Renders nothing when pillarOrder is empty or distributions is empty.
 */
export function PillarReadinessOverview({
  distributions,
  pillarNames,
  pillarOrder,
  pillarDescriptions,
  totalTeams,
  className,
}: PillarReadinessOverviewProps) {
  if (pillarOrder.length === 0 || Object.keys(distributions).length === 0) {
    return null;
  }

  return (
    <div className={cn('bg-card rounded-xl border border-border p-6 space-y-4', className)}>
      {totalTeams !== undefined && (
        <span className="text-xs text-muted-foreground">
          {totalTeams} team{totalTeams !== 1 ? 's' : ''}
        </span>
      )}
      {pillarOrder.map(pillarId => {
        const dist = distributions[pillarId];
        const name = pillarNames.get(pillarId);
        if (!dist || !name) return null;

        const total = dist.flightReady + dist.preFlight + dist.telemetryMissing;
        if (total === 0) return null;

        return (
          <div key={pillarId} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-sm font-medium text-foreground">
                <ManualEntryLink target={{ type: 'pillar', id: pillarId }}>
                  {name}
                </ManualEntryLink>
                {pillarDescriptions?.get(pillarId) && (
                  <InfoTooltip content={pillarDescriptions.get(pillarId)!} />
                )}
              </span>
              {totalTeams === undefined && (
                <span className="text-xs text-muted-foreground">
                  {total} team{total !== 1 ? 's' : ''}
                </span>
              )}
            </div>
            <ReadinessSpine
              distribution={dist}
              variant="mini"
              showLabels={false}
              showCounts={false}
            />
            {/* Counts legend — compact inline */}
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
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
