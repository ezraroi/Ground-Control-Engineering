// apps/web/src/components/shared/ViewShell.tsx
// Shared layout wrapper for all Ground Control views.
//
// Composes the Command Bar (MCP) + Context Strip (FMA) pattern in one place,
// eliminating layout duplication across Mission Map, Squad Console, and Flight Deck.

import { useRef, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { useCommandBarVisibility } from '@/hooks/useCommandBarVisibility';
import { useViewState } from '@/hooks/useViewState';
import { CommandBar } from './CommandBar';
import { ContextStrip } from './ContextStrip';
import { ManualOverlay } from '../manual/ManualOverlay';

interface ViewShellProps {
  /** Command Bar variant — determines which controls are shown */
  variant: 'global' | 'team' | 'service';
  /**
   * Vitality toggle value from the parent view (with view-specific defaults).
   * Passed through to CommandBar.
   */
  vitalityValue?: boolean;
  /** Optional header slot rendered above the Command Bar (e.g., Squad Console breadcrumb) */
  header?: React.ReactNode;
  /** Additional className for the outer wrapper */
  className?: string;
  children: React.ReactNode;
}

/**
 * ViewShell — the cockpit frame for every Ground Control view.
 *
 * Responsibilities:
 * - Renders the full-height flex column wrapper
 * - Renders the optional header slot
 * - Renders the Command Bar (MCP) with an IntersectionObserver ref
 * - Renders the Context Strip (FMA) that appears when the Command Bar scrolls away
 * - Passes children through unchanged (views own their own content layout)
 */
export function ViewShell({
  variant,
  vitalityValue,
  header,
  className,
  children,
}: ViewShellProps) {
  const commandBarRef = useRef<HTMLDivElement>(null);
  const isCommandBarVisible = useCommandBarVisibility(commandBarRef);
  const { isManualOpen } = useViewState();

  const handleAdjust = useCallback(() => {
    commandBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <div className={cn('flex flex-col min-h-screen', className)}>
      {header}

      <div ref={commandBarRef}>
        <CommandBar variant={variant} vitalityValue={vitalityValue} />
      </div>

      {children}

      {/* FMA: floating pill, fixed-positioned — rendered last so it layers above content */}
      <ContextStrip
        visible={!isCommandBarVisible}
        onAdjust={handleAdjust}
      />

      {/* Flight Manual: centered HUD overlay, renders when manual URL param is present */}
      {isManualOpen && <ManualOverlay />}
    </div>
  );
}
