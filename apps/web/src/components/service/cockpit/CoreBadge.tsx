// apps/web/src/components/service/cockpit/CoreBadge.tsx
// Cores section — iconic badge for a single Core capability
//
// Renders a distinct icon per Core with always-visible label.
// Earned cores are "lit up" (teal fill + glow).
// Not-earned cores are dim outlines showing the full possibility space.
//
// Navigation intent is resolved internally based on core state.
// Parent provides handlers per intent — CoreBadge picks the right one.

import { ChevronRight, HelpCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LucideIcon } from '@/lib/dynamic-icon';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { useInstrumentPopover } from './InstrumentClusterRow';
import type { Core, CoreState } from '@ground-control/shared';

// ─────────────────────────────────────────────────────────────────
// Intent-based navigation callbacks
// ─────────────────────────────────────────────────────────────────

interface CoreNavigationHandlers {
  /** Earned → view evidence/details for this Core */
  onViewDetails?: (core: Core) => void;
  /** Not Earned → view the upgrade path to earn this Core */
  onViewUpgradePath?: (core: Core) => void;
  /** Telemetry Missing → connect the missing signals */
  onConnectTelemetry?: (core: Core) => void;
}

interface CoreBadgeProps extends CoreNavigationHandlers {
  core: Core;
}

// ─────────────────────────────────────────────────────────────────
// Visual state configuration
// ─────────────────────────────────────────────────────────────────

interface CoreVisualConfig {
  iconClass: string;
  labelClass: string;
  glowClass: string;
  stateBadgeClass: string;
}

const STATE_CONFIG: Record<CoreState, CoreVisualConfig> = {
  earned: {
    iconClass: 'text-[hsl(var(--gc-core-earned))]',
    labelClass: 'text-foreground',
    glowClass: 'core-earned-glow',
    stateBadgeClass: 'bg-[hsl(var(--gc-core-earned))]/20 text-[hsl(var(--gc-core-earned))]',
  },
  not_earned: {
    iconClass: 'text-muted-foreground/25',
    labelClass: 'text-muted-foreground/45',
    glowClass: '',
    stateBadgeClass: 'bg-muted text-muted-foreground',
  },
  telemetry_missing: {
    iconClass: 'text-muted-foreground/25',
    labelClass: 'text-muted-foreground/45',
    glowClass: '',
    stateBadgeClass: 'bg-[hsl(var(--gc-degrading))]/20 text-[hsl(var(--gc-degrading))]',
  },
  not_applicable: {
    iconClass: 'text-muted-foreground/15',
    labelClass: 'text-muted-foreground/35',
    glowClass: '',
    stateBadgeClass: 'bg-muted/50 text-muted-foreground/50',
  },
};

// ─────────────────────────────────────────────────────────────────
// Navigation intent resolution
// ─────────────────────────────────────────────────────────────────

interface ResolvedAction {
  label: string;
  handler: (core: Core) => void;
}

/**
 * Resolve the navigation action for a core based on its state.
 * Returns null if the parent hasn't provided a handler for this intent.
 */
function resolveAction(state: CoreState, handlers: CoreNavigationHandlers): ResolvedAction | null {
  switch (state) {
    case 'earned':
      return handlers.onViewDetails
        ? { label: 'View details', handler: handlers.onViewDetails }
        : null;
    case 'not_earned':
      return handlers.onViewUpgradePath
        ? { label: 'View upgrade path', handler: handlers.onViewUpgradePath }
        : null;
    case 'telemetry_missing':
      return handlers.onConnectTelemetry
        ? { label: 'Connect telemetry', handler: handlers.onConnectTelemetry }
        : null;
    case 'not_applicable':
      return null;
  }
}

// ─────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────

/**
 * CoreBadge — iconic badge for a single Core capability.
 *
 * Visual states:
 * - Earned: Teal icon fill + subtle glow, full-opacity label
 * - Not Earned: Dim outline icon at 25% opacity, label at 45% opacity
 * - Telemetry Missing: Same as not-earned + ? indicator
 *
 * Navigation intent is resolved internally — the component picks the
 * right handler based on core.state. Parent only provides what it can handle.
 */
export function CoreBadge({
  core,
  onViewDetails,
  onViewUpgradePath,
  onConnectTelemetry,
}: CoreBadgeProps) {
  const config = STATE_CONFIG[core.state];
  const { isOpen, toggle, close } = useInstrumentPopover(`core:${core.id}`);
  const action = resolveAction(core.state, { onViewDetails, onViewUpgradePath, onConnectTelemetry });

  const handleAction = () => {
    close();
    action?.handler(core);
  };

  return (
    <Popover open={isOpen} onOpenChange={(open) => { if (!open) close(); }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={toggle}
          className={cn(
            'flex flex-col items-center gap-1 p-1.5 rounded-md',
            'w-20 transition-all',
            'hover:brightness-110',
            'focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring',
          )}
          aria-label={`${core.title}: ${core.stateLabel}`}
        >
          {/* Icon */}
          <div className={cn('relative', config.glowClass)}>
            <LucideIcon
              name={core.icon}
              className={cn('h-7 w-7 transition-colors', config.iconClass)}
              strokeWidth={core.state === 'earned' ? 2 : 1.5}
            />
            {/* Telemetry missing indicator */}
            {core.state === 'telemetry_missing' && (
              <HelpCircle className="absolute -top-1 -right-1 h-3 w-3 text-[hsl(var(--gc-degrading))]" />
            )}
          </div>

          {/* Label — always visible, readable at a glance */}
          <span className={cn(
            'text-[10px] leading-tight text-center w-full line-clamp-2',
            config.labelClass
          )}>
            {core.title}
          </span>
        </button>
      </PopoverTrigger>

      <PopoverContent
        side="bottom"
        align="center"
        className="min-w-48 max-w-56"
      >
        {/* Core title */}
        <div className="font-medium text-foreground text-xs">{core.title}</div>

        {/* State badge */}
        <div className="mt-1.5">
          <span className={cn(
            'inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wide',
            config.stateBadgeClass
          )}>
            {core.stateLabel}
          </span>
        </div>

        {/* Readiness context (from backend vocabulary) */}
        <div className="text-muted-foreground/70 mt-1 text-[10px] italic">
          {core.readinessHint}
        </div>

        {/* State description (from backend vocabulary) */}
        {core.stateDescription && (
          <div className="text-muted-foreground mt-1.5 text-[11px]">
            {core.stateDescription}
          </div>
        )}

        {/* Rationale / description */}
        {core.rationale && (
          <div className="text-muted-foreground mt-1.5 text-[11px] line-clamp-2">
            {core.rationale}
          </div>
        )}

        {/* Navigation link — rendered only if parent provided a handler for this state */}
        {action && (
          <button
            type="button"
            onClick={handleAction}
            className={cn(
              'flex items-center gap-1 w-full mt-2 pt-1.5',
              'border-t border-border/50 text-[11px] text-primary',
              'hover:text-primary/80 transition-colors'
            )}
          >
            <span>{action.label}</span>
            <ChevronRight className="h-3 w-3" />
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
