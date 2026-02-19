// apps/web/src/components/drawers/briefs/VitalityBrief.tsx
// Vitality Status content - extracted from VitalityBriefDrawer

import React from 'react';
import {
  Sparkles,
  Check,
  AlertTriangle,
  ArrowRight,
  Activity,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { isTierC, isFullMastery } from '@/lib/celebration-tiers';
import { useViewState } from '@/hooks/useViewState';
import { useVitalityBrief } from '@/hooks/useVitalityBrief';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import {
  DrawerSection,
  DrawerLoadingState,
  DrawerErrorState,
  DrawerEmptyState,
  TrustSection,
} from '@/components/shared/drawer-primitives';

interface VitalityBriefProps {
  /** Circuit state to display ('degrading' | 'down') */
  state: 'degrading' | 'down';
}

/**
 * VitalityBrief - Content component for Vitality Status drawer
 * Shows services with circuits in requested state.
 * Altitude (org/team) is derived from the route via useAltitude.
 */
export function VitalityBrief({ state }: VitalityBriefProps) {
  const { navigateToService } = useViewState();
  
  const { data: brief, isLoading, error } = useVitalityBrief(state);

  if (isLoading) {
    return <DrawerLoadingState message="Loading vitality details..." />;
  }

  if (error) {
    return <DrawerErrorState title="Failed to load vitality details" error={error as Error} />;
  }

  if (!brief) {
    return <DrawerEmptyState message="No vitality data available" />;
  }

  // Celebration state - all nominal
  if (brief.celebration) {
    return <CelebrationContent celebration={brief.celebration} />;
  }

  return (
    <VitalityContent
      brief={brief}
      onNavigateToService={navigateToService}
    />
  );
}

// ─────────────────────────────────────────────────────────────────
// Celebration Content — tier-aware (crew_encouragement or earned_celebration)
// ─────────────────────────────────────────────────────────────────

interface CelebrationContentProps {
  celebration: {
    tier: 'crew_encouragement' | 'earned_celebration' | 'full_mastery';
    text: string;
    subtitle: string;
  };
}

function CelebrationContent({ celebration }: CelebrationContentProps) {
  const tierC = isTierC(celebration.tier);
  const mastery = isFullMastery(celebration.tier);

  if (tierC) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center space-y-6 py-12">
        <div className="relative">
          <div className={cn(
            'absolute -inset-4 bg-primary/10 rounded-full blur-xl',
            mastery && 'core-light-up',
          )} />
          <div className="relative bg-primary/20 p-6 rounded-full">
            <Sparkles className={cn(
              'h-12 w-12 text-primary circuit-pulse',
              mastery && 'core-light-up',
            )} />
          </div>
        </div>
        <div className="space-y-2">
          <h3 className="text-xl font-semibold text-foreground">
            {celebration.text}
          </h3>
          <p className="text-muted-foreground">
            {celebration.subtitle}
          </p>
        </div>
      </div>
    );
  }

  // Tier B — subtle acknowledgment, no glow
  return (
    <div className="flex flex-col items-center justify-center h-full text-center space-y-4 py-12">
      <Check className="h-8 w-8 text-[hsl(var(--gc-nominal))]" />
      <div className="space-y-2">
        <h3 className="text-lg text-muted-foreground">
          {celebration.text}
        </h3>
        <p className="text-sm text-muted-foreground">
          {celebration.subtitle}
        </p>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Vitality Content
// ─────────────────────────────────────────────────────────────────

interface VitalityContentProps {
  brief: {
    state: 'degrading' | 'down' | 'nominal';
    circuitsCount: number;
    servicesAffectedCount: number;
    topServices: Array<{
      serviceId: string;
      serviceName: string;
      teamId: string;
      teamName: string;
      circuits: Array<{
        rulepackId: string;
        title: string;
        state: 'nominal' | 'degrading' | 'down';
        hoursSinceNominal?: number;
      }>;
    }>;
  };
  onNavigateToService: (serviceId: string) => void;
}

function VitalityContent({ brief, onNavigateToService }: VitalityContentProps) {
  const isDegrading = brief.state === 'degrading';
  
  return (
    <div className="space-y-6">
      {/* State Header */}
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <div className={cn(
            'p-2 rounded-md',
            isDegrading ? 'bg-[hsl(var(--gc-preflight))]/10' : 'bg-[hsl(var(--gc-telemetry-missing))]/10',
          )}>
            {isDegrading ? (
              <Activity className={cn('h-5 w-5', 'text-[hsl(var(--gc-preflight))]')} />
            ) : (
              <AlertTriangle className={cn('h-5 w-5', 'text-[hsl(var(--gc-telemetry-missing))]')} />
            )}
          </div>
          <div className="flex-1">
            <span className={cn(
              'text-xs font-medium uppercase',
              isDegrading ? 'text-[hsl(var(--gc-preflight))]' : 'text-[hsl(var(--gc-telemetry-missing))]',
            )}>
              {isDegrading ? 'Degrading' : 'Down'} Circuits
            </span>
            <h3 className="text-lg font-semibold">
              {brief.circuitsCount} circuit{brief.circuitsCount !== 1 ? 's' : ''} need{brief.circuitsCount === 1 ? 's' : ''} attention
            </h3>
            <p className="text-sm text-muted-foreground">
              Affecting {brief.servicesAffectedCount} service{brief.servicesAffectedCount !== 1 ? 's' : ''}
            </p>
          </div>
        </div>
      </div>

      {/* Services List */}
      <DrawerSection title="Affected Services">
        {brief.topServices.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">
            No services affected
          </p>
        ) : (
          <div className="space-y-3">
            {brief.topServices.map((service) => (
              <ServiceCard
                key={service.serviceId}
                service={service}
                onNavigateToService={onNavigateToService}
              />
            ))}
            {brief.servicesAffectedCount > brief.topServices.length && (
              <p className="text-xs text-muted-foreground text-center">
                Showing {brief.topServices.length} of {brief.servicesAffectedCount} services
              </p>
            )}
          </div>
        )}
      </DrawerSection>

      {/* Guidance */}
      <DrawerSection title="What This Means">
        <div className="flex items-start gap-3 p-3 rounded-lg bg-secondary/30 border border-border/50">
          <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <div className="text-sm text-muted-foreground space-y-2">
            {isDegrading ? (
              <p>
                These circuits are still operational but showing signs of degradation. 
                Address them soon to prevent them from going down.
              </p>
            ) : (
              <p>
                These circuits are currently down and need attention to restore service health.
                Open a service to see the fix path.
              </p>
            )}
          </div>
        </div>
      </DrawerSection>

      <TrustSection />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Service Card
// ─────────────────────────────────────────────────────────────────

interface ServiceCardProps {
  service: {
    serviceId: string;
    serviceName: string;
    teamId: string;
    teamName: string;
    circuits: Array<{
      rulepackId: string;
      title: string;
      state: 'nominal' | 'degrading' | 'down';
      hoursSinceNominal?: number;
    }>;
  };
  onNavigateToService: (serviceId: string) => void;
}

function ServiceCard({ service, onNavigateToService }: ServiceCardProps) {
  return (
    <div className="rounded-lg border border-border bg-background/50 overflow-hidden">
      <div className="flex items-center justify-between p-3 hover:bg-secondary/30 transition-colors">
        <div className="min-w-0 flex-1">
          <div className="font-medium text-sm truncate">{service.serviceName}</div>
          <div className="text-xs text-muted-foreground">{service.teamName}</div>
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
      
      {/* Circuits in this service */}
      <div className="border-t border-border/50 px-3 py-2 bg-secondary/20">
        <div className="flex flex-wrap gap-1.5">
          {service.circuits.map((circuit) => (
            <CircuitChip key={circuit.rulepackId} circuit={circuit} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Circuit Chip
// ─────────────────────────────────────────────────────────────────

interface CircuitChipProps {
  circuit: {
    rulepackId: string;
    title: string;
    state: 'nominal' | 'degrading' | 'down';
    hoursSinceNominal?: number;
  };
}

function CircuitChip({ circuit }: CircuitChipProps) {
  const isDegrading = circuit.state === 'degrading';
  
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs',
        isDegrading 
          ? 'bg-[hsl(var(--gc-preflight))]/10 text-[hsl(var(--gc-preflight))]'
          : 'bg-[hsl(var(--gc-telemetry-missing))]/10 text-[hsl(var(--gc-telemetry-missing))]',
      )}
    >
      <span className={cn(
        'w-1.5 h-1.5 rounded-full',
        isDegrading ? 'bg-[hsl(var(--gc-preflight))]' : 'bg-[hsl(var(--gc-telemetry-missing))]',
      )} />
      <ManualEntryLink
        target={{ type: 'rulepack', id: circuit.rulepackId }}
        className="text-xs"
      >
        {circuit.title}
      </ManualEntryLink>
      {circuit.hoursSinceNominal && (
        <span className="text-[10px] opacity-70">
          ({Math.round(circuit.hoursSinceNominal)}h)
        </span>
      )}
    </span>
  );
}
