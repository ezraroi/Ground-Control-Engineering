// apps/web/src/views/MissionMapView.tsx
// V2 Mission Map - Main organizational view
// Cultural focus: Coaching cockpit, not audit dashboard

import { Rocket, Sparkles, Shield, ArrowRight } from 'lucide-react';
import { TRAJECTORY_ICON, TRAJECTORY_SECTION_LABEL, SPARKLINE_SIZES } from '@/lib/momentum-visuals';
import { cn } from '@/lib/utils';
import { useMissionMapSummary, useTeamReadiness, useOrgRecommendations } from '@/hooks/useMissionMap';
import { usePillars, transformPillars, usePillarLookup, usePillarDescriptions } from '@/hooks/useConfig';
import { aggregatePillarReadiness } from '@/lib/pillar-readiness';
import { useViewState, parseDrawerContent } from '@/hooks/useViewState';
import {
  ViewShell,
  ReadinessSpine,
  MomentumDisplay,
  UpgradeDeck,
  TeamMatrix,
  CelebrationStrip,
  ClosestWinsMetric,
  PillarReadinessOverview,
  FleetCoverageIndicator,
} from '@/components/shared';
import { TelemetryDrawer, BriefDrawer } from '@/components/drawers';
import type { TelemetryTarget, BriefType } from '@/hooks/useViewState';

/**
 * Mission Map View
 * The organizational dashboard showing readiness overview,
 * strategic priorities (spotlight + upgrades), and team matrix
 */
