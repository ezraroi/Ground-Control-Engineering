// apps/web/src/views/FlightDeckView.tsx
// Flight Deck — Service detail view (the "instrument panel")
//
// Layout (single full-width column):
//   CockpitHeader > NextBestUpgrade
//   > FlightReadinessStrip > ProtocolFilterBar > ProtocolList > AtBaselineCompact

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { ViewShell } from '@/components/shared';
import { TelemetryDrawer, BriefDrawer } from '@/components/drawers';
import { parseDrawerContent, type TelemetryTarget, type BriefType } from '@/hooks/useViewState';
import {
  CockpitHeader,
  NextBestUpgrade,
  FlightReadinessStrip,
  ProtocolFilterBar,
  ProtocolList,
  AtBaselineCompact,
} from '@/components/service';
import { useServiceDeck, useProtocolDetail } from '@/hooks/useServices';
import { useViewState } from '@/hooks/useViewState';
import type { ProtocolFilter, ProtocolSort } from '@ground-control/shared';
import { sortProtocols } from '@/utils/protocol-sort';

/**
 * Flight Deck View
 * Service-level dashboard — single full-width column layout
 *
 * Layout:
 * - Cockpit Header (identity + readiness + VitalityHUD + trajectory)
 * - Next Best Upgrade (primary action card; telemetry variant when UNBLOCK_TELEMETRY)
 * - Flight Readiness Strip (progress bar)
 * - Protocol Filter Bar (filter tabs + sort)
 * - Protocol List (full-width expandable cards)
 * - At Baseline Compact (met protocols summary)
 */
