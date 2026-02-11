// apps/web/src/components/shared/MomentumDisplay.tsx
// Momentum trajectory display — always secondary (P-M1), never competitive (P-M2)
//
// Pure renderer: the backend provides all display text via headlineLabel,
// subtextLabel, tooltipText, and directionLabel. This component has zero domain logic.
//
// Variants (P-M8 gradient — shape over numbers at higher altitudes):
//   full   — sparkline + headline + subtext + InfoTooltip (service cockpit, team huddle)
//   visual — sparkline + directionLabel word + tooltip    (org summary)
//   spark  — sparkline + trend arrow + tooltip            (team rows, service table rows)

import { cn } from '@/lib/utils';
import { Sparkline } from './Sparkline';
import { Tooltip, TooltipTrigger, TooltipContent, InfoTooltip } from '@/components/ui/tooltip';
import type { MomentumData } from '@ground-control/shared';

interface MomentumDisplayProps {
  /** Momentum data from API (includes all display labels) */
  momentum: MomentumData | undefined;
  /** Display variant (P-M8): full | visual | spark */
  variant?: 'full' | 'visual' | 'spark';
  /** Sparkline width in pixels */
  sparklineWidth?: number;
  /** Sparkline height in pixels */
  sparklineHeight?: number;
  /** Additional className */
  className?: string;
}

/** Trend arrow character for spark variant */
function trendArrow(trend: 'up' | 'down' | 'flat'): string {
  switch (trend) {
    case 'up': return '↑';
    case 'down': return '↓';
    case 'flat': return '→';
  }
}

/** Trend color class (P-M6: no alarm state — declining uses neutral, not amber) */
function getTrendColor(trend: 'up' | 'down' | 'flat'): string {
  switch (trend) {
    case 'up':
      return 'text-primary';
    case 'down':
    case 'flat':
      return 'text-muted-foreground';
  }
}

/** Tooltip detail block shared by spark and visual variants */
function TooltipDetail({ momentum }: { momentum: MomentumData }) {
  return (
    <div className="flex flex-col gap-1 text-xs max-w-[250px]">
      {momentum.headlineLabel && (
        <span className="font-medium">{momentum.headlineLabel}</span>
      )}
      {momentum.subtextLabel && (
        <span className="text-muted-foreground">{momentum.subtextLabel}</span>
      )}
      {momentum.tooltipText && (
        <span className="text-muted-foreground/80">{momentum.tooltipText}</span>
      )}
    </div>
  );
}

/**
 * Momentum trajectory display component
 *
 * Backend provides headlineLabel, subtextLabel, tooltipText, and directionLabel.
 * This component renders them — no altitude switching, no formatting.
 *
 * P-M8 variant gradient:
 *   spark  → shape + arrow (highest altitude, most visual)
 *   visual → shape + one word (org summary)
 *   full   → shape + labels (service/team detail)
 */
export function MomentumDisplay({
  momentum,
  variant = 'full',
  sparklineWidth = 80,
  sparklineHeight = 24,
  className,
}: MomentumDisplayProps) {
  if (!momentum) {
    return null;
  }

  const { series, trend, directionLabel } = momentum;
  const trendColor = getTrendColor(trend);

  // ── spark: sparkline + trend arrow, all detail in tooltip ──────
  if (variant === 'spark') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <div className={cn('flex items-center gap-1.5 cursor-default', className)}>
            {series.length > 1 && (
              <Sparkline
                data={series}
                width={sparklineWidth}
                height={sparklineHeight}
                className="text-primary"
              />
            )}
            <span className={cn('text-xs font-medium', trendColor)}>
              {trendArrow(trend)}
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" align="center">
          <TooltipDetail momentum={momentum} />
        </TooltipContent>
      </Tooltip>
    );
  }

  // ── visual: sparkline + direction word, detail in tooltip ──────
  if (variant === 'visual') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <div className={cn('flex items-center gap-2 cursor-default', className)}>
            {series.length > 1 && (
              <Sparkline
                data={series}
                width={sparklineWidth}
                height={sparklineHeight}
                className="text-primary"
              />
            )}
            <span className={cn('text-sm font-medium capitalize', trendColor)}>
              {directionLabel}
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" align="center">
          <TooltipDetail momentum={momentum} />
        </TooltipContent>
      </Tooltip>
    );
  }

  // ── full: sparkline + headline + subtext + InfoTooltip ─────────
  const { headlineLabel, subtextLabel, tooltipText } = momentum;

  return (
    <div className={cn('flex flex-col gap-0.5', className)}>
      {/* Sparkline — P-M4: shape is primary communication */}
      {series.length > 1 && (
        <Sparkline
          data={series}
          width={sparklineWidth}
          height={sparklineHeight}
          className="text-primary"
        />
      )}

      {/* Line 1: Headline — the one metric that answers the altitude question */}
      <div className="flex items-center gap-1">
        <span className="text-sm font-medium text-foreground">
          {headlineLabel}
        </span>
        {/* P-M3: Inspectability — one-interaction explanation */}
        {tooltipText && (
          <InfoTooltip content={tooltipText} iconClassName="h-3 w-3" />
        )}
      </div>

      {/* Line 2: Subtext — secondary context */}
      <span className={cn('text-xs', trendColor)}>
        {subtextLabel}
      </span>
    </div>
  );
}

export default MomentumDisplay;
