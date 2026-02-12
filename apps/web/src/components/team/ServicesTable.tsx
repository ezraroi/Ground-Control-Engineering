// apps/web/src/components/team/ServicesTable.tsx
// V3 Squad Console - Services Table with integrated filters
// Search and Segment filters moved from CommandBar for better UX

import { ChevronUp, ChevronDown, ExternalLink, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTooltip, Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { MomentumDisplay } from '@/components/shared/MomentumDisplay';
import { TRAJECTORY_ICON, TRAJECTORY_SECTION_LABEL, SPARKLINE_SIZES } from '@/lib/momentum-visuals';
import { useVocabulary } from '@/hooks/useConfig';
import type { TeamServiceRow } from '@/hooks/useTeams';
import type { ReadinessStatus, UpgradeRecommendation } from '@ground-control/shared';
import type { Segment } from '@/hooks/useViewState';

// Anti-surveillance: only Name (default A-Z) and Next Step (progress-oriented)
// Momentum, Cores, Circuits, Coverage are intentionally non-sortable (P-M2).
type SortColumn = 'name' | 'nextStep';

interface ServicesTableProps {
  /** Services data */
  services: TeamServiceRow[];
  /** Currently active sort column */
  sortBy: string;
  /** Sort direction */
  sortDir: 'asc' | 'desc';
  /** Sort change handler */
  onSortChange: (column: SortColumn, dir: 'asc' | 'desc') => void;
  /** Show vitality columns (Circuits, Momentum) */
  showVitality?: boolean;
  /** Click handler for service row */
  onServiceClick?: (serviceId: string) => void;
  /** Click handler for next step — passes full UpgradeRecommendation for drawer routing */
  onNextStepClick?: (serviceId: string, nextStep: UpgradeRecommendation) => void;
  /** Current segment filter */
  segment: Segment;
  /** Segment change handler */
  onSegmentChange: (segment: Segment) => void;
  /** Current search query */
  search: string;
  /** Search change handler */
  onSearchChange: (search: string) => void;
  /** Additional className */
  className?: string;
}

// Visual config — labels and descriptions come from vocabulary API
const READINESS_STYLE: Record<ReadinessStatus, { colorClass: string; bgClass: string }> = {
  FLIGHT_READY: {
    colorClass: 'text-[hsl(var(--gc-flight-ready))]',
    bgClass: 'bg-[hsl(var(--gc-flight-ready))]/10',
  },
  PRE_FLIGHT: {
    colorClass: 'text-[hsl(var(--gc-preflight))]',
    bgClass: 'bg-[hsl(var(--gc-preflight))]/10',
  },
  TELEMETRY_MISSING: {
    colorClass: 'text-[hsl(var(--gc-telemetry-missing))]',
    bgClass: 'bg-[hsl(var(--gc-telemetry-missing))]/10',
  },
};

/**
 * ServicesTable component
 * Table of team services with integrated search, segment filter, and sorting
 * Follows TeamMatrix pattern for header controls
 */
export function ServicesTable({
  services,
  sortBy,
  sortDir,
  onSortChange,
  showVitality = false,
  onServiceClick,
  onNextStepClick,
  segment,
  onSegmentChange,
  search,
  onSearchChange,
  className,
}: ServicesTableProps) {
  const { data: vocabulary } = useVocabulary();

  // Coaching topic lookups from vocabulary
  const nominalCircuitsTopic = vocabulary?.coachingTopics?.find(t => t.id === 'nominalCircuits');

  // Build readiness label/description lookup from vocabulary, indexed by both
  // lowercase IDs (flight_ready) and uppercase ReadinessStatus (FLIGHT_READY)
  const readinessLookup: Record<string, { label: string; description: string }> = {};
  const READINESS_UPPER_MAP: Record<string, string> = {
    flight_ready: 'FLIGHT_READY',
    preflight: 'PRE_FLIGHT',
    telemetry_missing: 'TELEMETRY_MISSING',
  };
  if (vocabulary?.readinessStates) {
    for (const entry of vocabulary.readinessStates) {
      const data = { label: entry.label, description: entry.description };
      readinessLookup[entry.id] = data;
      const upper = READINESS_UPPER_MAP[entry.id];
      if (upper) readinessLookup[upper] = data;
    }
  }

  // Build segment options from vocabulary
  const segmentOptions: { value: Segment; label: string }[] = [
    { value: 'all', label: 'All' },
    ...(['flight_ready', 'preflight', 'telemetry_missing'] as Segment[]).map(seg => ({
      value: seg,
      label: readinessLookup[seg]?.label ?? seg,
    })),
  ];

  const handleSort = (column: SortColumn) => {
    if (sortBy === column) {
      // Toggle direction
      onSortChange(column, sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      // New column - default to ascending
      onSortChange(column, 'asc');
    }
  };

  const SortIcon = ({ column }: { column: SortColumn }) => {
    if (sortBy !== column) return null;
    return sortDir === 'asc' ? (
      <ChevronUp className="h-3.5 w-3.5" />
    ) : (
      <ChevronDown className="h-3.5 w-3.5" />
    );
  };

  return (
    <div className={cn('flex flex-col', className)}>
      {/* Header with search, segment filter, and result count */}
      <div className="flex items-center gap-4 px-4 py-2 border-b border-border bg-card/50">
        {/* Search */}
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search services..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full pl-9 pr-4 py-1.5 text-sm rounded-md bg-secondary/50 border border-border focus:outline-hidden focus:ring-2 focus:ring-ring"
          />
        </div>

        {/* Segment filter tabs */}
        <div className="flex items-center gap-1">
          {segmentOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => onSegmentChange(option.value)}
              className={cn(
                'px-3 py-1.5 text-sm font-medium rounded-md transition-colors',
                segment === option.value
                  ? 'bg-primary/20 text-primary'
                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Result count */}
        <span className="text-sm text-muted-foreground">
          {services.length} service{services.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Empty state */}
      {services.length === 0 ? (
        <div className="p-8 text-center text-muted-foreground">
          {search || segment !== 'all'
            ? 'No services match the current filters. Try clearing filters to see the full set.'
            : 'No services found for this team.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
        <thead className="bg-secondary/30">
          <tr>
            <th className="text-left px-4 py-3 font-medium">
              <button
                type="button"
                onClick={() => handleSort('name')}
                className="flex items-center gap-1 hover:text-foreground transition-colors"
              >
                Service
                <SortIcon column="name" />
              </button>
            </th>
            <th className="text-left px-4 py-3 font-medium w-40">
              Status
            </th>
            <th className="text-left px-4 py-3 font-medium">
              <button
                type="button"
                onClick={() => handleSort('nextStep')}
                className="flex items-center gap-1 hover:text-foreground transition-colors"
              >
                Next Step
                <SortIcon column="nextStep" />
              </button>
            </th>
            <th className="text-center px-4 py-3 font-medium w-20">
              Cores
            </th>
            {showVitality && (
              <>
                <th className="text-center px-4 py-3 font-medium w-20">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="flex items-center gap-1 justify-center mx-auto">
                        Circuits
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{nominalCircuitsTopic?.description ?? 'Circuit health state'}</TooltipContent>
                  </Tooltip>
                </th>
                {/* Trajectory column — non-sortable (P-M2: no ranking by momentum) */}
                <th className="text-center px-4 py-3 font-medium w-28">
                  <span className="flex items-center gap-1 justify-center text-muted-foreground mx-auto">
                    <TRAJECTORY_ICON className="h-3.5 w-3.5" />
                    <span className="text-xs">{TRAJECTORY_SECTION_LABEL}</span>
                  </span>
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {services.map(service => (
            <ServiceRow
              key={service.serviceId}
              service={service}
              showVitality={showVitality}
              onServiceClick={onServiceClick}
              onNextStepClick={onNextStepClick}
              readinessLookup={readinessLookup}
            />
          ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}

interface ServiceRowProps {
  service: TeamServiceRow;
  showVitality: boolean;
  onServiceClick?: (serviceId: string) => void;
  onNextStepClick?: (serviceId: string, nextStep: UpgradeRecommendation) => void;
  readinessLookup: Record<string, { label: string; description: string }>;
}

function ServiceRow({
  service,
  showVitality,
  onServiceClick,
  onNextStepClick,
  readinessLookup,
}: ServiceRowProps) {
  const style = READINESS_STYLE[service.readinessStatus];
  const vocabEntry = readinessLookup[service.readinessStatus];

  return (
    <tr className="hover:bg-secondary/20 transition-colors">
      {/* Service name */}
      <td className="px-4 py-3">
        <button
          type="button"
          onClick={() => onServiceClick?.(service.serviceId)}
          className="flex items-center gap-2 text-foreground hover:text-primary transition-colors group"
        >
          <span className="font-medium">{service.serviceName}</span>
          <ExternalLink className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
        </button>
      </td>

      {/* Status badge */}
      <td className="px-4 py-3">
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              'inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium',
              style.bgClass,
              style.colorClass
            )}
          >
            {vocabEntry?.label ?? service.readinessStatus}
          </span>
          {vocabEntry?.description && (
            <InfoTooltip 
              content={vocabEntry.description}
              iconClassName="h-3.5 w-3.5"
            />
          )}
        </div>
      </td>

      {/* Next Step — merged closestWin / topUpgrade (progress-first cascade) */}
      <td className="px-4 py-3">
        {service.nextStep ? (
          <button
            type="button"
            onClick={() => onNextStepClick?.(service.serviceId, service.nextStep!)}
            className="text-left group"
          >
            <div className="text-sm text-primary group-hover:underline truncate">
              {service.nextStep.title}
            </div>
            <div className="text-xs text-muted-foreground">
              {service.nextStep.typeLabel}
            </div>
          </button>
        ) : (
          <span className="text-muted-foreground text-sm">—</span>
        )}
      </td>

      {/* Cores count */}
      <td className="px-4 py-3 text-center">
        <span className="tabular-nums">{service.coreCount}</span>
      </td>

      {/* Vitality columns */}
      {showVitality && (
        <>
          <td className="px-4 py-3 text-center">
            <CircuitState 
              nominal={service.circuitCount} 
              attention={service.attentionCircuitCount} 
            />
          </td>
          <td className="px-4 py-3">
            <MomentumDisplay
              momentum={service.momentum}
              variant="spark"
              sparklineWidth={SPARKLINE_SIZES.spark.width}
              sparklineHeight={SPARKLINE_SIZES.spark.height}
            />
          </td>
        </>
      )}
    </tr>
  );
}

/**
 * Circuit state display — shows health state text, not a ratio (anti-surveillance)
 * Spec section 3.5: "Circuits state (nominal/degrading)"
 */
function CircuitState({ nominal, attention }: { nominal: number; attention: number }) {
  const total = nominal + attention;
  
  if (total === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  
  if (attention > 0) {
    return (
      <span className="text-amber-500 text-xs">
        {attention} degrading
      </span>
    );
  }
  
  return (
    <span className="text-foreground text-xs">
      {nominal} nominal
    </span>
  );
}

export default ServicesTable;