export function FlightDeckView() {
  const { serviceId } = useParams<{ serviceId: string }>();
  const {
    pillar,
    focus,
    timeframe,
    protocolFilter,
    protocolSort,
    isDrawerOpen,
    drawerContent,
    openDrawer,
    setState,
    navigateToTeam,
    navigateToMissionMap,
  } = useViewState();
  
  // Parse drawer content for routing
  const parsedDrawer = parseDrawerContent(drawerContent);
  
  // Expanded protocol state — single source of truth for which protocol is expanded
  const [expandedProtocolId, setExpandedProtocolId] = useState<string | undefined>();

  // Tracks whether user manually collapsed the auto-expanded card in the current filter context.
  // Ref (not state) because it's synchronization metadata, not rendering state.
  const autoExpandDismissedRef = useRef(false);

  // Guard: Validate serviceId before making API calls
  if (!serviceId) {
    return (
      <ViewShell
        variant="service"
        header={<FlightDeckBreadcrumb onBack={navigateToMissionMap} />}
      >
        <div className="flex-1 container max-w-(--breakpoint-2xl) py-6">
          <div className="bg-card rounded-xl border border-border p-12 text-center">
            <h2 className="text-xl font-semibold mb-2">Service not found</h2>
            <p className="text-muted-foreground max-w-md mx-auto">
            This link doesn't include a service. Go back to the Mission Map (or Squad Console) and select a service.
            </p>
          </div>
        </div>
      </ViewShell>
    );
  }

  // Fetch combined deck data — filtering and sorting are both client-side
  const { data: deck, isLoading: deckLoading, error: deckError } = useServiceDeck(
    serviceId,
    { pillar, focus, timeframe }
  );

  // Derive sorted + filtered protocol lists client-side (instant toggle, no refetch)
  const { visibleProtocols, atBaselineProtocols } = useMemo(() => {
    const sorted = sortProtocols(deck?.protocols ?? [], protocolSort);

    switch (protocolFilter) {
      case 'below':
        return {
          visibleProtocols: sorted.filter(p => p.state !== 'met'),
          atBaselineProtocols: sorted.filter(p => p.state === 'met'),
        };
      case 'at_baseline':
        return {
          visibleProtocols: sorted.filter(p => p.state === 'met'),
          atBaselineProtocols: [],
        };
      case 'all':
        return {
          visibleProtocols: sorted,
          atBaselineProtocols: [],
        };
    }
  }, [deck?.protocols, protocolFilter, protocolSort]);

  // Reset auto-expand dismissal when filter context changes
  useEffect(() => {
    autoExpandDismissedRef.current = false;
  }, [protocolFilter]);

  // Auto-expand: when "below" filter shows a single non-met protocol, expand it.
  // Sets real state so the detail fetch and ProtocolList stay in sync.
  // Respects user dismissal — won't re-expand after the user collapses.
  useEffect(() => {
    if (
      !autoExpandDismissedRef.current &&
      !expandedProtocolId &&
      protocolFilter === 'below' &&
      visibleProtocols.length === 1 &&
      visibleProtocols[0].state !== 'met'
    ) {
      setExpandedProtocolId(visibleProtocols[0].protocolId);
    }
  }, [protocolFilter, visibleProtocols, expandedProtocolId]);

  // Fetch protocol detail when expanded
  const { data: protocolDetail, isLoading: protocolLoading } = useProtocolDetail(
    serviceId,
    expandedProtocolId ?? ''
  );

  const isLoading = deckLoading;

  // ─────────────────────────────────────────────────────────────────
  // Handlers
  // ─────────────────────────────────────────────────────────────────

  // Next Best Upgrade handlers
  const handleOpenEvidence = (ruleId?: string) => {
    if (ruleId) {
      openDrawer(`telemetry:rule:${ruleId}`);
    } else {
      openDrawer(`telemetry:service:${serviceId}`);
    }
  };

  const handleOpenRemediation = () => {
    if (deck?.nextBestUpgrade?.recommendationKey && deck?.nextBestUpgrade?.type) {
      openDrawer(`brief:upgrade:${deck.nextBestUpgrade.type}:${deck.nextBestUpgrade.recommendationKey}`);
    }
  };

  const handleOpenAlternative = (type: string, recommendationKey: string) => {
    openDrawer(`brief:upgrade:${type}:${recommendationKey}`);
  };

  // Filter handler — drives URL state, client-side filtering (no refetch)
  const handleFilterChange = useCallback((filter: ProtocolFilter) => {
    setState({ protocolFilter: filter });
    setExpandedProtocolId(undefined);
    autoExpandDismissedRef.current = false;
  }, [setState]);

  const handleSortChange = useCallback((sort: ProtocolSort) => {
    setState({ protocolSort: sort });
  }, [setState]);

  // Protocol list expand/collapse — tracks user dismissal for auto-expand
  const handleExpandProtocol = useCallback((protocolId: string | null) => {
    if (protocolId === null) {
      autoExpandDismissedRef.current = true;
    }
    setExpandedProtocolId(protocolId ?? undefined);
  }, []);

  // Protocol evidence (opens drawer)
  const handleProtocolEvidence = useCallback((protocolId: string, ruleId?: string) => {
    if (ruleId) {
      openDrawer(`telemetry:rule:${ruleId}`);
    } else {
      openDrawer(`telemetry:protocol:${protocolId}`);
    }
  }, [openDrawer]);

  // At Baseline compact section handlers
  const handleAtBaselineProtocolClick = useCallback((protocolId: string) => {
    openDrawer(`telemetry:protocol:${protocolId}`);
  }, [openDrawer]);

  const handleShowAllBaseline = useCallback(() => {
    handleFilterChange('at_baseline');
  }, [handleFilterChange]);

  // Error state
  if (deckError) {
    return (
      <ViewShell
        variant="service"
        header={<FlightDeckBreadcrumb onBack={navigateToMissionMap} />}
      >
        <div className="flex-1 container max-w-(--breakpoint-2xl) py-6">
          <div className="bg-card rounded-xl border border-border p-12 text-center">
            <h2 className="text-xl font-semibold mb-2">Couldn't load service</h2>
            <p className="text-muted-foreground max-w-md mx-auto">
              {deckError instanceof Error ? deckError.message : 'An error occurred while loading the service data.'}
            </p>
          </div>
        </div>
        {/* Drawer routing */}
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

  // Build context-aware back navigation:
  // Flight Deck → owning team's Squad Console (one altitude step up)
  // Fallback: Flight Deck → Mission Map (when team context unavailable)
  const handleBack = useCallback(() => {
    if (deck?.cockpit.ownerTeamId) {
      navigateToTeam(deck.cockpit.ownerTeamId);
    } else {
      navigateToMissionMap();
    }
  }, [deck?.cockpit.ownerTeamId, navigateToTeam, navigateToMissionMap]);

  return (
    <ViewShell
      variant="service"
      header={
        <FlightDeckBreadcrumb
          onBack={handleBack}
          ownerTeamName={deck?.cockpit.ownerTeamName}
        />
      }
    >
      {/* Main Content */}
      <div className="flex-1 container max-w-(--breakpoint-2xl) py-6">
        {isLoading ? (
          <div className="flex justify-center items-center h-64">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : deck ? (
          <div className="space-y-6">
            {/* Cockpit Header — Circuits + Cores + Trajectory */}
            <CockpitHeader
              cockpit={deck.cockpit}
              onCircuitEvidenceClick={(circuitId) => openDrawer(`telemetry:protocol:${circuitId}`)}
              onCoreViewDetails={(core) => openDrawer(`telemetry:protocol:${core.rulepackId}`)}
              onCoreViewUpgradePath={(core) =>
                core.recommendationKey && core.upgradeType
                  ? openDrawer(`brief:upgrade:${core.upgradeType}:${core.recommendationKey}`)
                  : undefined
              }
              onCoreConnectTelemetry={(core) => openDrawer(`telemetry:protocol:${core.rulepackId}`)}
            />

            {/* Next Best Upgrade (primary action card) */}
            {deck.nextBestUpgrade && (
              <NextBestUpgrade
                upgrade={deck.nextBestUpgrade}
                telemetrySignals={deck.telemetrySignals}
                onOpenEvidence={handleOpenEvidence}
                onOpenRemediation={handleOpenRemediation}
                onOpenAlternative={handleOpenAlternative}
              />
            )}

            {/* Flight Readiness Strip (replaces Mastery Ladder) */}
            <FlightReadinessStrip flightReadiness={deck.flightReadiness} />

            {/* Filter Bar */}
            <ProtocolFilterBar
              filter={protocolFilter}
              sort={protocolSort}
              onFilterChange={handleFilterChange}
              onSortChange={handleSortChange}
            />

            {/* Protocol Cards (full-width, client-filtered) */}
            <ProtocolList
              protocols={visibleProtocols}
              expandedProtocolId={expandedProtocolId}
              expandedProtocolDetail={protocolDetail}
              isLoadingDetail={protocolLoading}
              onExpandProtocol={handleExpandProtocol}
              onOpenEvidence={handleProtocolEvidence}
            />

            {/* At Baseline compact section (only when filter = "below") */}
            {protocolFilter === 'below' && (
              <AtBaselineCompact
                protocols={atBaselineProtocols}
                onProtocolClick={handleAtBaselineProtocolClick}
                onShowAll={handleShowAllBaseline}
              />
            )}
          </div>
        ) : (
          <div className="bg-card rounded-xl border border-border p-12 text-center">
            <h2 className="text-xl font-semibold mb-2">Service not found</h2>
            <p className="text-muted-foreground max-w-md mx-auto">
              We couldn't find this service.
            </p>
          </div>
        )}
      </div>

      {/* Drawer routing */}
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

interface FlightDeckBreadcrumbProps {
  /** Navigate back (to owning team's Squad Console, or Mission Map) */
  onBack: () => void;
  /** Owning team display name — shown when available (data loaded) */
  ownerTeamName?: string;
}

/**
 * Breadcrumb navigation header for Flight Deck.
 * Mirrors SquadConsoleBreadcrumb pattern.
 *
 * When team context is available:   [<- Team Name]  |  Ground Control · Flight Deck
 * Before data loads / no team:      [<- Mission Map] |  Ground Control · Flight Deck
 */
function FlightDeckBreadcrumb({ onBack, ownerTeamName }: FlightDeckBreadcrumbProps) {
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
            {ownerTeamName ?? 'Mission Map'}
          </button>
          <div className="h-4 w-px bg-border" />
          <div className="flex items-center gap-2">
            <span className="text-sm text-primary font-medium">Ground Control</span>
            <span className="text-sm text-muted-foreground">·</span>
            <span className="text-sm text-muted-foreground">Flight Deck</span>
          </div>
        </div>
      </div>
    </header>
  );
}

export default FlightDeckView;
