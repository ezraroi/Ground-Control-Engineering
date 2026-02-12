// apps/web/src/components/team/HuddleHeader.tsx
// V3 Squad Console - Huddle Header orientation panel (Squadron Dashboard)

import { Target, AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ReadinessSpine } from '@/components/shared/ReadinessSpine';
import { MomentumDisplay } from '@/components/shared/MomentumDisplay';
import { CelebrationStrip } from '@/components/shared/CelebrationStrip';
import { ClosestWinsMetric } from '@/components/shared/ClosestWinsMetric';
import { FleetCoverageIndicator } from '@/components/shared/FleetCoverageIndicator';
import { TRAJECTORY_ICON, TRAJECTORY_SECTION_LABEL, SPARKLINE_SIZES } from '@/lib/momentum-visuals';
import { TeamPillarReadiness } from './TeamPillarReadiness';
import type { TeamHuddle } from '@/hooks/useTeams';
import type { TeamVitality } from '@ground-control/shared';

interface HuddleHeaderProps {
  /** Team huddle data */
  huddle: TeamHuddle;
  /** Team vitality data — always passed, Circuits Attention is always visible */
  vitality?: TeamVitality;
  /** Click handler for Closest Wins action */
  onOpenClosestWins?: () => void;
  /** Click handler for Top Blocker action */
  onOpenTopBlocker?: () => void;
  /** Click handler for Vitality drawer */
  onOpenVitalityDrawer?: (state: 'degrading' | 'down') => void;
  /** Additional className */
  className?: string;
}

/**
 * HuddleHeader — Squadron Dashboard orientation panel.
 *
 * Layout (instrument dashboard):
 * ┌─────────────────────────────────────────────────────────────────┐
 * │ HUDDLE                        ● N services · X% coverage       │
 * ├─────────────────────────────────────────────────────────────────┤
 * │ [Overall Readiness Spine — full width bar]                     │
 * ├──────────────────────────────┬──────────────────────────────────┤
 * │ Pillar Readiness             │ Closest Wins                    │
 * │  (per-pillar mini spines)    │ Trajectory                      │
 * ├──────────────────────────────┴──────────────────────────────────┤
 * │ Circuits Need Attention (always visible)                       │
 * ├────────────────────────────────────────────────────────────────│
 * │ Main Blocker                                                   │
 * └─────────────────────────────────────────────────────────────────┘
 */
