// apps/web/src/components/service/AtBaselineCompact.tsx
// Compact inline summary of met protocols — shows when filter is "Below Baseline"

import { CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ProtocolSummary } from '@/hooks/useServices';

interface AtBaselineCompactProps {
  /** Met protocols to display in compact form */
  protocols: ProtocolSummary[];
  /** Click on individual protocol name → opens drawer */
  onProtocolClick: (protocolId: string) => void;
  /** "Show all" link → switches filter to "At Baseline" */
  onShowAll: () => void;
  className?: string;
}

/**
 * AtBaselineCompact — compact wrapping chip list of met protocols
 *
 * Renders only when filter = "Below Baseline" and there are met protocols.
 * Each protocol name is clickable (opens drawer).
 * "Show all" switches filter to "At Baseline".
 */
export function AtBaselineCompact({
  protocols,
  onProtocolClick,
  onShowAll,
  className,
}: AtBaselineCompactProps) {
  if (protocols.length === 0) {
    return null;
  }

  return (
    <div className={cn('pt-6 mt-2', className)}>
      {/* Section header */}
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
          At Baseline ({protocols.length})
        </h4>
        <button
          type="button"
          onClick={onShowAll}
          className="text-xs text-primary hover:underline transition-colors"
        >
          Show all
        </button>
      </div>

      {/* Compact wrapping inline list */}
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
        {protocols.map((protocol, idx) => (
          <span key={protocol.protocolId} className="inline-flex items-center">
            <button
              type="button"
              onClick={() => onProtocolClick(protocol.protocolId)}
              className={cn(
                'inline-flex items-center gap-1 text-sm',
                'text-muted-foreground hover:text-foreground transition-colors',
                'cursor-pointer',
              )}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[hsl(var(--gc-flight-ready))] shrink-0" />
              {protocol.name}
            </button>
            {idx < protocols.length - 1 && (
              <span className="text-muted-foreground/50 mx-1">·</span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

export default AtBaselineCompact;