export function MissionMapView() {
  // Mission Map (org view): Vitality OFF by default - operational health is optional context
  const { showVitality, isDrawerOpen, drawerContent, openDrawerReplace, timeframe, pillar, focus } = useViewState({
    defaults: { showVitality: false },
  });
  const parsedDrawer = parseDrawerContent(drawerContent);

  // Data fetching - V2: Real data from API, no more mocks
  // All hooks receive pillar filter and appropriate params from CommandBar state
  const { data: summary, isLoading: summaryLoading, error: summaryError } = useMissionMapSummary({ 
    timeWindow: timeframe, 
    pillar 
  });
  const { data: teamsData, isLoading: teamsLoading, error: teamsError } = useTeamReadiness({ 
    timeWindow: timeframe,
    pillar
  });
  const { data: recommendationsData, error: recommendationsError } = useOrgRecommendations({
    pillar,
    focusMode: focus
  });
  const { data: pillarsData } = usePillars();
  const pillarLookup = usePillarLookup();
  const pillarDescriptions = usePillarDescriptions();

  const pillars = pillarsData?.data ? transformPillars(pillarsData.data) : [];
  
  // Check for API errors - distinguish from empty data
  const teams = teamsData?.data ?? [];
  
  // Per-pillar aggregate readiness — org-wide "how charged is each pillar"
  // Scope to active pillar filter so non-filtered pillars don't appear as zero-count
  const activePillarIds = pillar
    ? pillars.filter(p => p.id === pillar).map(p => p.id)
    : pillars.map(p => p.id);
  const pillarDistributions = aggregatePillarReadiness(teams, activePillarIds);
  if (teamsError && !teamsLoading) {
    console.error('Failed to load teams data:', teamsError);
  }
  if (teamsData && !teamsData.data) {
    console.warn('Teams API returned response without data field - possible schema change');
  }

  // V2: Real readiness distribution from API (no more placeholders)
  const readinessDistribution = summary?.readinessDistribution ?? {
    flightReady: 0,
    preFlight: 0,
    telemetryMissing: 0,
  };
  
  // Log if summary exists but readiness distribution is missing (schema change warning)
  if (summary && !summary.readinessDistribution) {
    console.warn('Mission map summary missing readinessDistribution field - possible schema change');
  }

  // V2: Real coaching metrics from API
  // Note: Zeros are only used when summary is loaded but fields are undefined
  // During loading, summary itself is undefined so components show loading state
  const closestWins = summary?.closestWinsCount ?? 0;
  
  // Log if summary exists but expected fields are missing (schema change warning)
  if (summary && summary.closestWinsCount === undefined) {
    console.warn('Mission map summary missing closestWinsCount field - possible schema change');
  }
  if (summary?.vitality && summary.vitality.nominalCircuitsCount === undefined) {
    console.warn('Mission map summary missing vitality.nominalCircuitsCount - possible schema change');
  }

  // V2: Real momentum data from API (6 completed days, raw values)
  const momentum = summary?.momentum;

  // Org deck cards: polymorphic array of spotlight + recommendations (backend-composed)
  const deckCards = recommendationsData?.data ?? [];
  const spotlightCard = deckCards.find(c => c.kind === 'spotlight');
  if (recommendationsError) {
    console.error('Failed to load recommendations data:', recommendationsError);
  }
  if (recommendationsData && !recommendationsData.data) {
    console.warn('Recommendations API returned response without data field - possible schema change');
  }

  const isLoading = summaryLoading || teamsLoading;
  
  // Log summary errors
  if (summaryError && !summaryLoading) {
    console.error('Failed to load mission map summary:', summaryError);
  }

  return (
    <ViewShell variant="global" vitalityValue={showVitality}>
      {/* Main Content */}
      <div className="flex-1 container max-w-(--breakpoint-2xl) py-6 space-y-8">
        {/* Hero Section: Readiness Overview */}
        <section aria-labelledby="readiness-heading">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Rocket className="h-7 w-7 text-primary" />
              <div>
                <h1 id="readiness-heading" className="text-2xl font-bold">
                  Ground Control
                </h1>
                <p className="text-sm text-muted-foreground">Mission Map</p>
              </div>
            </div>
            {!isLoading && summary?.coachingLabels && (
              <FleetCoverageIndicator
                totalServices={summary.totalServices}
                totalTeams={summary.totalTeams}
                coveragePct={summary.coveragePct}
                vocabulary={summary.coachingLabels.signalCoverage}
              />
            )}
          </div>

          {/* Purpose Panel - Cultural Guardrail */}
          <PurposePanel className="mb-6" />

          {/* Readiness Spine */}
          <div className="bg-card rounded-xl border border-border p-6">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="text-lg font-semibold">Organization Readiness</h2>
              <span className="text-sm text-muted-foreground">
                {summary?.masteryPct !== undefined ? (
                  <>{summary.masteryPct.toFixed(0)}% Flight Ready</>
                ) : (
                  'Loading readines...'
                )}
              </span>
            </div>
            
            <ReadinessSpine
              distribution={readinessDistribution}
              variant="full"
              showLabels
              showCounts
            />

            {/* Instrument Cluster — situation (left) + action (right) */}
            <div className="grid grid-cols-1 md:grid-cols-[3fr_2fr] gap-6 mt-6 pt-6 border-t border-border">
              {/* Left: Pillar Readiness — per-pillar aggregate bars */}
              {activePillarIds.length > 0 && Object.keys(pillarDistributions).length > 0 && (
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-3">Pillar Readiness</h3>
                  <PillarReadinessOverview
                    distributions={pillarDistributions}
                    pillarNames={pillarLookup}
                    pillarDescriptions={pillarDescriptions}
                    pillarOrder={activePillarIds}
                    totalTeams={teams.length}
                    className="border-0 bg-transparent p-0"
                  />
                </div>
              )}

              {/* Right: Coaching action + trajectory */}
              <div className="flex flex-col gap-4">
                {summary?.coachingLabels && (
                  <ClosestWinsMetric
                    count={closestWins}
                    label={summary.coachingLabels.closestWins.label}
                    shortDescription={summary.coachingLabels.closestWins.shortDescription}
                    description={summary.coachingLabels.closestWins.description}
                    onClick={closestWins > 0 ? () => openDrawerReplace('brief:closest-wins:org') : undefined}
                  />
                )}

                {/* Momentum — secondary trailing indicator */}
                <div className="flex items-center gap-4 px-4 py-3 bg-secondary/20 rounded-md">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <TRAJECTORY_ICON className="h-4 w-4" />
                    <span className="text-xs uppercase tracking-wide">{TRAJECTORY_SECTION_LABEL}</span>
                  </div>
                  <MomentumDisplay
                    momentum={momentum}
                    variant="visual"
                    sparklineWidth={SPARKLINE_SIZES.visual.width}
                    sparklineHeight={SPARKLINE_SIZES.visual.height}
                  />
                </div>
              </div>
            </div>

            {/* Celebration strip — conditional hero banner, always visible when earned */}
            {summary?.vitality?.celebration && (
              <CelebrationStrip celebration={summary.vitality.celebration} />
            )}
          </div>
        </section>

        {/* V3: Vitality Layer (optional) - time-based state derivation */}
        {showVitality && summary?.vitality && (
          <section aria-labelledby="vitality-heading">
            <h2 id="vitality-heading" className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              Organization Vitality
            </h2>
            <div className="bg-card rounded-xl border border-border p-6">
              {summary.vitality.celebration ? (
                <CelebrationStrip
                  celebration={summary.vitality.celebration}
                  className="mt-0 pt-0 border-t-0"
                />
              ) : (
                <>
                  {/* V3: Vitality summary - current operational health (NOW, not trajectory) */}
                  <div className="mb-6">
                    <div className="text-3xl font-bold text-foreground">
                      {summary.vitality.nominalPct}%
                    </div>
                    <div className="text-sm text-muted-foreground">services fully nominal</div>
                  </div>
                  
                  <div className="grid grid-cols-3 gap-4">
                    <div className="text-center">
                      <div className="text-2xl font-bold text-[hsl(var(--gc-flight-ready))]">
                        {summary.vitality.nominalCircuitsCount}
                      </div>
                      <div className="text-xs text-muted-foreground">Nominal Circuits</div>
                    </div>
                    {/* Degrading - clickable to open drawer */}
                    <button
                      type="button"
                      onClick={() => summary.vitality.degradingCircuitsCount > 0 && openDrawerReplace('brief:vitality:degrading')}
                      disabled={summary.vitality.degradingCircuitsCount === 0}
                      className={cn(
                        "text-center rounded-lg p-2 transition-colors",
                        summary.vitality.degradingCircuitsCount > 0 && "hover:bg-[hsl(var(--gc-preflight))]/10 cursor-pointer"
                      )}
                    >
                      <div className="text-2xl font-bold text-[hsl(var(--gc-preflight))]">
                        {summary.vitality.degradingCircuitsCount}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Degrading Circuits
                        {summary.vitality.degradingCircuitsCount > 0 && (
                          <ArrowRight className="h-3 w-3 inline ml-1 opacity-50" />
                        )}
                      </div>
                    </button>
                    {/* Down - clickable to open drawer */}
                    <button
                      type="button"
                      onClick={() => summary.vitality.downCircuitsCount > 0 && openDrawerReplace('brief:vitality:down')}
                      disabled={summary.vitality.downCircuitsCount === 0}
                      className={cn(
                        "text-center rounded-lg p-2 transition-colors",
                        summary.vitality.downCircuitsCount > 0 && "hover:bg-[hsl(var(--gc-telemetry-missing))]/10 cursor-pointer"
                      )}
                    >
                      <div className="text-2xl font-bold text-[hsl(var(--gc-telemetry-missing))]">
                        {summary.vitality.downCircuitsCount}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Down Circuits
                        {summary.vitality.downCircuitsCount > 0 && (
                          <ArrowRight className="h-3 w-3 inline ml-1 opacity-50" />
                        )}
                      </div>
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* Suggested Upgrades Deck - Full Width */}
        <section aria-labelledby="upgrades-heading">
          <div className="flex items-center justify-between mb-4">
            <h2 id="upgrades-heading" className="text-lg font-semibold">
              Suggested Upgrades
            </h2>
            {spotlightCard && (
              <span className="text-sm text-muted-foreground">
                Org Focus: {spotlightCard.title}
              </span>
            )}
          </div>
          
          <UpgradeDeck
            cards={deckCards}
            onOpenSpotlight={(id) => openDrawerReplace(`brief:spotlight:${id}`)}
          />
        </section>

        {/* Team Matrix - Single surface, no sidebar */}
        <section aria-labelledby="team-matrix-heading">
          <h2 id="team-matrix-heading" className="text-lg font-semibold mb-4">
            Teams
          </h2>
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <TeamMatrix
              teams={teams}
              variant="full"
              maxHeight="600px"
            />
          </div>
        </section>
      </div>

      {/* Drawer Routing - Telemetry (Truth) or Brief (Meaning) */}
      {isDrawerOpen && parsedDrawer?.type === 'telemetry' && (
        <TelemetryDrawer
          target={parsedDrawer.target as TelemetryTarget}
          targetId={parsedDrawer.id}
        />
      )}
      {isDrawerOpen && parsedDrawer?.type === 'brief' && (
        <BriefDrawer
          briefType={parsedDrawer.target as BriefType}
          briefId={parsedDrawer.id}
          upgradeType={parsedDrawer.upgradeType}
        />
      )}
    </ViewShell>
  );
}

// ─────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────

/**
 * Purpose Panel - Cultural guardrail messaging
 * "Ground Control is coaching, not scoring."
 */
function PurposePanel({ className }: { className?: string }) {
  return (
    <div className={cn(
      'flex items-center gap-4 px-4 py-3 rounded-lg',
      'bg-primary/5 border border-primary/20',
      className
    )}>
      <Shield className="h-5 w-5 text-primary shrink-0" />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
        <span className="text-foreground/80">
          <strong className="text-foreground">Ground Control is a coaching cockpit—not a scoreboard.</strong>
        </span>
        <span className="text-muted-foreground">
          Every status is evidence-backed and fixable.
        </span>
        <span className="text-primary font-medium">
          Pick one of the closest wins for this week.
        </span>
      </div>
    </div>
  );
}

export default MissionMapView;