export function HuddleHeader({
  huddle,
  vitality,
  onOpenClosestWins,
  onOpenTopBlocker,
  onOpenVitalityDrawer,
  className,
}: HuddleHeaderProps) {
  const {
    readinessDistribution,
    totalServices,
    closestWinsCount,
    coveragePct,
    topBlocker,
    momentum,
    pillarReadiness,
    coachingLabels,
  } = huddle;

  return (
    <div className={cn('p-6 bg-card rounded-lg border border-border', className)}>
      {/* Section header */}
      <div className="flex items-center gap-2 mb-4">
        <Target className="h-5 w-5 text-primary" />
        <h2 className="text-lg font-semibold tracking-tight">Huddle</h2>
        <FleetCoverageIndicator
          totalServices={totalServices}
          coveragePct={coveragePct}
          vocabulary={coachingLabels.signalCoverage}
          className="ml-auto"
        />
      </div>

      {/* Overall Readiness Spine */}
      <div className="mb-6">
        <ReadinessSpine
          distribution={readinessDistribution}
          variant="full"
          showLabels={true}
          showCounts={true}
        />
      </div>

      {/* Instrument Panel: Pillar Readiness + Metrics side-by-side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Left column — Pillar Readiness */}
        <TeamPillarReadiness pillarReadiness={pillarReadiness} />

        {/* Right column — Closest Wins + Trajectory */}
        <div className="space-y-4">
          {/* Closest Wins */}
          <ClosestWinsMetric
            count={closestWinsCount}
            label={coachingLabels.closestWins.label}
            shortDescription={coachingLabels.closestWins.shortDescription}
            description={coachingLabels.closestWins.description}
            onClick={closestWinsCount > 0 && onOpenClosestWins ? onOpenClosestWins : undefined}
          />

          {/* Trajectory */}
          <div className="flex items-center gap-4 px-4 py-3 bg-secondary/20 rounded-md">
            <div className="flex items-center gap-2 text-muted-foreground">
              <TRAJECTORY_ICON className="h-4 w-4" />
              <span className="text-xs uppercase tracking-wide">{TRAJECTORY_SECTION_LABEL}</span>
            </div>
            <MomentumDisplay
              momentum={momentum}
              variant="full"
              sparklineWidth={SPARKLINE_SIZES.full.width}
              sparklineHeight={SPARKLINE_SIZES.full.height}
              className="flex-row items-center gap-2"
            />
          </div>
        </div>
      </div>

      {/* Circuits Need Attention — always visible */}
      {vitality && (
        <VitalityAttentionSection
          vitality={vitality}
          onOpenDrawer={onOpenVitalityDrawer}
        />
      )}

      {/* Main Blocker */}
      {topBlocker && (
        <div className={cn('p-4 bg-secondary/30 rounded-md border border-border/50', vitality && 'mt-4')}>
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-amber-500 mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm font-medium">Main Blocker</span>
                <span className="text-xs text-muted-foreground px-2 py-0.5 bg-secondary rounded-full">
                  {topBlocker.affectedServicesCount} affected
                </span>
              </div>
              <p className="text-sm text-foreground">{topBlocker.title}</p>
              {(topBlocker.implication || topBlocker.remediation) && (
                <p className="text-xs text-muted-foreground mt-1">
                  {topBlocker.implication || topBlocker.remediation}
                </p>
              )}
              {onOpenTopBlocker && (
                <button
                  type="button"
                  onClick={onOpenTopBlocker}
                  className="text-sm text-primary hover:underline mt-2"
                >
                  View blocker →
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Vitality Attention Section
// ─────────────────────────────────────────────────────────────────

interface VitalityAttentionSectionProps {
  vitality: TeamVitality;
  onOpenDrawer?: (state: 'degrading' | 'down') => void;
}

function VitalityAttentionSection({ vitality, onOpenDrawer }: VitalityAttentionSectionProps) {
  const {
    servicesFullyNominalCount,
    totalServicesWithCircuits,
    degradingCount,
    downCount,
    allNominal: _allNominal,
    celebration,
  } = vitality;

  const totalAttention = degradingCount + downCount;

  // Open drawer with dominant state
  const handleClick = () => {
    if (!onOpenDrawer) return;
    // If more down than degrading, show down; otherwise show degrading
    const targetState = downCount > degradingCount ? 'down' : 'degrading';
    onOpenDrawer(targetState);
  };

  // Tier-aware celebration — shared strip, backend-owned text
  if (celebration) {
    return <CelebrationStrip celebration={celebration} />;
  }

  // No circuits need attention
  if (totalAttention === 0) {
    return null;
  }

  // Attention state: circuits need attention (matches Main Blocker style)
  return (
    <div className="p-4 bg-secondary/30 rounded-md border border-border/50">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-[hsl(var(--gc-preflight))] mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          {/* Header with label + affected badge (matches Main Blocker) */}
          <div className="flex items-center gap-2 mb-1">
            <span className="text-sm font-medium">Circuits Need Attention</span>
            <span className="text-xs text-muted-foreground px-2 py-0.5 bg-secondary rounded-full">
              {totalAttention} affected
            </span>
          </div>

          {/* Body content */}
          <p className="text-sm text-foreground">
            {totalAttention} circuit{totalAttention !== 1 ? 's' : ''} degrading or down
          </p>

          {/* Positive lead */}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-[hsl(var(--gc-flight-ready))]" />
            <span>
              {servicesFullyNominalCount} of {totalServicesWithCircuits} services fully nominal
            </span>
          </div>

          {/* Link at bottom (matches Main Blocker "View blocker →") */}
          {onOpenDrawer && (
            <button
              type="button"
              onClick={handleClick}
              className="text-sm text-primary hover:underline mt-2"
            >
              View circuits →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default HuddleHeader;
