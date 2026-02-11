// apps/web/src/components/shared/SpotlightCard.tsx
// Dedicated spotlight card for Mission Map — coaching surface, not a fake recommendation
//
// Follows Judgement → Evidence → Next Action:
// - Header: SpotlightBadge + title
// - Why: description/why text (coaching-oriented)
// - Start Here: top upgrade action with impact/effort badges
// - Scope line: services · teams · closest wins
// - Matched Protocols: protocol name chips
// - CTA: Open Focus Area → SpotlightBrief drawer

import { ArrowRight, Lightbulb, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EFFORT_CONFIG, IMPACT_CONFIG } from '@/lib/impact-effort';
import type { SpotlightCardSummary } from '@/lib/api';
import { SpotlightBadge } from './SpotlightBadge';

interface SpotlightCardProps {
  spotlight: SpotlightCardSummary;
  onOpenFocusArea: () => void;
  className?: string;
}

/**
 * SpotlightCard — renders enriched spotlight data as a coaching card
 *
 * All content comes from the backend. No defaults, no fallbacks.
 * When startHere is null the "Next" section simply does not render.
 */
export function SpotlightCard({ spotlight, onOpenFocusArea, className }: SpotlightCardProps) {
  const { scope, startHere, matchedProtocols } = spotlight;
  const whyText = spotlight.why ?? spotlight.description;

  return (
    <div
      className={cn(
        'rounded-lg border-2 shadow-xs flex flex-col',
        'border-amber-500/50 bg-amber-500/5',
        className,
      )}
    >
      {/* Header */}
      <div className="p-4 pb-3">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <SpotlightBadge title={spotlight.title} />
            </div>
            <h3 className="font-semibold text-foreground">
              {spotlight.title}
            </h3>
          </div>
        </div>
      </div>

      {/* Coaching Payload */}
      <div className="px-4 pb-4 flex-1 flex flex-col">
        <div className="flex-1 space-y-3">
          {/* Why (Judgement) */}
          <div className="flex gap-2">
            <Lightbulb className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
            <p className="text-sm text-foreground/80">
              <span className="font-medium text-foreground">Why: </span>
              {whyText}
            </p>
          </div>

          {/* Start Here (Next Action) — only rendered when startHere exists */}
          {startHere && (
            <div className="flex gap-2">
              <ArrowRight className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <div className="text-sm text-foreground/80">
                <span className="font-medium text-foreground">Next: </span>
                {startHere.action}
                {/* Impact / Effort badges */}
                {(startHere.impact || startHere.effort) && (
                  <span className="inline-flex gap-1.5 ml-2">
                    {startHere.impact && (
                      <span className={cn('text-xs px-1.5 py-0.5 rounded', IMPACT_CONFIG[startHere.impact].colorClass)}>
                        {IMPACT_CONFIG[startHere.impact].label}
                      </span>
                    )}
                    {startHere.effort && (
                      <span className={cn('text-xs px-1.5 py-0.5 rounded', EFFORT_CONFIG[startHere.effort].colorClass)}>
                        {EFFORT_CONFIG[startHere.effort].label}
                      </span>
                    )}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Scope line */}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Users className="h-3.5 w-3.5" />
            <span>{scope.servicesAffected} services</span>
            <span className="text-border">·</span>
            <span>{scope.teamsAffected} teams</span>
            {scope.closestWinsCount > 0 && (
              <>
                <span className="text-border">·</span>
                <span className="text-[hsl(var(--gc-flight-ready))] font-medium">
                  {scope.closestWinsCount} closest win{scope.closestWinsCount !== 1 ? 's' : ''}
                </span>
              </>
            )}
          </div>

          {/* Matched Protocols (chips) */}
          {matchedProtocols.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {matchedProtocols.map((protocol) => (
                <span
                  key={protocol.id}
                  className="px-2 py-0.5 text-xs rounded bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20"
                >
                  {protocol.name}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* CTA — pinned to bottom */}
        <div className="flex items-center gap-2 pt-3 mt-auto">
          <button
            type="button"
            onClick={onOpenFocusArea}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md transition-colors bg-amber-500 text-white hover:bg-amber-600"
          >
            <Users className="h-3.5 w-3.5" />
            Open Focus Area
          </button>
        </div>
      </div>
    </div>
  );
}
