// apps/web/src/components/service/cockpit/CircuitIndicator.tsx
// V3.1 Flight Deck - Circuit indicator with animated states
// Refactored to use unified Radix Popover + single-open context

import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { useInstrumentPopover } from './InstrumentClusterRow';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import type { Circuit, CircuitState } from '@ground-control/shared';

interface CircuitIndicatorProps {
  circuit: Circuit;
  onEvidenceClick?: (circuitId: string) => void;
}

/**
 * State configuration for circuit indicator lights
 * 
 * Visual states per design spec:
 * - NOMINAL: Filled green circle, gentle breathing pulse (3s)
 * - DEGRADING: Half-fill amber, slow fade animation (2s)
 * - DOWN: Hollow muted red circle, no animation
 */
const STATE_CONFIG: Record<CircuitState, {
  shapeClass: string;
  animationClass: string;
  badgeClass: string;
}> = {
  nominal: {
    shapeClass: 'bg-[hsl(var(--gc-nominal))]',
    animationClass: 'circuit-breathing',
    badgeClass: 'bg-[hsl(var(--gc-nominal))]/20 text-[hsl(var(--gc-nominal))]',
  },
  degrading: {
    shapeClass: 'bg-[hsl(var(--gc-degrading))]',
    animationClass: 'circuit-fading',
    badgeClass: 'bg-[hsl(var(--gc-degrading))]/20 text-[hsl(var(--gc-degrading))]',
  },
  down: {
    shapeClass: 'border-2 border-[hsl(var(--gc-down))] bg-transparent',
    animationClass: 'circuit-static',
    badgeClass: 'bg-[hsl(var(--gc-down))]/20 text-[hsl(var(--gc-down))]',
  },
};

/**
 * CircuitIndicator - Single circuit light with popover
 * 
 * States:
 * - NOMINAL: Green filled, breathing animation — "alive, humming, healthy"
 * - DEGRADING: Amber filled, fading animation — "losing power, fading"
 * - DOWN: Red hollow, static — "offline, needs restoration"
 */
export function CircuitIndicator({ circuit, onEvidenceClick }: CircuitIndicatorProps) {
  const config = STATE_CONFIG[circuit.state];
  const { isOpen, toggle, close } = useInstrumentPopover(`circuit:${circuit.id}`);

  const handleEvidenceClick = () => {
    close();
    onEvidenceClick?.(circuit.rulepackId ?? circuit.id);
  };

  return (
    <Popover open={isOpen} onOpenChange={(open) => { if (!open) close(); }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={toggle}
          className="flex items-center gap-2 group"
          aria-label={`${circuit.title}, status: ${circuit.stateLabel}`}
        >
          {/* Circuit light indicator */}
          <div
            className={cn(
              'w-4 h-4 rounded-full transition-transform',
              'group-hover:scale-110',
              config.shapeClass,
              config.animationClass
            )}
          />
          {/* Circuit name */}
          <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors">
            {circuit.title}
          </span>
        </button>
      </PopoverTrigger>

      <PopoverContent
        side="bottom"
        align="start"
        className="min-w-48 max-w-56"
      >
        {/* Circuit title */}
        <div className="font-medium text-foreground text-xs">{circuit.title}</div>

        {/* State badge */}
        <div className="mt-1.5">
          <span className={cn(
            'inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wide',
            config.badgeClass
          )}>
            {circuit.stateLabel}
          </span>
        </div>

        {/* State description (from backend vocabulary) */}
        {circuit.stateDescription && (
          <div className="text-muted-foreground mt-1.5 text-[11px]">
            {circuit.stateDescription}
          </div>
        )}

        {/* Window hint (time-in-state) */}
        {circuit.windowHint && (
          <div className="text-muted-foreground mt-1.5 text-[11px]">
            {circuit.windowHint}
          </div>
        )}

        {/* Actions */}
        <div className={cn(
          'flex items-center gap-3 mt-2 pt-1.5',
          'border-t border-border/50 text-[11px]',
        )}>
          {onEvidenceClick && (
            <button
              type="button"
              onClick={handleEvidenceClick}
              className="flex items-center gap-1 text-primary hover:text-primary/80 transition-colors"
            >
              <span>View evidence</span>
              <ChevronRight className="h-3 w-3" />
            </button>
          )}
          {circuit.rulepackId && (
            <ManualEntryLink
              target={{ type: 'rulepack', id: circuit.rulepackId }}
              className="text-[11px] text-muted-foreground hover:text-foreground"
            >
              View standard
            </ManualEntryLink>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
