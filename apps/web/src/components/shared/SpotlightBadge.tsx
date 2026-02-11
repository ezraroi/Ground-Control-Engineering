// apps/web/src/components/shared/SpotlightBadge.tsx
// Reusable badge component for spotlight-matched recommendations

import { Target } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SpotlightBadgeProps {
  /** Spotlight title (for tooltip) */
  title?: string;
  /** Compact mode: icon only (for alternatives list) */
  compact?: boolean;
  className?: string;
}

/**
 * SpotlightBadge - Displays "Org Focus" badge for spotlight-matched items
 * 
 * Usage:
 * - Full badge (default): Shows icon + "Org Focus" text
 * - Compact mode: Shows icon only (for tight spaces like alternatives list)
 * 
 * Render this badge when recommendation.spotlight exists:
 * ```tsx
 * {recommendation.spotlight && (
 *   <SpotlightBadge title={recommendation.spotlight.title} />
 * )}
 * ```
 */
export function SpotlightBadge({ title, compact, className }: SpotlightBadgeProps) {
  if (compact) {
    return (
      <span 
        className={cn('text-amber-500', className)} 
        title={title ?? 'Org Focus'}
      >
        <Target className="h-3.5 w-3.5" />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded',
        'bg-amber-500/10 text-amber-500 border border-amber-500/20',
        className
      )}
      title={title}
    >
      <Target className="h-3 w-3" />
      Org Focus
    </span>
  );
}
