// apps/web/src/components/service/cockpit/IdentityBar.tsx
// V3.1 Flight Deck - Identity Bar (service name, team, metadata, readiness)

import { ExternalLink, GitBranch, Users, Code } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTooltip } from '@/components/ui/tooltip';
import { READINESS_STATE_STYLE } from '@/lib/readiness-visuals';
import type { ServiceCockpit } from '@ground-control/shared';

interface IdentityBarProps {
  cockpit: ServiceCockpit;
  className?: string;
}

/**
 * Format last evaluated timestamp as relative time
 */
function formatLastEvaluated(isoDate: string): string {
  const date = new Date(isoDate);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return date.toLocaleDateString();
}

/**
 * IdentityBar - Service identity row for Cockpit Header
 * 
 * Layout:
 * Row 1: Service name
 * Row 2: Team · Repository ↗ · Stack    Readiness Badge · Coverage · Age
 */
export function IdentityBar({ cockpit, className }: IdentityBarProps) {
  const {
    serviceName,
    ownerTeamName,
    repoUrl,
    stack,
    readiness,
    coverage,
  } = cockpit;

  const readinessStyle = READINESS_STATE_STYLE[readiness.overall];

  return (
    <div className={cn('space-y-2', className)}>
      {/* Row 1: Service name */}
      <h1 className="text-2xl font-bold tracking-tight">{serviceName}</h1>
      
      {/* Row 2: Metadata + Status */}
      <div className="flex items-center justify-between gap-8">
        {/* Left: Team, repo, stack */}
        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          {ownerTeamName && (
            <div className="flex items-center gap-1.5">
              <Users className="h-4 w-4" />
              <span>{ownerTeamName}</span>
            </div>
          )}
          {repoUrl && (
            <a
              href={repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <GitBranch className="h-4 w-4" />
              <span>Repository</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {stack && (
            <div className="flex items-center gap-1.5">
              <Code className="h-4 w-4" />
              <span>{stack}</span>
            </div>
          )}
        </div>

        {/* Right: Readiness badge, coverage, age */}
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={cn(
                'inline-flex items-center px-3 py-1.5 rounded-full text-sm font-semibold',
                readinessStyle.bgClass,
                readinessStyle.colorClass
              )}
            >
              {readiness.overallLabel}
            </span>
            {readiness.overallDescription && (
              <InfoTooltip content={readiness.overallDescription} />
            )}
          </span>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>{coverage.evaluatedPct}% {coverage.label.toLowerCase()}</span>
            <InfoTooltip content={coverage.description} />
            <span className="text-muted-foreground/60">·</span>
            <span>Updated: {formatLastEvaluated(coverage.lastEvaluatedAt)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default IdentityBar;
