// apps/web/src/components/service/cockpit/PillarReadinessStrip.tsx
// Compact per-pillar readiness indicator strip for the Flight Deck cockpit.
// Mirrors the Momentum trailing indicator visual pattern (bg-secondary/20 rounded-md).

import { cn } from '@/lib/utils';
import { READINESS_STATE_STYLE } from '@/lib/readiness-visuals';
import { usePillars, transformPillars } from '@/hooks/useConfig';
import { useVocabulary } from '@/hooks/useConfig';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import type { ReadinessState } from '@ground-control/shared';

interface PillarReadinessStripProps {
  /** Per-pillar readiness from cockpit.readiness.byPillar */
  byPillar: Record<string, ReadinessState>;
  className?: string;
}

/**
 * PillarReadinessStrip — shows per-pillar readiness state in a compact row.
 * Pillar order follows YAML position (display contract from transformPillars).
 * Readiness labels come from vocabulary (no hardcoded text).
 */
export function PillarReadinessStrip({ byPillar, className }: PillarReadinessStripProps) {
  const { data: pillarsData } = usePillars();
  const { data: vocabulary } = useVocabulary();

  // Pillar order from config (YAML position is the display contract)
  const pillars = pillarsData?.data ? transformPillars(pillarsData.data) : [];

  // Build readiness label lookup from vocabulary
  const readinessLabelLookup = new Map<string, string>();
  if (vocabulary?.readinessStates) {
    for (const entry of vocabulary.readinessStates) {
      readinessLabelLookup.set(entry.id, entry.label);
    }
  }

  // Nothing to render until config is loaded
  if (pillars.length === 0) return null;

  return (
    <div className={cn('flex items-center gap-6 px-4 py-2.5 bg-secondary/20 rounded-md mt-4', className)}>
      {pillars.map(pillar => {
        const state = byPillar[pillar.id];
        if (!state) return null;

        const style = READINESS_STATE_STYLE[state];
        const stateLabel = readinessLabelLookup.get(state);

        return (
          <div key={pillar.id} className="flex items-center gap-2">
            <span className={cn('w-2 h-2 rounded-full shrink-0', style.dotClass)} />
            <ManualEntryLink target={{ type: 'pillar', id: pillar.id }} className="text-sm text-muted-foreground">
              {pillar.name}
            </ManualEntryLink>
            {stateLabel && (
              <span className={cn('text-xs font-medium', style.colorClass)}>
                {stateLabel}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
