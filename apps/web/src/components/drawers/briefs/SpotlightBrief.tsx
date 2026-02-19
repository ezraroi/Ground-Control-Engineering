// apps/web/src/components/drawers/briefs/SpotlightBrief.tsx
// Mission Focus content - extracted from FocusAreaDrawer

import React, { useEffect, useState } from 'react';
import {
  Loader2,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  Lightbulb,
  Target,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useViewState } from '@/hooks/useViewState';
import { useSpotlightBrief, useSpotlightServices } from '@/hooks/useSpotlight';
import { useVocabulary } from '@/hooks/useConfig';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import { SpotlightBadge } from '@/components/shared/SpotlightBadge';
import {
  DrawerSection,
  DrawerLoadingState,
  DrawerErrorState,
  DrawerEmptyState,
  TrustSection,
  formatTimestamp,
} from '@/components/shared/drawer-primitives';
import { IMPACT_CONFIG, EFFORT_CONFIG } from '@/lib/impact-effort';
import type {
  SpotlightBrief as SpotlightBriefData,
  SpotlightEvidenceSummary,
  SpotlightProtocol,
  StartHereUpgrade,
  SpotlightService,
} from '@/lib/api';

interface SpotlightBriefProps {
  /** Spotlight ID to display */
  spotlightId: string;
}

/**
 * SpotlightBrief - Content component for Mission Focus drawer
 * Shows org-wide priority focus area details
 */
export function SpotlightBrief({ spotlightId }: SpotlightBriefProps) {
  const { navigateToService } = useViewState();
  
  const { data: brief, isLoading, error } = useSpotlightBrief(spotlightId);

  if (isLoading) {
    return <DrawerLoadingState message="Loading focus area..." />;
  }

  if (error) {
    return <DrawerErrorState title="Failed to load focus area" error={error as Error} />;
  }

  if (!brief) {
    return <DrawerEmptyState message="No focus area data available" />;
  }

  return (
    <SpotlightContent
      brief={brief}
      spotlightId={spotlightId}
      onNavigateToService={navigateToService}
    />
  );
}

// ─────────────────────────────────────────────────────────────────
// Spotlight Content
// ─────────────────────────────────────────────────────────────────

interface SpotlightContentProps {
  brief: SpotlightBriefData;
  spotlightId: string;
  onNavigateToService: (serviceId: string) => void;
}

