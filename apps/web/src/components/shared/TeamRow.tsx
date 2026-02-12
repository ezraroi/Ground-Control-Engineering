// apps/web/src/components/shared/TeamRow.tsx
// V2 Team Row - Row component for Team Matrix with readiness and vitality
// Cultural focus: Closest Wins + Coverage (not Score)

import { ChevronRight, Users, Target, Eye, Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ReadinessSpine, type ReadinessDistribution } from './ReadinessSpine';
import { MomentumDisplay } from './MomentumDisplay';
import { SPARKLINE_SIZES } from '@/lib/momentum-visuals';
import { useViewState } from '@/hooks/useViewState';
import { useVocabulary } from '@/hooks/useConfig';
import type { ReadinessStatus, MomentumData, UpgradeRecommendation } from '@ground-control/shared';

interface TeamRowProps {
  /** Team data */
  team: {
    teamId: string;
    teamName: string;
    serviceCount: number;
    masteryCount: number;
    pillarReadiness: Record<string, ReadinessStatus>;
    circuitCount: number;
    circuitsDegradingCount: number;
    circuitsDownCount: number;
    /** V11: Curated coaching action per team */
    topUpgrade: UpgradeRecommendation | null;
  };
  /** Number of services that are 1 step from mastery */
  closestWins: number;
  /** Percentage of services with telemetry (evaluated) */
  coverage: number;
  /** Readiness distribution for this team */
  readinessDistribution: ReadinessDistribution;
  /** Momentum trajectory data */
  momentum?: MomentumData;
  /** Additional className */
  className?: string;
}

/**
 * Team Row component
 * Displays team summary in the Team Matrix
 * Focus: Closest Wins + Coverage (coaching metrics, not competitive scores)
 */
export function TeamRow({
  team,
  closestWins,
  coverage,
  readinessDistribution,
  momentum,
  className,
}: TeamRowProps) {
  const { navigateToTeam } = useViewState();
  const { data: vocabulary } = useVocabulary();
  const closestWinsLabel = vocabulary?.coachingTopics?.find(t => t.id === 'closestWins')?.shortDescription;
  const coverageLabel = vocabulary?.coachingTopics?.find(t => t.id === 'signalCoverage')?.shortDescription;

  const handleClick = () => {
    navigateToTeam(team.teamId);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'w-full flex items-center gap-4 px-4 py-3',
        'rounded-lg border border-border bg-card/50',
        'hover:bg-card hover:border-primary/30 transition-all',
        'text-left',
        className
      )}
    >
      {/* Team name & service count */}
      <div className="shrink-0 w-48">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium truncate">{team.teamName}</span>
        </div>
        <div className="text-xs text-muted-foreground mt-0.5">
          {team.serviceCount} service{team.serviceCount !== 1 ? 's' : ''}
        </div>
      </div>

      {/* Readiness mini-bar */}
      <div className="flex-1 min-w-0">
        <ReadinessSpine
          distribution={readinessDistribution}
          variant="mini"
          showLabels={false}
        />
      </div>

      {/* Closest Wins - services 1 step from mastery */}
      <div className="shrink-0 w-24 text-center">
        <div className="flex items-center justify-center gap-1">
          <Target className="h-3.5 w-3.5 text-[hsl(var(--gc-flight-ready))]" />
          <span className="text-lg font-semibold text-[hsl(var(--gc-flight-ready))]">
            {closestWins}
          </span>
        </div>
        {closestWinsLabel && <div className="text-xs text-muted-foreground">{closestWinsLabel}</div>}
      </div>

      {/* Coverage - % of services with telemetry */}
      <div className="shrink-0 w-20 text-center">
        <div className="flex items-center justify-center gap-1">
          <Eye className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-lg font-semibold">{coverage}%</span>
        </div>
        {coverageLabel && <div className="text-xs text-muted-foreground">{coverageLabel}</div>}
      </div>

      {/* Momentum (P-M8: sparkline + arrow only at org altitude) */}
      <div className="shrink-0 w-24">
        <MomentumDisplay
          momentum={momentum}
          variant="spark"
          sparklineWidth={SPARKLINE_SIZES.spark.width}
          sparklineHeight={SPARKLINE_SIZES.spark.height}
        />
      </div>

      {/* Top Upgrade — coaching action per team */}
      <div className="shrink-0 w-56 min-w-0">
        {team.topUpgrade ? (
          <div className="flex items-start gap-1.5 text-sm">
            <Wrench className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="font-medium truncate">{team.topUpgrade.title}</div>
              {team.topUpgrade.affectedServicesCount != null && (
                <div className="text-xs text-muted-foreground">
                  {team.topUpgrade.affectedServicesCount} service{team.topUpgrade.affectedServicesCount !== 1 ? 's' : ''}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="text-xs text-muted-foreground italic">No upgrades needed</div>
        )}
      </div>

      {/* Navigate arrow */}
      <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0" />
    </button>
  );
}

/**
 * Compact team row for inline display
 */
interface TeamRowCompactProps {
  teamId: string;
  teamName: string;
  serviceCount: number;
  closestWins: number;
  readyPct: number;
  className?: string;
  onClick?: () => void;
}

export function TeamRowCompact({
  teamId,
  teamName,
  serviceCount,
  closestWins,
  readyPct,
  className,
  onClick,
}: TeamRowCompactProps) {
  const { navigateToTeam } = useViewState();

  const handleClick = () => {
    if (onClick) {
      onClick();
    } else {
      navigateToTeam(teamId);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'flex items-center gap-3 px-3 py-2 rounded-md',
        'hover:bg-secondary/50 transition-colors text-left w-full',
        className
      )}
    >
      <span className="font-medium truncate flex-1">{teamName}</span>
      {closestWins > 0 && (
        <span className="text-xs text-[hsl(var(--gc-flight-ready))] flex items-center gap-1">
          <Target className="h-3 w-3" />
          {closestWins}
        </span>
      )}
      <span className="text-xs text-muted-foreground">
        {serviceCount} svc
      </span>
      <div
        className="w-12 h-1.5 rounded-full bg-muted overflow-hidden"
      >
        <div
          className="h-full bg-[hsl(var(--gc-flight-ready))] transition-all"
          style={{ width: `${readyPct}%` }}
        />
      </div>
    </button>
  );
}

export default TeamRow;
