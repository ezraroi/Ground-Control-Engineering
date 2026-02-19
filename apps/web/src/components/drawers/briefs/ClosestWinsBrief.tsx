// apps/web/src/components/drawers/briefs/ClosestWinsBrief.tsx
// Closest Wins brief — enriched coaching drawer for closest-win services

import React, { useState } from 'react';
import {
  CheckCircle2,
  ArrowRight,
  Lightbulb,
  Layers,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useViewState } from '@/hooks/useViewState';
import { useClosestWins } from '@/hooks/useClosestWins';
import { IMPACT_CONFIG, EFFORT_CONFIG } from '@/lib/impact-effort';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import {
  DrawerSection,
  DrawerLoadingState,
  DrawerErrorState,
  DrawerEmptyState,
  TrustSection,
} from '@/components/shared/drawer-primitives';
import type {
  ClosestWinService,
  ClosestWinsCoaching,
  ClosestWinsReadinessImpact,
  ClosestWinsCommonBlocker,
} from '@/lib/api';

/**
 * ClosestWinsBrief - Content component for Closest Wins drawer
 * Shows enriched coaching for services 1 step away from FLIGHT_READY.
 * Altitude (org/team) is derived from the route via useAltitude inside useClosestWins.
 */
export function ClosestWinsBrief() {
  const { navigateToService } = useViewState();

  const { data, isLoading, error } = useClosestWins();

  if (isLoading) {
    return <DrawerLoadingState message="Loading closest wins..." />;
  }

  if (error) {
    return <DrawerErrorState title="Failed to load closest wins" error={error as Error} />;
  }

  if (!data || data.count === 0) {
    return <DrawerEmptyState message="No services are 1 step away from Flight Ready" />;
  }

  return (
    <ClosestWinsContent
      coaching={data.coaching}
      readinessImpact={data.readinessImpact}
      commonBlockers={data.commonBlockers}
      services={data.services}
      lastEvaluatedAt={data.lastEvaluatedAt}
      onNavigateToService={navigateToService}
    />
  );
}

// ─────────────────────────────────────────────────────────────────
// Content Component
// ─────────────────────────────────────────────────────────────────

interface ClosestWinsContentProps {
  coaching: ClosestWinsCoaching;
  readinessImpact: ClosestWinsReadinessImpact;
  commonBlockers: ClosestWinsCommonBlocker[];
  services: ClosestWinService[];
  lastEvaluatedAt: string;
  onNavigateToService: (serviceId: string) => void;
}

