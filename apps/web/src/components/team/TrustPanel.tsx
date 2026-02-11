// apps/web/src/components/team/TrustPanel.tsx
// V2 Squad Console - Trust Panel with cultural messaging

import { useState } from 'react';
import { Heart, Eye, FileCheck, Target, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';

interface TrustPanelProps {
  /** Start collapsed */
  defaultCollapsed?: boolean;
  /** Additional className */
  className?: string;
}

/**
 * TrustPanel component
 * Cultural guardrail messaging - reinforces Ground Control's purpose and values
 * Collapsible but defaults to open
 */
export function TrustPanel({ defaultCollapsed = false, className }: TrustPanelProps) {
  const [isCollapsed, setIsCollapsed] = useState(defaultCollapsed);

  return (
    <aside className={cn('bg-card rounded-lg border border-border', className)}>
      {/* Header - always visible, clickable to toggle */}
      <button
        type="button"
        onClick={() => setIsCollapsed(!isCollapsed)}
        className="flex items-center gap-2 w-full p-4 text-left hover:bg-secondary/30 transition-colors rounded-t-lg"
      >
        <Heart className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold tracking-tight flex-1">Why Ground Control exists</h3>
        {isCollapsed ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronUp className="h-4 w-4 text-muted-foreground" />
        )}
      </button>

      {/* Collapsible content */}
      {!isCollapsed && (
        <div className="px-4 pb-4">
          {/* Trust points */}
          <ul className="space-y-4 text-sm">
            <li className="flex gap-3">
              <div className="mt-0.5 shrink-0">
                <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center">
                  <Target className="h-3.5 w-3.5 text-primary" />
                </div>
              </div>
              <div>
                <p className="text-foreground font-medium">Coaching, not a scoreboard</p>
                <p className="text-muted-foreground text-xs mt-0.5">
                  Ground Control shows where to focus next—not who to blame.
                </p>
              </div>
            </li>

            <li className="flex gap-3">
              <div className="mt-0.5 shrink-0">
                <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center">
                  <Eye className="h-3.5 w-3.5 text-primary" />
                </div>
              </div>
              <div>
                <p className="text-foreground font-medium">Signals matter</p>
                <p className="text-muted-foreground text-xs mt-0.5">
                  Telemetry enables accurate recommendations. Missing data isn’t failure—it’s a gap we can close.
                </p>
              </div>
            </li>

            <li className="flex gap-3">
              <div className="mt-0.5 shrink-0">
                <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center">
                  <FileCheck className="h-3.5 w-3.5 text-primary" />
                </div>
              </div>
              <div>
                <p className="text-foreground font-medium">Evidence-backed</p>
                <p className="text-muted-foreground text-xs mt-0.5">
                Every status is verifiable. Open any item to see the evidence.
                </p>
              </div>
            </li>
          </ul>

          {/* Call to action */}
          <div className="mt-6 pt-4 border-t border-border">
            <p className="text-xs text-muted-foreground italic">
              "Pick one closest win for this week."
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}

export default TrustPanel;
