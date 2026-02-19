// apps/web/src/components/drawers/briefs/UpgradeBrief.tsx
// Upgrade Advisory content - extracted from UpgradeBriefDrawer

import React, { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Loader2,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  Lightbulb,
  FileText,
  BookOpen,
  BookMarked,
  ExternalLink,
  Github,
  GitBranch,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTooltip } from '@/components/ui/tooltip';
import { useViewState } from '@/hooks/useViewState';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import { useAltitude } from '@/hooks/useAltitude';
import { useUpgradeBrief, useUpgradeServices } from '@/hooks/useUpgradeBrief';
import { useVocabulary } from '@/hooks/useConfig';
import { FormattedText } from '@/components/ui/formatted-text';
import {
  DrawerSection,
  DrawerLoadingState,
  DrawerErrorState,
  DrawerEmptyState,
  TrustSection,
  formatTimestamp,
} from '@/components/shared/drawer-primitives';
import { SpotlightBadge } from '@/components/shared/SpotlightBadge';
import { IMPACT_CONFIG, EFFORT_CONFIG } from '@/lib/impact-effort';
import { RECOMMENDATION_TYPE_CONFIG } from '@/lib/recommendation-visuals';
import type { RecommendationType, UpgradeBrief as UpgradeBriefData, UpgradeServiceItem, TelemetryUnblocks, RuleLink, LinkIcon } from '@/lib/api';

interface UpgradeBriefProps {
  /** Recommendation key to display */
  recommendationKey: string;
  /** Recommendation type - required for new key format */
  recommendationType?: string;
}

/**
 * UpgradeBrief - Content component for Upgrade Advisory drawer
 * Shows interpreted guidance for upgrade recommendations.
 * Altitude (org/team/service) is derived from the route via useAltitude.
 */
export function UpgradeBrief({ recommendationKey, recommendationType }: UpgradeBriefProps) {
  const { navigateToService } = useViewState();
  
  const { data: brief, isLoading, error } = useUpgradeBrief(recommendationKey, { 
    type: recommendationType as RecommendationType | undefined,
  });

  if (isLoading) {
    return <DrawerLoadingState message="Loading upgrade details..." />;
  }

  if (error) {
    return <DrawerErrorState title="Failed to load upgrade details" error={error as Error} />;
  }

  if (!brief) {
    return <DrawerEmptyState message="No upgrade data available" />;
  }

  return (
    <UpgradeBriefContent
      brief={brief}
      recommendationKey={recommendationKey}
      recommendationType={recommendationType as RecommendationType | undefined}
      onNavigateToService={navigateToService}
    />
  );
}

// ─────────────────────────────────────────────────────────────────
// Upgrade Brief Content
// ─────────────────────────────────────────────────────────────────

interface UpgradeBriefContentProps {
  brief: UpgradeBriefData;
  recommendationKey: string;
  recommendationType?: RecommendationType;
  onNavigateToService: (serviceId: string) => void;
}