function ClosestWinsContent({
  coaching,
  readinessImpact,
  commonBlockers,
  services,
  lastEvaluatedAt,
  onNavigateToService,
}: ClosestWinsContentProps) {
  return (
    <div className="space-y-6">
      {/* Impact Header — coaching.headline from API */}
      <ImpactHeader coaching={coaching} serviceCount={services.length} />

      {/* Readiness Impact Bar — visual projection */}
      <ReadinessImpactBar impact={readinessImpact} />

      {/* Coaching Guidance — backend-owned, context-specific */}
      <CoachingGuidance guidance={coaching.guidance} />

      {/* Common Blockers — aggregated blocking patterns */}
      {commonBlockers.length > 0 && (
        <CommonBlockersSection blockers={commonBlockers} />
      )}

      {/* Services list with progress and impact/effort */}
      <DrawerSection title="Services">
        <ServicesList services={services} onNavigateToService={onNavigateToService} />
      </DrawerSection>

      <TrustSection timestamp={lastEvaluatedAt} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Impact Header
// ─────────────────────────────────────────────────────────────────

interface ImpactHeaderProps {
  coaching: ClosestWinsCoaching;
  serviceCount: number;
}

function ImpactHeader({ coaching, serviceCount }: ImpactHeaderProps) {
  return (
    <div className="flex items-start gap-3">
      <div className="p-2 rounded-md bg-[hsl(var(--gc-flight-ready))]/10 text-[hsl(var(--gc-flight-ready))]">
        <CheckCircle2 className="h-5 w-5" />
      </div>
      <div className="flex-1 min-w-0">
        <h3 className="text-lg font-semibold">{coaching.headline}</h3>
        <p className="text-sm text-muted-foreground mt-1">
          {serviceCount} service{serviceCount !== 1 ? 's' : ''} · each needs 1 upgrade
        </p>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Readiness Impact Bar
// ─────────────────────────────────────────────────────────────────

interface ReadinessImpactBarProps {
  impact: ClosestWinsReadinessImpact;
}

function ReadinessImpactBar({ impact }: ReadinessImpactBarProps) {
  return (
    <DrawerSection title="Readiness Impact">
      <div className="p-3 rounded-lg border border-border bg-background/50 space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {impact.currentFlightReadyCount} of {impact.totalServices} Flight Ready
          </span>
          <span className="font-medium text-[hsl(var(--gc-flight-ready))]">
            → {impact.projectedFlightReadyCount} of {impact.totalServices}
          </span>
        </div>
        {/* Progress bar showing current → projected */}
        <div className="relative h-2 rounded-full bg-muted overflow-hidden">
          {/* Current state */}
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-[hsl(var(--gc-flight-ready))] transition-all"
            style={{ width: `${impact.currentFlightReadyPct}%` }}
          />
          {/* Projected gain */}
          <div
            className="absolute inset-y-0 rounded-full bg-[hsl(var(--gc-flight-ready))]/30 transition-all"
            style={{
              left: `${impact.currentFlightReadyPct}%`,
              width: `${impact.projectedFlightReadyPct - impact.currentFlightReadyPct}%`,
            }}
          />
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{impact.currentFlightReadyPct}% today</span>
          <span>{impact.projectedFlightReadyPct}% projected</span>
        </div>
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Coaching Guidance
// ─────────────────────────────────────────────────────────────────

interface CoachingGuidanceProps {
  guidance: string;
}

function CoachingGuidance({ guidance }: CoachingGuidanceProps) {
  return (
    <DrawerSection title="Why These Matter">
      <div className="flex items-start gap-3 p-3 rounded-lg bg-blue-500/5 border border-blue-500/20">
        <Lightbulb className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
        <p className="text-sm text-muted-foreground">{guidance}</p>
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Common Blockers Section
// ─────────────────────────────────────────────────────────────────

interface CommonBlockersSectionProps {
  blockers: ClosestWinsCommonBlocker[];
}

function CommonBlockersSection({ blockers }: CommonBlockersSectionProps) {
  return (
    <DrawerSection title="Common Blockers">
      <div className="flex flex-wrap gap-2">
        {blockers.map((blocker) => (
          <div
            key={blocker.rulepackId}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted text-sm"
          >
            <Layers className="h-3.5 w-3.5 text-muted-foreground" />
            <ManualEntryLink target={{ type: 'rulepack', id: blocker.rulepackId }} className="font-medium">
              {blocker.rulepackName}
            </ManualEntryLink>
            <span className="text-muted-foreground">
              · {blocker.servicesCount} service{blocker.servicesCount !== 1 ? 's' : ''}
            </span>
          </div>
        ))}
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Services List with Search
// ─────────────────────────────────────────────────────────────────

interface ServicesListProps {
  services: ClosestWinService[];
  onNavigateToService: (serviceId: string) => void;
}

function ServicesList({ services, onNavigateToService }: ServicesListProps) {
  const [searchQ, setSearchQ] = useState('');

  const filteredServices = searchQ
    ? services.filter(s =>
        s.serviceName.toLowerCase().includes(searchQ.toLowerCase()) ||
        s.blockingItem.rulepackName.toLowerCase().includes(searchQ.toLowerCase())
      )
    : services;

  return (
    <div className="space-y-3">
      {services.length > 5 && (
        <input
          type="search"
          placeholder="Search by service or blocker..."
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          className="w-full px-3 py-2 text-sm rounded-md border border-border bg-background"
        />
      )}

      {filteredServices.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground text-sm">
          No services match your search
        </p>
      ) : (
        <>
          {filteredServices.map((service) => (
            <ServiceRow
              key={service.serviceId}
              service={service}
              onNavigateToService={onNavigateToService}
            />
          ))}
          {searchQ && (
            <p className="text-xs text-muted-foreground text-center pt-2">
              Showing {filteredServices.length} of {services.length} services
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Service Row — progress + blocking item with impact/effort chips
// ─────────────────────────────────────────────────────────────────

interface ServiceRowProps {
  service: ClosestWinService;
  onNavigateToService: (serviceId: string) => void;
}

function ServiceRow({ service, onNavigateToService }: ServiceRowProps) {
  const { blockingItem, progress } = service;

  return (
    <div className="flex items-center justify-between w-full p-3 rounded-lg border border-border bg-background/50 hover:bg-secondary/30 transition-colors">
      <div className="min-w-0 flex-1 space-y-1.5">
        {/* Service name + progress */}
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm truncate">{service.serviceName}</span>
          <span className="text-xs text-muted-foreground shrink-0">
            {progress.baselinesMetCount} of {progress.baselinesRequiredCount} baselines met
          </span>
        </div>

        {/* Blocking item details */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs text-muted-foreground">Blocking:</span>
          <ManualEntryLink target={{ type: 'rulepack', id: blockingItem.rulepackId }} className="text-xs text-muted-foreground">
            {blockingItem.rulepackName}
          </ManualEntryLink>
          {blockingItem.ruleName && blockingItem.ruleId && (
            <>
              <span className="text-xs text-muted-foreground">·</span>
              <ManualEntryLink target={{ type: 'rule', id: blockingItem.ruleId }} className="text-xs text-muted-foreground truncate">
                {blockingItem.ruleName}
              </ManualEntryLink>
            </>
          )}
        </div>

        {/* Impact/Effort chips + pillar */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <ManualEntryLink target={{ type: 'pillar', id: blockingItem.pillarId }} className="text-xs text-muted-foreground/70">
            {blockingItem.pillarName}
          </ManualEntryLink>
          {blockingItem.impact && (
            <span className={cn('text-xs px-1.5 py-0.5 rounded', IMPACT_CONFIG[blockingItem.impact].colorClass)}>
              {IMPACT_CONFIG[blockingItem.impact].label}
            </span>
          )}
          {blockingItem.effort && (
            <span className={cn('text-xs px-1.5 py-0.5 rounded', EFFORT_CONFIG[blockingItem.effort].colorClass)}>
              {EFFORT_CONFIG[blockingItem.effort].label}
            </span>
          )}
        </div>

        {/* Implication (why this matters) */}
        {blockingItem.implication && (
          <p className="text-xs text-muted-foreground/80 leading-relaxed">
            {blockingItem.implication}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => onNavigateToService(service.serviceId)}
        className="flex items-center gap-1 text-xs text-primary hover:underline shrink-0 ml-3"
      >
        Open
        <ArrowRight className="h-3 w-3" />
      </button>
    </div>
  );
}
