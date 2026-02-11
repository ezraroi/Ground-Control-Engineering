// apps/web/src/views/SquadConsoleView.tsx
// V3 Squad Console - Team detail view

import { useParams } from 'react-router-dom';
import { Users, ArrowLeft, Loader2 } from 'lucide-react';
import { ViewShell, UpgradeCard } from '@/components/shared';
import { TelemetryDrawer, BriefDrawer } from '@/components/drawers';
import type { TelemetryTarget, BriefType } from '@/hooks/useViewState';
import { HuddleHeader } from '@/components/team/HuddleHeader';
import { ServicesTable } from '@/components/team/ServicesTable';
import { TrustPanel } from '@/components/team/TrustPanel';
import { useViewState, parseDrawerContent } from '@/hooks/useViewState';
import {
  useTeam,
  useTeamHuddle,
  useTeamUpgrades,
  useTeamServicesTable,
  useTeamVitality,
} from '@/hooks/useTeams';
import type { UpgradeRecommendation } from '@ground-control/shared';

/**
 * Squad Console View
 * Team-level dashboard: Orient → Choose → Act → Validate
 */
export function SquadConsoleView() {
  const { teamId } = useParams<{ teamId: string }>();
  // Squad Console (team view): Vitality ON by default - team leads need operational context
  const {
    pillar,
    focus,
    segment,
    timeframe,
    showVitality,
    search,
    sortBy,
    sortDir,
    setState,
    openDrawer,
    navigateToService,
    navigateToMissionMap,
    isDrawerOpen,
    drawerContent,
  } = useViewState({
    defaults: { showVitality: true },
  });
  const parsedDrawer = parseDrawerContent(drawerContent);

  // Guard: Validate teamId before making API calls
  if (!teamId) {
    return (
      <ViewShell
        variant="team"
        className="bg-background"
        header={<SquadConsoleBreadcrumb onBack={navigateToMissionMap} />}
      >
        <main className="flex-1 container max-w-(--breakpoint-2xl) py-6">
          <div className="bg-card rounded-xl border border-border p-12 text-center">
            <h2 className="text-xl font-semibold mb-2">Team not found</h2>
            <p className="text-muted-foreground max-w-md mx-auto">
              This link doesn’t include a team. Go back to the Mission Map and select a team.
            </p>
          </div>
        </main>
      </ViewShell>
    );
  }

  // Data hooks
  const { data: team, isLoading: teamLoading, error: teamError } = useTeam(teamId);
  const { data: huddle, isLoading: huddleLoading, error: huddleError } = useTeamHuddle(teamId, { timeWindow: timeframe });
  // Curated upgrades: always show 3 cards (Unblock/Baseline/Vitality)
  const { data: upgrades, isLoading: upgradesLoading, error: upgradesError } = useTeamUpgrades(teamId, {
    pillar,
    focusMode: focus,
    max: 3,
  });
  const { data: servicesData, isLoading: servicesLoading, error: servicesError } = useTeamServicesTable(teamId, {
    segment: segment as import('@ground-control/shared').ServiceSegment,
    search,
    sortBy: sortBy as import('@ground-control/shared').ServiceSortColumn,
    sortDir,
  });
  const { data: vitality, error: vitalityError } = useTeamVitality(teamId);
  
  // Log API errors
  if (teamError) console.error('Failed to load team data:', teamError);
  if (huddleError) console.error('Failed to load huddle data:', huddleError);
  if (upgradesError) console.error('Failed to load upgrades data:', upgradesError);
  if (servicesError) console.error('Failed to load services data:', servicesError);
  if (vitalityError) console.error('Failed to load vitality data:', vitalityError);

  const isLoading = teamLoading || huddleLoading;

  // Team name with data quality logging
  const teamName = (() => {
    if (!team) return 'Team'; // Will be replaced by loading/error state
    if (team.displayName) return team.displayName;
    
    // Log data quality issue
    console.warn(`Team ${teamId} missing displayName field`);
    return `Team ${teamId}`;
  })();

  // Handlers
  const handleOpenClosestWins = () => {
    openDrawer(`brief:closest-wins:${teamId}`);
  };

  const handleOpenTopBlocker = () => {
    if (huddle?.topBlocker) {
      // Use unified UpgradeRecommendation type and recommendationKey for drawer routing
      openDrawer(`brief:upgrade:${huddle.topBlocker.type}:${huddle.topBlocker.recommendationKey}`);
    }
  };

  const handleSortChange = (column: string, dir: 'asc' | 'desc') => {
    setState({ sortBy: column, sortDir: dir });
  };

  const handleSegmentChange = (newSegment: import('@/hooks/useViewState').Segment) => {
    setState({ segment: newSegment });
  };

  const handleSearchChange = (newSearch: string) => {
    setState({ search: newSearch || undefined });
  };

  const handleServiceClick = (serviceId: string) => {
    navigateToService(serviceId);
  };

  const handleNextStepClick = (serviceId: string, nextStep: UpgradeRecommendation) => {
    // Use unified UpgradeRecommendation type and recommendationKey for drawer routing
    openDrawer(`brief:upgrade:${nextStep.type}:${nextStep.recommendationKey}`);
  };

  const handleOpenVitalityDrawer = (state: 'degrading' | 'down') => {
    openDrawer(`brief:vitality:${state}`);
  };

  return (
    <ViewShell
      variant="team"
      vitalityValue={showVitality}
      className="bg-background"
      header={<SquadConsoleBreadcrumb onBack={navigateToMissionMap} />}
    >
      {/* Main Content */}
      <main className="flex-1 container max-w-(--breakpoint-2xl) py-6">
        {isLoading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {/* Team Header */}
            <div className="flex items-center gap-3 mb-6">
              <div className="p-3 rounded-lg bg-primary/10">
                <Users className="h-6 w-6 text-primary" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight">{teamName}</h1>
              </div>
            </div>

            {/* The Huddle */}
            {huddle && (
              <HuddleHeader
                huddle={huddle}
                vitality={vitality}
                onOpenClosestWins={handleOpenClosestWins}
                onOpenTopBlocker={handleOpenTopBlocker}
                onOpenVitalityDrawer={handleOpenVitalityDrawer}
                className="mb-6"
              />
            )}

            {/* Suggested Upgrades + Trust Panel */}
            <h2 className="text-lg font-semibold mb-4">Next Upgrades</h2>
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6 mb-6 items-start">
              {/* Upgrade Cards */}
              {upgradesLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : upgrades?.recommendations && upgrades.recommendations.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {upgrades.recommendations.map(rec => (
                    <UpgradeCard
                      key={`${rec.rulepackId}-${rec.ruleId ?? ''}`}
                      recommendation={rec}
                    />
                  ))}
                </div>
              ) : (
                <div className="bg-card rounded-lg border border-border p-8 text-center">
                  <p className="text-muted-foreground">
                  No recommendations match the current filters. Try clearing filters to see the full set.
                  </p>
                </div>
              )}

              {/* Trust Panel - fixed width, aligned with card tops */}
              <TrustPanel />
            </div>

            {/* Services Table */}
            <h2 className="text-lg font-semibold mb-4">Services</h2>
            <div className="bg-card rounded-lg border border-border overflow-hidden">
              {servicesLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : servicesError ? (
                <div className="flex items-center justify-center py-12">
                  <p className="text-muted-foreground">Couldn’t load services. Try again.</p>
                </div>
              ) : (
                <ServicesTable
                  services={servicesData?.services ?? []}
                  sortBy={sortBy}
                  sortDir={sortDir}
                  onSortChange={handleSortChange}
                  showVitality={showVitality}
                  onServiceClick={handleServiceClick}
                  onNextStepClick={handleNextStepClick}
                  segment={segment}
                  onSegmentChange={handleSegmentChange}
                  search={search}
                  onSearchChange={handleSearchChange}
                />
              )}
              {servicesData && !servicesData.services && !servicesError && (
                console.warn('Services API returned response without services field - possible schema change')
              )}
            </div>
          </>
        )}
      </main>

      {/* Drawer routing - Telemetry (Truth) or Brief (Meaning) */}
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
 * Breadcrumb navigation header for Squad Console.
 * Non-sticky — the Context Strip (FMA) handles persistent context.
 * Uses navigateToMissionMap via onBack to preserve NavigationContext.
 */
function SquadConsoleBreadcrumb({ onBack }: { onBack: () => void }) {
  return (
    <header className="border-b border-border bg-card/50 backdrop-blur-xs">
      <div className="container max-w-(--breakpoint-2xl) py-3">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Mission Map
          </button>
          <div className="h-4 w-px bg-border" />
          <div className="flex items-center gap-2">
            <span className="text-sm text-primary font-medium">Ground Control</span>
            <span className="text-sm text-muted-foreground">·</span>
            <span className="text-sm text-muted-foreground">Squad Console</span>
          </div>
        </div>
      </div>
    </header>
  );
}

export default SquadConsoleView;
