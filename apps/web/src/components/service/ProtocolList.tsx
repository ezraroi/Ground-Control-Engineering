// apps/web/src/components/service/ProtocolList.tsx
// Flight Deck — Protocol Cards (full-width, filterable, sortable)
// Each card shows status + name + achievement type badge + top blocker + expand chevron

import { 
  ChevronRight, 
  FileText,
  FileSearch,
  CheckCircle2,
  Circle,
  CircleSlash,
  CircleDashed,
  Loader2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { BadgePill } from '@/components/shared/BadgePill';
import { AchievementBadge } from '@/components/shared/AchievementBadge';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import { useFlightManual } from '@/hooks/useFlightManual';
import { ProtocolDetail } from './ProtocolDetail';
import type { ProtocolSummary, ProtocolDetail as ProtocolDetailType, ProtocolState } from '@/hooks/useServices';

interface ProtocolListProps {
  /** Protocol summaries (pre-filtered and pre-sorted by backend) */
  protocols: ProtocolSummary[];
  /** Currently expanded protocol ID (one at a time) */
  expandedProtocolId?: string;
  /** Detail data for expanded protocol */
  expandedProtocolDetail?: ProtocolDetailType;
  /** Whether detail is loading */
  isLoadingDetail?: boolean;
  /** Expand/collapse a protocol (null to collapse) */
  onExpandProtocol?: (protocolId: string | null) => void;
  /** Open evidence drawer */
  onOpenEvidence?: (protocolId: string, ruleId?: string) => void;
  /** Scroll to blockers flag (one-shot event) */
  scrollToBlockers?: boolean;
  /** Callback when scroll is complete */
  onScrollComplete?: () => void;
  /** Additional className */
  className?: string;
}

// State icon config — labels come from protocol.stateLabel (backend-owned)
const STATE_CONFIG: Record<ProtocolState, { 
  Icon: React.FC<{ className?: string }>; 
  colorClass: string;
}> = {
  met: {
    Icon: CheckCircle2,
    colorClass: 'text-[hsl(var(--gc-flight-ready))]',
  },
  below: {
    Icon: Circle,
    colorClass: 'text-[hsl(var(--gc-preflight))]',
  },
  telemetry_missing: {
    Icon: CircleSlash,
    colorClass: 'text-[hsl(var(--gc-telemetry-missing))]',
  },
  not_applicable: {
    Icon: CircleDashed,
    colorClass: 'text-muted-foreground',
  },
};

/**
 * ProtocolList — full-width protocol cards
 * Backend handles filtering and sorting; this component renders the results.
 */
export function ProtocolList({
  protocols,
  expandedProtocolId,
  expandedProtocolDetail,
  isLoadingDetail,
  onExpandProtocol,
  onOpenEvidence,
  scrollToBlockers,
  onScrollComplete,
  className,
}: ProtocolListProps) {
  // Determine if we're in "compact mode" (when another protocol is expanded)
  const hasExpandedProtocol = !!expandedProtocolId;

  // Handle row click — toggle expansion
  const handleRowClick = (protocolId: string) => {
    if (expandedProtocolId === protocolId) {
      onExpandProtocol?.(null);
    } else {
      onExpandProtocol?.(protocolId);
    }
  };

  // Handle Evidence button click
  const handleEvidence = (protocolId: string) => {
    onOpenEvidence?.(protocolId);
  };

  if (protocols.length === 0) {
    return (
      <div className={cn('p-6 bg-card rounded-lg border border-border text-center', className)}>
        <FileText className="h-8 w-8 mx-auto mb-2 opacity-50 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">No protocols match this filter</p>
      </div>
    );
  }

  return (
    <div className={cn('space-y-3', className)}>
      {protocols.map((protocol) => {
        const isExpanded = expandedProtocolId === protocol.protocolId;
        
        // When another protocol is expanded, show compact rows for the rest
        if (hasExpandedProtocol && !isExpanded) {
          return (
            <CompactProtocolRow
              key={protocol.protocolId}
              protocol={protocol}
              onClick={() => handleRowClick(protocol.protocolId)}
              onEvidence={() => handleEvidence(protocol.protocolId)}
            />
          );
        }
        
        // Expanded protocol with detail view
        if (isExpanded) {
          return (
            <div key={protocol.protocolId} className="space-y-2">
              <ProtocolCard
                protocol={protocol}
                isExpanded={true}
                onClick={() => handleRowClick(protocol.protocolId)}
                onEvidence={() => handleEvidence(protocol.protocolId)}
              />
              
              {/* Loading state */}
              {isLoadingDetail && (
                <div className="flex items-center justify-center py-8 bg-secondary/20 rounded-md border border-border/30">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  <span className="ml-2 text-sm text-muted-foreground">Loading rules...</span>
                </div>
              )}
              
              {/* Protocol detail inline */}
              {expandedProtocolDetail && !isLoadingDetail && (
                <ProtocolDetail
                  protocol={expandedProtocolDetail}
                  scrollToBlockers={scrollToBlockers}
                  onScrollComplete={onScrollComplete}
                  onOpenEvidence={(ruleId) => onOpenEvidence?.(protocol.protocolId, ruleId)}
                />
              )}
            </div>
          );
        }
        
        // Normal row (when nothing is expanded)
        return (
          <ProtocolCard
            key={protocol.protocolId}
            protocol={protocol}
            isExpanded={false}
            onClick={() => handleRowClick(protocol.protocolId)}
            onEvidence={() => handleEvidence(protocol.protocolId)}
          />
        );
      })}
    </div>
  );
}

/**
 * Protocol card — full-width, shows status + name + achievement badge + top blocker + chevron
 */
interface ProtocolCardProps {
  protocol: ProtocolSummary;
  isExpanded: boolean;
  onClick?: () => void;
  onEvidence?: () => void;
}

function ProtocolCard({
  protocol,
  isExpanded,
  onClick,
  onEvidence,
}: ProtocolCardProps) {
  const { openManual } = useFlightManual();
  const stateConfig = STATE_CONFIG[protocol.state];
  const StateIcon = stateConfig.Icon;

  return (
    <div
      className={cn(
        'p-4 rounded-lg',
        'bg-card border border-border',
        'hover:bg-secondary/30 transition-colors',
        isExpanded && 'bg-secondary/30 ring-1 ring-primary/20',
      )}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onClick?.()}
    >
      <div className="flex items-start gap-3">
        {/* State icon */}
        <StateIcon className={cn('h-4 w-4 shrink-0 mt-1', stateConfig.colorClass)} />

        {/* Protocol info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={cn(
              'text-sm font-medium',
              !protocol.requiredForReadiness && 'text-muted-foreground',
            )}>{protocol.name}</span>
            <ManualEntryLink
              target={{ type: 'rulepack', id: protocol.protocolId }}
              variant="icon"
            />
            <AchievementBadge
              achievementType={protocol.achievementType}
              onClick={() => openManual({ type: 'legend', id: 'vocabulary' }, 'legend')}
            />
            <BadgePill
              badgeType={protocol.badgeType}
              badgeLevel={
                protocol.badgeType === 'GATEKEEPER' && protocol.state === 'below'
                  ? undefined
                  : protocol.currentLevel ?? protocol.baseline
              }
              baselineRequired={protocol.baseline}
              badgeTypeLabel={protocol.badgeTypeLabel}
              badgeTypeDescription={protocol.badgeTypeDescription}
            />
            {!protocol.requiredForReadiness && (
              <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium text-muted-foreground/70 bg-muted/50">
                Informational
              </span>
            )}
          </div>

          {/* Top blocker summary — one line, only for non-met protocols */}
          {!isExpanded && protocol.state !== 'met' && protocol.topRule && (
            <p className="text-xs text-muted-foreground mt-1 line-clamp-1">
              Top blocker: {protocol.topRule.title}
            </p>
          )}

          {/* Purpose (when expanded) */}
          {isExpanded && protocol.purpose && (
            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
              {protocol.purpose}
            </p>
          )}
        </div>

        {/* Actions: Evidence button + expand chevron */}
        <div className="flex items-center gap-1 shrink-0 mt-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEvidence?.();
                }}
                className="p-1.5 rounded hover:bg-secondary transition-colors"
                aria-label="View evidence"
              >
                <FileSearch className="h-4 w-4 text-muted-foreground" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Evidence</TooltipContent>
          </Tooltip>

          <ChevronRight
            className={cn(
              'h-4 w-4 text-muted-foreground transition-transform',
              isExpanded && 'rotate-90',
            )}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Compact protocol row — used when another protocol is expanded
 */
