// apps/web/src/components/shared/CommandBar.tsx
// V3.1 Command Bar - Global/Team/Service level controls
// 
// V3.1 Change: Vitality toggle is removed for service variant (Flight Deck)
// Per spec: "No Vitality toggle exists anywhere" in Flight Deck - vitality is always visible

import { Columns3, Focus, Clock, Sparkles, Layers, BookOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTooltip } from '@/components/ui/tooltip';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useViewState,
  TIMEFRAMES,
  TIMEFRAME_LABELS,
  SEGMENTS,
  type Timeframe,
  type Segment,
} from '@/hooks/useViewState';
import type { FocusMode } from '@ground-control/shared';
import { usePillars, transformPillars, useFocusModes, useVocabulary } from '@/hooks/useConfig';
import { useManualDiscovery } from '@/hooks/useManualDiscovery';

/** Sentinel value for "no selection" options (Radix Select does not support empty string values) */
const NONE_VALUE = '__none__';

interface CommandBarProps {
  /** View variant for styling */
  variant?: 'global' | 'team' | 'service';
  /** Show pillar filter */
  showPillarFilter?: boolean;
  /** Show focus mode selector */
  showFocusMode?: boolean;
  /** Show timeframe selector */
  showTimeframe?: boolean;
  /** Show vitality toggle (ignored for service variant - V3.1 spec) */
  showVitality?: boolean;
  /** 
   * Vitality toggle value from parent view (with view-specific defaults applied).
   * When provided, overrides the value from useViewState hook.
   * This ensures view-owned defaults are respected.
   */
  vitalityValue?: boolean;
  /** Show segment filter (team view) */
  showSegmentFilter?: boolean;
  /** Additional className */
  className?: string;
  /** Optional right slot for view-specific actions */
  rightSlot?: React.ReactNode;
}

/**
 * Command Bar component
 * Provides filtering and view controls across all V3.1 views
 */
export function CommandBar({
  variant = 'global',
  showPillarFilter = true,
  showFocusMode = true,
  showTimeframe = true,
  showVitality = true,
  vitalityValue,
  showSegmentFilter = false,
  className,
  rightSlot,
}: CommandBarProps) {
  const {
    setState,
    pillar,
    focus,
    timeframe,
    showVitality: vitalityFromHook,
    segment,
    openManual,
  } = useViewState();
  
  // Use parent-provided value (with view-specific defaults) if available, otherwise fall back to hook
  const vitalityOn = vitalityValue ?? vitalityFromHook;
  
  const { data: pillarsData } = usePillars();
  const pillars = pillarsData?.data ? transformPillars(pillarsData.data) : [];
  const { data: focusModes } = useFocusModes();
  const { data: vocabulary } = useVocabulary();
  const { isUndiscovered } = useManualDiscovery();

  // Build segment labels from vocabulary (readiness states) + "All Services"
  const segmentLabels: Record<string, string> = { all: 'All Services' };
  if (vocabulary?.readinessStates) {
    for (const entry of vocabulary.readinessStates) {
      segmentLabels[entry.id] = entry.label;
    }
  }

  // V3.1: Vitality toggle is hidden for service variant (Flight Deck)
  // Per spec: "No Vitality toggle exists anywhere" - vitality is always visible in Flight Deck
  const isServiceVariant = variant === 'service';
  const shouldShowVitality = showVitality && !isServiceVariant;

  return (
    <div
      className={cn(
        'flex items-center gap-4 px-4 py-3 border-b border-border bg-card/50 backdrop-blur-xs',
        className
      )}
    >
      {/* Filters */}
      <div className="flex items-center gap-3">
        {showPillarFilter && (
          <Select
            value={pillar ?? NONE_VALUE}
            onValueChange={v => setState({ pillar: v === NONE_VALUE ? undefined : v })}
          >
            <SelectTrigger className="w-auto pl-8">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                <Columns3 className="h-4 w-4" />
              </span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE_VALUE}>All Pillars</SelectItem>
              {pillars.map(p => (
                <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {showFocusMode && focusModes && (
          <>
            <Select
              value={focus ?? NONE_VALUE}
              onValueChange={v => setState({ focus: v === NONE_VALUE ? undefined : (v as FocusMode) })}
            >
              <SelectTrigger className="w-auto pl-8">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                  <Focus className="h-4 w-4" />
                </span>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_VALUE}>No Focus</SelectItem>
                {focusModes.map(fm => (
                  <SelectItem key={fm.id} value={fm.id}>{fm.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {focus && (() => {
              const activeFm = focusModes.find(fm => fm.id === focus);
              return activeFm?.description ? (
                <InfoTooltip content={activeFm.description} />
              ) : null;
            })()}
          </>
        )}

        {showTimeframe && (
          <Select
            value={timeframe}
            onValueChange={v => setState({ timeframe: v as Timeframe })}
          >
            <SelectTrigger className="w-auto pl-8">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                <Clock className="h-4 w-4" />
              </span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIMEFRAMES.map(t => (
                <SelectItem key={t} value={t}>{TIMEFRAME_LABELS[t]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* Team-specific: Segment filter */}
        {showSegmentFilter && (
          <Select
            value={segment}
            onValueChange={v => setState({ segment: v as Segment })}
          >
            <SelectTrigger className="w-auto pl-8">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                <Layers className="h-4 w-4" />
              </span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SEGMENTS.map(s => (
                <SelectItem key={s} value={s}>{segmentLabels[s] ?? s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Center spacer */}
      <div className="flex-1" />

      {/* Right section: Toggles & Actions */}
      <div className="flex items-center gap-3">
        {shouldShowVitality && (
          <ToggleButton
            icon={<Sparkles className="h-4 w-4" />}
            label="Show Vitality"
            active={vitalityOn}
            onClick={() => setState({ showVitality: !vitalityOn })}
          />
        )}

        {/* Flight Manual entry point — context-aware: uses active pillar filter or first pillar */}
        <button
          type="button"
          onClick={() => {
            const targetPillar = pillar || pillars[0]?.id;
            if (targetPillar) {
              openManual(`pillar:${targetPillar}`);
            }
          }}
          className={cn(
            'flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium',
            'border border-border bg-secondary/50 text-muted-foreground',
            'hover:bg-secondary/80 transition-colors',
            isUndiscovered && 'manual-glow',
          )}
          aria-label="Open Flight Manual"
        >
          <BookOpen className="h-4 w-4" />
          <span className="hidden sm:inline">Manual</span>
        </button>

        {rightSlot}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────

interface ToggleButtonProps {
  icon?: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}

function ToggleButton({ icon, label, active, onClick }: ToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium',
        'border transition-colors',
        active
          ? 'bg-primary/20 border-primary text-primary'
          : 'bg-secondary/50 border-border text-muted-foreground hover:bg-secondary/80'
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

export default CommandBar;
