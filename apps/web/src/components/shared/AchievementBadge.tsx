// apps/web/src/components/shared/AchievementBadge.tsx
// Shared achievement type badge — Core or Circuit indicator.
// Used in ProtocolList, NextBestUpgrade alternatives, and any surface
// where the achievement type distinction must be visible (Charter P6).

import { Zap, Shield } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AchievementType } from '@ground-control/shared';

interface AchievementBadgeProps {
  achievementType?: AchievementType;
  className?: string;
  /** Optional click handler — used by Flight Manual contextual entry points */
  onClick?: () => void;
}

/**
 * Achievement type badge — Core (Foundation) or Circuit (Vitality)
 * Charter P6: "Foundation vs Vitality Must Be Obvious"
 */
export function AchievementBadge({ achievementType, className, onClick }: AchievementBadgeProps) {
  if (!achievementType) return null;

  const isCircuit = achievementType === 'CIRCUIT';
  const Icon = isCircuit ? Zap : Shield;
  const label = isCircuit ? 'Circuit' : 'Core';

  const badgeClasses = cn(
    'inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-full',
    isCircuit
      ? 'bg-violet-500/10 text-violet-400'
      : 'bg-sky-500/10 text-sky-400',
    onClick && 'cursor-pointer hover:opacity-80 transition-opacity',
    className,
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={badgeClasses}>
        <Icon className="h-3 w-3" />
        {label}
      </button>
    );
  }

  return (
    <span className={badgeClasses}>
      <Icon className="h-3 w-3" />
      {label}
    </span>
  );
}
