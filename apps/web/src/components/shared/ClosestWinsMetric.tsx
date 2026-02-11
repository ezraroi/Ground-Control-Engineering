// apps/web/src/components/shared/ClosestWinsMetric.tsx
// Canonical visual identity for the "Closest Wins" coaching metric.
// Used at both org (Mission Map) and team (Squad Console) altitudes.
// One concept, one component, one look.

import { CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTooltip } from '@/components/ui/tooltip';

interface ClosestWinsMetricProps {
  count: number;
  label: string;
  shortDescription: string;
  description: string;
  onClick?: () => void;
}

/**
 * ClosestWinsMetric — shared metric display for "services 1 step from FLIGHT_READY."
 *
 * All text comes from backend coachingLabels. Icon and color are fixed to
 * CheckCircle2 + --gc-flight-ready — the canonical closest-wins visual identity.
 */
export function ClosestWinsMetric({
  count,
  label,
  shortDescription,
  description,
  onClick,
}: ClosestWinsMetricProps) {
  return (
    <div
      className={cn('flex flex-col', onClick && 'cursor-pointer hover:opacity-80 transition-opacity')}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      <div className="flex items-center gap-2 mb-1">
        <CheckCircle2 className="h-5 w-5 text-[hsl(var(--gc-flight-ready))]" />
        <span className="text-sm text-muted-foreground">{label}</span>
        <InfoTooltip content={description} />
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-bold tabular-nums text-[hsl(var(--gc-flight-ready))]">
          {count}
        </span>
        <span className="text-sm text-muted-foreground">{shortDescription}</span>
      </div>
    </div>
  );
}
