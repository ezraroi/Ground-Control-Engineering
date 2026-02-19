// apps/web/src/components/shared/ManualEntryLink.tsx
// Contextual entry point to the Flight Manual overlay.
// Two variants: 'inline' wraps children text, 'icon' renders a standalone BookOpen icon.
// This is the ONLY component that bridges product surfaces to the Flight Manual.

import { BookOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useFlightManual, type ManualTarget } from '@/hooks/useFlightManual';

interface ManualEntryLinkProps {
  /** Target to open in Flight Manual (e.g., { type: 'pillar', id: 'production_health' }) */
  target: ManualTarget;
  /** Optional tab override (e.g., 'legend' for vocabulary reference) */
  tab?: 'standard' | 'legend';
  /** 'inline' wraps children text; 'icon' renders a standalone BookOpen button */
  variant?: 'inline' | 'icon';
  className?: string;
  children?: React.ReactNode;
}

/**
 * ManualEntryLink — contextual entry point to the Flight Manual.
 *
 * - `inline`: Renders children as a clickable button with subtle hover underline
 *   and a BookOpen micro-icon that appears on hover. Use where the text is currently
 *   plain (pillar names, rulepack names in drawers).
 * - `icon`: Renders a small standalone BookOpen icon-button with tooltip. Use where
 *   the text already has a click handler (ProtocolList cards, drawer accordions).
 */
export function ManualEntryLink({
  target,
  tab,
  variant = 'inline',
  className,
  children,
}: ManualEntryLinkProps) {
  const { openManual } = useFlightManual();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    openManual(target, tab);
  };

  if (variant === 'icon') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={handleClick}
            className={cn(
              'inline-flex items-center justify-center p-0.5 rounded',
              'text-muted-foreground/50 hover:text-foreground transition-colors',
              className,
            )}
            aria-label="View in Flight Manual"
          >
            <BookOpen className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>View in Flight Manual</TooltipContent>
      </Tooltip>
    );
  }

  // inline variant
  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'inline-flex items-center gap-1 group/manual',
        'hover:underline decoration-muted-foreground/40 underline-offset-2',
        'transition-colors',
        className,
      )}
    >
      {children}
      <BookOpen className="h-3 w-3 text-muted-foreground/40 opacity-0 group-hover/manual:opacity-100 transition-opacity shrink-0" />
    </button>
  );
}