function SpotlightContent({
  brief,
  spotlightId,
  onNavigateToService,
}: SpotlightContentProps) {
  // Validate required data - don't construct fallback objects from partial data
  if (!brief.evidenceSummary) {
    return (
      <div className="p-6 text-center">
        <p className="text-muted-foreground">Signals summary unavailable</p>
      </div>
    );
  }

  if (!brief.coverage) {
    return (
      <div className="p-6 text-center">
        <p className="text-muted-foreground">Signals coverage unavailable</p>
      </div>
    );
  }

  const summary = brief.evidenceSummary;

  return (
    <div className="space-y-6">
      <SpotlightHeader brief={brief} />

      <EvidenceSummaryChips summary={summary} />

      {brief.startHere && (
        <StartHereSection upgrade={brief.startHere} />
      )}

      {brief.protocols.length > 0 && (
        <ProtocolsSection protocols={brief.protocols} />
      )}

      <ServicesSection
        spotlightId={spotlightId}
        onNavigateToService={onNavigateToService}
      />

      <TrustSection />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Spotlight Header
// ─────────────────────────────────────────────────────────────────

function SpotlightHeader({ brief }: { brief: SpotlightBriefData }) {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-md bg-amber-500/10 text-amber-500">
          <Target className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <SpotlightBadge />
          </div>
          <h3 className="text-lg font-semibold">{brief.spotlight.title}</h3>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {brief.spotlight.description}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Evidence Summary (chips only, subdued)
// ─────────────────────────────────────────────────────────────────

function EvidenceSummaryChips({ summary }: { summary: SpotlightEvidenceSummary }) {
  const { data: vocabulary } = useVocabulary();
  const evalCoverageTopic = vocabulary?.coachingTopics?.find(t => t.id === 'evaluationCoverage');

  return (
    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
      <span className="px-2 py-1 rounded-md bg-secondary/50">
        Scope: {summary.affectedServicesCount} services
      </span>
      <span className="px-2 py-1 rounded-md bg-secondary/50">
        {evalCoverageTopic?.label ?? 'Coverage'}: {summary.evaluatedPct}% evaluated
      </span>
      <span className="px-2 py-1 rounded-md bg-secondary/50">
        Freshness: {formatTimestamp(summary.lastEvalTs)}
      </span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Start Here Section
// ─────────────────────────────────────────────────────────────────

interface StartHereSectionProps {
  upgrade: StartHereUpgrade;
}

function StartHereSection({ upgrade }: StartHereSectionProps) {
  return (
    <DrawerSection title="Start Here">
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3">
        <h4 className="font-medium">{upgrade.title}</h4>

        <div className="flex gap-2">
          <Lightbulb className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-sm text-muted-foreground">{upgrade.action}</p>
        </div>

        <div className="flex items-center gap-3 text-xs flex-wrap">
          {upgrade.impact && (
            <span className={cn('px-2 py-0.5 rounded', IMPACT_CONFIG[upgrade.impact].colorClass)}>
              {IMPACT_CONFIG[upgrade.impact].label}
            </span>
          )}
          {upgrade.effort && (
            <span className={cn('px-2 py-0.5 rounded', EFFORT_CONFIG[upgrade.effort].colorClass)}>
              {EFFORT_CONFIG[upgrade.effort].label}
            </span>
          )}
          <span className="text-muted-foreground">Scope: {upgrade.affectedServicesCount} services</span>
        </div>
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Protocols Section
// ─────────────────────────────────────────────────────────────────

interface ProtocolsSectionProps {
  protocols: SpotlightProtocol[];
}

function ProtocolsSection({ protocols }: ProtocolsSectionProps) {
  return (
    <DrawerSection title="Protocols Included">
      <div className="space-y-2">
        {protocols.map((protocol) => (
          <ProtocolAccordion key={protocol.id} protocol={protocol} />
        ))}
      </div>
    </DrawerSection>
  );
}

function ProtocolAccordion({ protocol }: { protocol: SpotlightProtocol }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-border bg-secondary/20 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between p-3 text-left hover:bg-secondary/40 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h5 className="font-medium text-sm">{protocol.name}</h5>
            <ManualEntryLink
              target={{ type: 'rulepack', id: protocol.id }}
              variant="icon"
            />
          </div>
          {protocol.description && (
            <p className="text-xs text-muted-foreground truncate mt-0.5 line-clamp-1">
              {protocol.description}
            </p>
          )}
          {protocol.servicesOneStepAway !== undefined && protocol.servicesOneStepAway > 0 && (
            <span className="text-xs text-muted-foreground">
              {protocol.servicesOneStepAway} services 1-step away
            </span>
          )}
        </div>
        {open ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        )}
      </button>
      {open && (
        <div className="border-t border-border px-3 py-2 space-y-2 bg-secondary/10">
          {protocol.description && (
            <p className="text-xs text-muted-foreground">{protocol.description}</p>
          )}
          {protocol.topChecks && protocol.topChecks.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Top checks</span>
              {protocol.topChecks.map((check) => (
                <div
                  key={check.ruleId}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="truncate">{check.title}</span>
                    <ManualEntryLink
                      target={{ type: 'rule', id: check.ruleId }}
                      variant="icon"
                    />
                  </div>
                  <span className="text-muted-foreground shrink-0">
                    {check.failingServices != null ? `fails in ${check.failingServices} services` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Services Section (accordion, search, group by team, Load more)
// ─────────────────────────────────────────────────────────────────

const SERVICES_PAGE_SIZE = 30;

interface ServicesSectionProps {
  spotlightId: string;
  onNavigateToService: (serviceId: string) => void;
}

function ServicesSection({ spotlightId, onNavigateToService }: ServicesSectionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [accumulated, setAccumulated] = useState<SpotlightService[]>([]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchQ), 300);
    return () => clearTimeout(t);
  }, [searchQ]);

  useEffect(() => {
    if (searchQ !== debouncedQ) {
      setOffset(0);
      setAccumulated([]);
    }
  }, [searchQ, debouncedQ]);

  const { data, isLoading, error } = useSpotlightServices(spotlightId, {
    enabled: isOpen,
    limit: SERVICES_PAGE_SIZE,
    offset,
    q: debouncedQ || undefined,
  });

  useEffect(() => {
    if (!data?.services) return;
    if (offset === 0) {
      setAccumulated(data.services);
    } else {
      setAccumulated((prev) => [...prev, ...data.services]);
    }
  }, [data?.services, offset]);

  const total = data?.pagination?.total;
  const items = offset === 0 && data?.services ? data.services : accumulated;
  const hasMore = total !== undefined && items.length < total;

  const groupedByTeam = items.reduce<Record<string, SpotlightService[]>>((acc, s) => {
    const key = s.teamName ?? s.teamId;
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, {});

  return (
    <DrawerSection title="">
      <div className="rounded-lg border border-border bg-secondary/20 overflow-hidden">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="flex w-full items-center justify-between px-3 py-3 text-left hover:bg-secondary/40 transition-colors"
        >
          <span className="text-sm font-medium">Affected Services</span>
          <span className="text-xs text-muted-foreground">
            {total !== undefined && total > 0 && `(${total})`}
          </span>
          {isOpen ? (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          )}
        </button>

        {isOpen && (
          <div className="border-t border-border px-3 py-3 space-y-3 bg-secondary/10">
            <p className="text-xs text-muted-foreground">
              Search, then open a service to act.
            </p>
            <input
              type="search"
              placeholder="Search by service or team..."
              value={searchQ}
              onChange={(e) => {
                setSearchQ(e.target.value);
                setOffset(0);
              }}
              className="w-full px-3 py-2 text-sm rounded-md border border-border bg-background"
            />

            {isLoading && offset === 0 ? (
              <div className="py-4 text-center text-muted-foreground text-sm">
                <Loader2 className="h-4 w-4 animate-spin inline-block mr-2" />
                Loading services...
              </div>
            ) : error ? (
              <div className="py-4 text-center text-destructive text-sm">
                Failed to load services
              </div>
            ) : items.length > 0 ? (
              <>
                {Object.entries(groupedByTeam).map(([teamName, teamServices]) => (
                  <div key={teamName} className="space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      {teamName}
                    </span>
                    {teamServices.map((service) => (
                      <ServiceRow
                        key={service.serviceId}
                        service={service}
                        onNavigateToService={onNavigateToService}
                      />
                    ))}
                  </div>
                ))}
                {hasMore && (
                  <button
                    type="button"
                    onClick={() => setOffset((o) => o + SERVICES_PAGE_SIZE)}
                    className="w-full py-2 text-sm text-muted-foreground hover:text-foreground border border-border rounded-md"
                  >
                    Load more
                  </button>
                )}
                <p className="text-xs text-muted-foreground text-center">
                  Showing {items.length} of {total} services
                </p>
              </>
            ) : (
              <p className="py-4 text-center text-muted-foreground text-sm">
                No affected services found
              </p>
            )}
          </div>
        )}
      </div>
    </DrawerSection>
  );
}

function ServiceRow({
  service,
  onNavigateToService,
}: {
  service: SpotlightService;
  onNavigateToService: (serviceId: string) => void;
}) {
  const statusConfig: Record<string, { color: string; label: string }> = {
    blocked: { color: 'bg-orange-500', label: 'Blocked' },
    one_step_away: { color: 'bg-yellow-500', label: '1-step away' },
    failing: { color: 'bg-red-500', label: 'Failing' },
    ready: { color: 'bg-green-500', label: 'Ready' },
  };
  const status = statusConfig[service.statusSummary];
  if (!status) return null;

  return (
    <div className="flex items-center justify-between w-full p-2 rounded-lg border border-border bg-background/50 hover:bg-secondary/30 transition-colors">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm truncate">{service.serviceName}</span>
          <div className={cn('w-2 h-2 rounded-full shrink-0', status.color)} />
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{service.teamName}</span>
          <span>·</span>
          <span>{status.label}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => onNavigateToService(service.serviceId)}
        className="flex items-center gap-1 text-xs text-primary hover:underline shrink-0"
      >
        Open Flight Deck
        <ArrowRight className="h-3 w-3" />
      </button>
    </div>
  );
}