interface CompactProtocolRowProps {
  protocol: ProtocolSummary;
  onClick?: () => void;
  onEvidence?: () => void;
}

function CompactProtocolRow({ protocol, onClick, onEvidence }: CompactProtocolRowProps) {
  const { openManual } = useFlightManual();
  const stateConfig = STATE_CONFIG[protocol.state];
  const StateIcon = stateConfig.Icon;
  
  return (
    <div
      className={cn(
        'flex items-center gap-2 py-2 px-3 rounded',
        'hover:bg-secondary/50 transition-colors',
      )}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onClick?.()}
    >
      <StateIcon className={cn('h-4 w-4 shrink-0', stateConfig.colorClass)} />
      <span className={cn(
        'text-sm font-medium truncate flex-1',
        !protocol.requiredForReadiness && 'text-muted-foreground',
      )}>{protocol.name}</span>
      <ManualEntryLink
        target={{ type: 'rulepack', id: protocol.protocolId }}
        variant="icon"
      />
      <AchievementBadge
        achievementType={protocol.achievementType}
        onClick={() => openManual({ type: 'legend', id: 'vocabulary' }, 'legend')}
      />
      {!protocol.requiredForReadiness && (
        <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium text-muted-foreground/70 bg-muted/50 shrink-0">
          Informational
        </span>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEvidence?.();
            }}
            className="p-1.5 rounded hover:bg-secondary transition-colors"
            aria-label="View evidence"
          >
            <FileSearch className="h-4 w-4 text-muted-foreground" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Evidence</TooltipContent>
      </Tooltip>
      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
    </div>
  );
}

export default ProtocolList;
