// apps/web/src/components/shared/BadgePill.tsx
// Data-driven badge pill with mechanism icon and tier colors
// Designer feedback: Keep labels visible, icons are additive only
// Badge type drives icon, level drives tier color (unified model)

import { Layers, Shield, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { BadgeType } from '@ground-control/shared';

/**
 * Tier color configuration (CSS variable names)
 * Maps badge level to tier color for visual distinction
 * Uses CSS variables defined in index.css (--gc-tier-*)
 */
const TIER_COLORS: Record<string, string> = {
  GOLD: 'bg-[hsl(var(--gc-tier-gold)/0.2)] text-[hsl(var(--gc-tier-gold))] border-[hsl(var(--gc-tier-gold)/0.3)]',
  SILVER: 'bg-[hsl(var(--gc-tier-silver)/0.2)] text-[hsl(var(--gc-tier-silver))] border-[hsl(var(--gc-tier-silver)/0.3)]',
  BRONZE: 'bg-[hsl(var(--gc-tier-bronze)/0.2)] text-[hsl(var(--gc-tier-bronze))] border-[hsl(var(--gc-tier-bronze)/0.3)]',
  NOT_MET: 'bg-[hsl(var(--gc-tier-not-met)/0.15)] text-[hsl(var(--gc-tier-not-met))] border-[hsl(var(--gc-tier-not-met)/0.3)]',
  PASS: 'bg-[hsl(var(--gc-tier-pass)/0.2)] text-[hsl(var(--gc-tier-pass))] border-[hsl(var(--gc-tier-pass)/0.3)]',
  NOT_EVALUATED: 'bg-secondary text-muted-foreground border-border',
};

interface BadgePillProps {
  /** The badge mechanism type - determines icon (LADDER/GATEKEEPER) */
  badgeType?: BadgeType;
  /** The badge level text - rendered as-is (e.g., BRONZE, SILVER, GOLD, PASS) */
  badgeLevel?: string;
  /** Required baseline level for tooltip context */
  baselineRequired?: string;
  /** Backend-owned: human-readable badge type label (overrides MECHANISM_CONFIG.label) */
  badgeTypeLabel?: string;
  /** Backend-owned: tooltip explaining the badge mechanism (overrides MECHANISM_CONFIG.hint) */
  badgeTypeDescription?: string;
  /** Size variant */
  size?: 'sm' | 'md';
  /** Whether to show the mechanism icon */
  showIcon?: boolean;
  /** Optional window hint for CIRCUIT badges (e.g., "7d window") */
  windowHint?: string;
  /** Additional className for the pill container */
  className?: string;
}

/**
 * Mechanism icon configuration
 * Maps badge type to icon - NOT level!
 * This is the only place where badge type affects visual rendering
 */
const MECHANISM_CONFIG: Record<BadgeType, {
  Icon: LucideIcon;
  label: string;
  hint: string;
}> = {
  LADDER: {
    Icon: Layers,
    label: 'Ladder',
    hint: 'Progress through tiers (Bronze → Silver → Gold)',
  },
  GATEKEEPER: {
    Icon: Shield,
    label: 'Gatekeeper',
    hint: 'Pass/Fail gate check',
  },
};

/**
 * BadgePill component
 * 
 * Renders: [mechanism icon] [level text pill]
 * 
 * Key design decisions:
 * - Icon is selected by badgeType (mechanism), NOT by parsing the level string
 * - Level text is rendered as-is with no conditionals
 * - Tier color is applied based on badge level (GOLD, SILVER, BRONZE, FAIL, PASS)
 * - Tooltip provides context: badge type, mechanism hint, baseline, current
 */
export function BadgePill({
  badgeType,
  badgeLevel,
  baselineRequired,
  badgeTypeLabel,
  badgeTypeDescription,
  size = 'sm',
  showIcon = true,
  windowHint,
  className,
}: BadgePillProps) {
  // If no level provided, don't render anything
  if (!badgeLevel) {
    return null;
  }

  const mechanismConfig = badgeType ? MECHANISM_CONFIG[badgeType] : null;
  const MechanismIcon = mechanismConfig?.Icon;

  // Get tier color based on badge level (fallback to neutral/default)
  const tierColorClass = TIER_COLORS[badgeLevel] ?? TIER_COLORS.NOT_EVALUATED;

  const sizeClasses = {
    sm: 'text-xs px-1.5 py-0.5',
    md: 'text-sm px-2 py-1',
  };

  const iconSizeClasses = {
    sm: 'h-3 w-3',
    md: 'h-3.5 w-3.5',
  };

  // Build tooltip content — prefer backend-owned labels when available
  const tooltipContent = (
    <div className="space-y-1.5">
      {(badgeTypeLabel || mechanismConfig) && (
        <div>
          <div className="font-medium">{badgeTypeLabel ?? mechanismConfig?.label}</div>
          <div className="text-muted-foreground">{badgeTypeDescription ?? mechanismConfig?.hint}</div>
        </div>
      )}
      {baselineRequired && (
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">Required:</span>
          <span className="font-mono">{baselineRequired}</span>
        </div>
      )}
      {badgeLevel && (
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">Observed:</span>
          <span className="font-mono">{badgeLevel}</span>
        </div>
      )}
      {windowHint && (
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">Window:</span>
          <span className="font-mono">{windowHint}</span>
        </div>
      )}
    </div>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded font-medium border',
            'cursor-help',
            tierColorClass,
            sizeClasses[size],
            className
          )}
        >
          {/* Mechanism icon - driven by badgeType, not level */}
          {showIcon && MechanismIcon && (
            <MechanismIcon className={cn('opacity-80', iconSizeClasses[size])} />
          )}
          {/* Level text - rendered as-is, no conditionals */}
          <span className="font-mono">{badgeLevel}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-xs max-w-[280px]">
        {tooltipContent}
      </TooltipContent>
    </Tooltip>
  );
}

export default BadgePill;
