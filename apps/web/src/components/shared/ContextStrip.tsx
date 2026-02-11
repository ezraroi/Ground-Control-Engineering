// apps/web/src/components/shared/ContextStrip.tsx
// Flight Mode Annunciator (FMA) — floating indicator of active Command Bar filters.
// Appears as a compact pill at bottom-center when the Command Bar scrolls out of view.

import { ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useViewState } from '@/hooks/useViewState';
import { usePillars, transformPillars, useFocusModes, useVocabulary } from '@/hooks/useConfig';

interface ActiveFilter {
  key: string;
  label: string;
}

interface ContextStripProps {
  /** Whether the FMA is visible (CommandBar scrolled away + filters active) */
  visible: boolean;
  /** Callback to scroll back to the Command Bar */
  onAdjust: () => void;
}

/**
 * Derives the list of active (non-default) filters from raw URL state.
 * Returns only filters that are explicitly set — no hardcoded defaults.
 */
function deriveActiveFilters(
  state: { pillar?: string; focus?: import('@ground-control/shared').FocusMode; segment?: string },
  pillarName: string | undefined,
  focusModeLabelLookup: Record<string, string>,
  segmentLabelLookup: Record<string, string>,
): ActiveFilter[] {
  const filters: ActiveFilter[] = [];

  if (state.pillar && pillarName) {
    filters.push({ key: 'pillar', label: pillarName });
  }

  if (state.focus && focusModeLabelLookup[state.focus]) {
    filters.push({ key: 'focus', label: focusModeLabelLookup[state.focus] });
  }

  if (state.segment && state.segment !== 'all' && segmentLabelLookup[state.segment]) {
    filters.push({ key: 'segment', label: segmentLabelLookup[state.segment] });
  }

  return filters;
}

/**
 * Context Strip (FMA) — Floating Flight Mode Annunciator
 *
 * A compact floating pill at the bottom-center of the viewport showing
 * which Command Bar filters are currently active. Read-only — indicators,
 * not controls. Click scrolls back to the Command Bar (MCP).
 *
 * Positioned like a cockpit HUD: always visible, out of the way of
 * primary instruments, distinct from the page chrome.
 */
export function ContextStrip({ visible, onAdjust }: ContextStripProps) {
  const { state } = useViewState();
  const { data: pillarsData } = usePillars();
  const pillars = pillarsData?.data ? transformPillars(pillarsData.data) : [];
  const { data: focusModes } = useFocusModes();
  const { data: vocabulary } = useVocabulary();

  const pillarName = state.pillar
    ? pillars.find(p => p.id === state.pillar)?.name
    : undefined;

  // Build lookup maps from backend data
  const focusModeLabelLookup: Record<string, string> = {};
  if (focusModes) {
    for (const fm of focusModes) {
      focusModeLabelLookup[fm.id] = fm.label;
    }
  }
  const segmentLabelLookup: Record<string, string> = {};
  if (vocabulary?.readinessStates) {
    for (const entry of vocabulary.readinessStates) {
      segmentLabelLookup[entry.id] = entry.label;
    }
  }

  const filters = deriveActiveFilters(state, pillarName, focusModeLabelLookup, segmentLabelLookup);

  // Nothing to annunciate
  if (filters.length === 0) return null;

  return (
    <div
      className={cn(
        'fixed bottom-6 left-1/2 -translate-x-1/2 z-50',
        'rounded-full border border-border/60 bg-card/80 backdrop-blur-md shadow-lg',
        'transition-all duration-300 ease-out',
        visible
          ? 'translate-y-0 opacity-100'
          : 'translate-y-4 opacity-0 pointer-events-none'
      )}
    >
      <button
        type="button"
        onClick={onAdjust}
        className={cn(
          'flex items-center gap-2 px-4 py-2',
          'hover:bg-card/90 rounded-full transition-colors cursor-pointer'
        )}
      >
        {/* Active filter chips */}
        <span className="text-primary text-xs">◆</span>
        {filters.map((filter, idx) => (
          <span key={filter.key} className="flex items-center gap-2 text-sm">
            {idx > 0 && <span className="text-muted-foreground/40">·</span>}
            <span className="text-foreground/90 font-medium">{filter.label}</span>
          </span>
        ))}

        {/* Scroll-to-adjust hint */}
        <span className="ml-1 text-muted-foreground/50">
          <ChevronUp className="h-3.5 w-3.5" />
        </span>
      </button>
    </div>
  );
}
