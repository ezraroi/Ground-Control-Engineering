// apps/web/src/components/shared/CelebrationStrip.tsx
// Shared celebration strip — tier-aware rendering for all altitudes.
//
// Used by: CockpitHeader (service), HuddleHeader (team), MissionMapView (org).
// VitalityBrief uses a drawer-specific centered layout and does not use this component.

import { cn } from '@/lib/utils';
import { isTierC, isFullMastery } from '@/lib/celebration-tiers';
import { Check, Sparkles } from 'lucide-react';
import type { Celebration } from '@ground-control/shared';

interface CelebrationStripProps {
  celebration: Celebration;
  className?: string;
}

/**
 * CelebrationStrip — tier-aware celebration rendering.
 *
 * Charter v4.0 Tone Model:
 * - Tier B (crew_encouragement): Check icon, muted text, subtle border
 * - Tier C (earned_celebration): Sparkles icon, medium text, nominal border
 * - Tier C peak (full_mastery): Sparkles icon + core-light-up glow animation
 */
export function CelebrationStrip({ celebration, className }: CelebrationStripProps) {
  const tierC = isTierC(celebration.tier);
  const mastery = isFullMastery(celebration.tier);

  return (
    <div
      className={cn(
        'flex items-center gap-2 mt-4 pt-3 border-t',
        tierC
          ? 'border-[hsl(var(--gc-nominal))]/30'
          : 'border-border/30',
        className,
      )}
    >
      {tierC ? (
        <Sparkles className={cn(
          'h-4 w-4 text-[hsl(var(--gc-nominal))] shrink-0',
          mastery && 'core-light-up',
        )} />
      ) : (
        <Check className="h-4 w-4 text-[hsl(var(--gc-nominal))] shrink-0" />
      )}
      <div className="flex-1 min-w-0">
        <span className={cn(
          'text-sm',
          tierC ? 'font-medium text-foreground' : 'text-muted-foreground',
        )}>
          {celebration.text}
        </span>
        <p className="text-xs text-muted-foreground mt-0.5">
          {celebration.subtitle}
        </p>
      </div>
    </div>
  );
}