function UpgradeBriefContent({
  brief,
  recommendationKey,
  recommendationType,
  onNavigateToService,
}: UpgradeBriefContentProps) {
  const { altitude } = useAltitude();

  return (
    <div className="space-y-6">
      <UpgradeHeader brief={brief} />

      <SummaryChips brief={brief} />

      <WhyItMattersSection text={brief.whyItMatters} />

      <NextStepSection
        text={brief.nextStep}
        impact={brief.impact}
        effort={brief.effort}
      />

      <ResourcesSection links={brief.links} />

      {brief.unblocks && brief.type === 'UNBLOCK_TELEMETRY' && (
        <UnblocksSection unblocks={brief.unblocks} />
      )}

      {/* TopTeams only at org altitude */}
      {altitude === 'org' && <TopTeamsSection teams={brief.topTeams} />}

      {/* Services list only at org and team altitudes */}
      {altitude !== 'service' && (
        <ServicesSection
          recommendationKey={recommendationKey}
          recommendationType={recommendationType}
          onNavigateToService={onNavigateToService}
        />
      )}

      <TrustSection />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Upgrade Header
// ─────────────────────────────────────────────────────────────────


function UpgradeHeader({ brief }: { brief: UpgradeBriefData }) {
  const config = RECOMMENDATION_TYPE_CONFIG[brief.type];
  if (!config) return null;
  
  const Icon = config.icon;

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <div className={cn('p-2 rounded-md', config.bgColor, config.textColor)}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className={cn('text-xs font-medium uppercase inline-flex items-center gap-1', config.textColor)}>
              {brief.typeLabel}
              {brief.typeDescription && (
                <InfoTooltip content={brief.typeDescription} />
              )}
            </span>
            {brief.spotlight && (
              <SpotlightBadge title={brief.spotlight.title} />
            )}
          </div>
          {/* Title (area anchor) */}
          <h3 className="text-lg font-semibold">{brief.title}</h3>
          {/* Subtitle (specific rule name) - only rendered when upgradeTitle exists */}
          {brief.upgradeTitle && (
            <p className="text-sm text-muted-foreground mt-0.5 line-clamp-2">
              Upgrade: {brief.upgradeTitle}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Summary Chips
// ─────────────────────────────────────────────────────────────────

function SummaryChips({ brief }: { brief: UpgradeBriefData }) {
  const { data: vocabulary } = useVocabulary();
  const evalCoverageTopic = vocabulary?.coachingTopics?.find(t => t.id === 'evaluationCoverage');

  return (
    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
      <span className="px-2 py-1 rounded-md bg-secondary/50">
        Scope: {brief.scope.servicesCount} services · {brief.scope.teamsCount} teams
      </span>
      <span className="px-2 py-1 rounded-md bg-secondary/50">
        {evalCoverageTopic?.label ?? 'Coverage'}: {brief.coverage.evaluatedPct}% evaluated
      </span>
      <span className="px-2 py-1 rounded-md bg-secondary/50">
        Freshness: {formatTimestamp(brief.coverage.lastEvalTs)}
      </span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Why It Matters Section
// ─────────────────────────────────────────────────────────────────

function WhyItMattersSection({ text }: { text?: string }) {
  if (!text) return null;

  return (
    <DrawerSection title="Why This Matters">
      <div className="flex items-start gap-3 p-3 rounded-lg bg-blue-500/5 border border-blue-500/20">
        <Lightbulb className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
        <FormattedText text={text} />
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Next Step Section
// ─────────────────────────────────────────────────────────────────

interface NextStepSectionProps {
  text: string;
  impact?: 'LOW' | 'MEDIUM' | 'HIGH';
  effort?: 'SMALL' | 'MODERATE' | 'SIGNIFICANT';
}

function NextStepSection({ text, impact, effort }: NextStepSectionProps) {
  return (
    <DrawerSection title="Next Step">
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3">
        <div className="flex gap-2">
          <ArrowRight className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <FormattedText text={text} />
        </div>

        <div className="flex items-center gap-3 text-xs flex-wrap">
          {impact && (
            <span className={cn('px-2 py-0.5 rounded', IMPACT_CONFIG[impact].colorClass)}>
              {IMPACT_CONFIG[impact].label}
            </span>
          )}
          {effort && (
            <span className={cn('px-2 py-0.5 rounded', EFFORT_CONFIG[effort].colorClass)}>
              {EFFORT_CONFIG[effort].label}
            </span>
          )}
        </div>
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Resources Section (V9: External Links)
// ─────────────────────────────────────────────────────────────────

/** Icon mapping for link icons - maps LinkIcon to Lucide icons */
const LINK_ICONS: Record<LinkIcon, LucideIcon> = {
  notion: FileText,
  confluence: BookOpen,
  github: Github,
  gitlab: GitBranch,
  docs: BookMarked,
  external: ExternalLink,
};

/**
 * ResourcesSection - V9: Displays external links to documentation/resources
 * 
 * NO DEFAULT VALUES: If no links provided, renders nothing (not a placeholder)
 */
function ResourcesSection({ links }: { links?: RuleLink[] }) {
  // No links = no render (no default values principle)
  if (!links || links.length === 0) return null;

  return (
    <DrawerSection title="Resources">
      <div className="space-y-2">
        {links.map((link) => {
          const Icon = link.icon ? LINK_ICONS[link.icon] : ExternalLink;
          return (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 p-3 rounded-lg border border-border bg-secondary/20 hover:bg-secondary/40 transition-colors group"
            >
              <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="text-sm font-medium group-hover:text-primary transition-colors">
                  {link.title}
                </span>
                {link.description && (
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    {link.description}
                  </p>
                )}
              </div>
              <ExternalLink className="h-3 w-3 text-muted-foreground shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
            </a>
          );
        })}
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Unblocks Section (for UNBLOCK_TELEMETRY)
// ─────────────────────────────────────────────────────────────────

interface UnblocksSectionProps {
  unblocks: TelemetryUnblocks;
}

function UnblocksSection({ unblocks }: UnblocksSectionProps) {
  return (
    <DrawerSection title="Protocols Unblocked">
      <div className="space-y-2">
        {unblocks.rulepacks.map((rulepack) => (
          <ProtocolAccordionItem
            key={rulepack.id}
            rulepackId={rulepack.id}
            name={rulepack.name ?? rulepack.id}
            description={rulepack.description}
          />
        ))}
      </div>
    </DrawerSection>
  );
}

/**
 * Protocol accordion item
 * Expands to show full description
 */
function ProtocolAccordionItem({
  rulepackId,
  name,
  description,
}: {
  rulepackId: string;
  name: string;
  description?: string;
}) {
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
            <h5 className="font-medium text-sm">{name}</h5>
            <ManualEntryLink
              target={{ type: 'rulepack', id: rulepackId }}
              variant="icon"
            />
          </div>
          {description && (
            <p className="text-xs text-muted-foreground truncate mt-0.5 line-clamp-1">
              {description}
            </p>
          )}
        </div>
        {open ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
        )}
      </button>
      {open && description && (
        <div className="px-3 pb-3 pt-1 border-t border-border/50 text-sm text-muted-foreground">
          <p>{description}</p>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Top Teams Section
// ─────────────────────────────────────────────────────────────────

interface TopTeamsSectionProps {
  teams: Array<{ teamId: string; teamName: string; servicesCount: number }>;
}

function TopTeamsSection({ teams }: TopTeamsSectionProps) {
  if (teams.length === 0) return null;

  return (
    <DrawerSection title="Top Teams Affected">
      <div className="flex flex-wrap gap-2 text-sm">
        {teams.map((team) => (
          <span
            key={team.teamId}
            className="px-3 py-1.5 rounded-md bg-secondary/50 border border-border/50"
          >
            {team.teamName} ({team.servicesCount})
          </span>
        ))}
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Services Section (accordion, search, group by team, Load more)
// ─────────────────────────────────────────────────────────────────

const SERVICES_PAGE_SIZE = 30;

interface ServicesSectionProps {
  recommendationKey: string;
  recommendationType?: RecommendationType;
  onNavigateToService: (serviceId: string) => void;
}

function ServicesSection({ recommendationKey, recommendationType, onNavigateToService }: ServicesSectionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [accumulated, setAccumulated] = useState<UpgradeServiceItem[]>([]);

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

  const { data, isLoading, error } = useUpgradeServices(recommendationKey, {
    enabled: isOpen,
    limit: SERVICES_PAGE_SIZE,
    offset,
    q: debouncedQ || undefined,
    type: recommendationType,
  });

  useEffect(() => {
    if (!data?.items) return;
    if (offset === 0) {
      setAccumulated(data.items);
    } else {
      setAccumulated((prev) => [...prev, ...data.items]);
    }
  }, [data?.items, offset]);

  const total = data?.pagination?.total;
  const items = offset === 0 && data?.items ? data.items : accumulated;
  const hasMore = total !== undefined && items.length < total;

  // Group by team (frontend grouping) - use teamName, fallback to teamId
  const groupedByTeam = items.reduce<Record<string, UpgradeServiceItem[]>>((acc, s) => {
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
  service: UpgradeServiceItem;
  onNavigateToService: (serviceId: string) => void;
}) {
  const statusConfig: Record<string, { color: string; label: string }> = {
    blocked: { color: 'bg-orange-500', label: 'Blocked' },
    one_step_away: { color: 'bg-yellow-500', label: '1-step away' },
    failing: { color: 'bg-red-500', label: 'Failing' },
    ready: { color: 'bg-green-500', label: 'Ready' },
  };
  const status = statusConfig[service.status];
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
