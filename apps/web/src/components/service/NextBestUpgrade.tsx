// apps/web/src/components/service/NextBestUpgrade.tsx
// Flight Deck — Primary Action Card
// Renders the top recommendation. When the type is UNBLOCK_TELEMETRY and
// telemetrySignals are provided, renders a dedicated per-signal layout.
// All other types render the generic Why/How template.

import { useState } from 'react';
import { 
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ExternalLink,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTooltip } from '@/components/ui/tooltip';
import type { NextBestUpgrade as NextBestUpgradeType, UpgradeType } from '@/hooks/useServices';
import type { TelemetrySignalDetail } from '@ground-control/shared';
import { SpotlightBadge } from '@/components/shared/SpotlightBadge';
import { AchievementBadge } from '@/components/shared/AchievementBadge';
import { IMPACT_CONFIG, EFFORT_CONFIG } from '@/lib/impact-effort';
import { RECOMMENDATION_TYPE_CONFIG } from '@/lib/recommendation-visuals';
import { useVocabulary } from '@/hooks/useConfig';
import { useFlightManual } from '@/hooks/useFlightManual';

interface NextBestUpgradeProps {
  /** Upgrade data */
  upgrade: NextBestUpgradeType;
  /** Rich per-signal telemetry details (rendered when type is UNBLOCK_TELEMETRY) */
  telemetrySignals?: TelemetrySignalDetail[];
  /** Open evidence drawer */
  onOpenEvidence?: (ruleId?: string) => void;
  /** Open remediation guide */
  onOpenRemediation?: () => void;
  /** Open alternative upgrade drawer */
  onOpenAlternative?: (type: UpgradeType, recommendationKey: string) => void;
  /** Additional className */
  className?: string;
}

/**
 * NextBestUpgrade component
 * Primary action card — the most important upgrade to do next.
 * UNBLOCK_TELEMETRY renders a dedicated per-signal layout;
 * all other types render the generic Why/How template.
 */
export function NextBestUpgrade({
  upgrade,
  telemetrySignals,
  onOpenEvidence,
  onOpenRemediation,
  onOpenAlternative,
  className,
}: NextBestUpgradeProps) {
  const [showAlternatives, setShowAlternatives] = useState(false);
  const { openManual } = useFlightManual();
  const { data: vocabulary } = useVocabulary();
  const evalCoverageTopic = vocabulary?.coachingTopics?.find(t => t.id === 'evaluationCoverage');

  const typeConfig = RECOMMENDATION_TYPE_CONFIG[upgrade.type];
  const TypeIcon = typeConfig.icon;
  const impactStyle = upgrade.impact ? IMPACT_CONFIG[upgrade.impact] : undefined;
  const effortInfo = upgrade.effort ? EFFORT_CONFIG[upgrade.effort] : undefined;

  const isTelemetryVariant =
    upgrade.type === 'UNBLOCK_TELEMETRY' &&
    telemetrySignals !== undefined &&
    telemetrySignals.length > 0;

  // For the telemetry variant, all signals are already in the card body —
  // filter out UNBLOCK_TELEMETRY alternatives (they'd be redundant).
  // Non-telemetry alternatives (e.g. REACH_BASELINE) still show if present.
  const visibleAlternatives = isTelemetryVariant
    ? upgrade.alternatives?.filter(alt => alt.type !== 'UNBLOCK_TELEMETRY')
    : upgrade.alternatives;

  return (
    <div className={cn('p-6 bg-card rounded-lg border border-border', className)}>
      {/* Header: Category + Title + Spotlight */}
      <div className="flex items-start justify-between mb-4">
        <div className="flex-1">
          {/* Type badge + Spotlight badge */}
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <div className={cn('flex items-center gap-1.5 text-xs', typeConfig.textColor)}>
              <TypeIcon className="h-3.5 w-3.5" />
              <span>{upgrade.typeLabel}</span>
              {upgrade.typeDescription && (
                <InfoTooltip content={upgrade.typeDescription} />
              )}
            </div>
            {upgrade.spotlight && (
              <SpotlightBadge title={upgrade.spotlight.title} />
            )}
          </div>
          {/* Title */}
          <h2 className="text-lg font-semibold tracking-tight">{upgrade.title}</h2>
        </div>
        {/* Impact + Effort badges */}
        <div className="flex items-center gap-2">
          {impactStyle && (
            <span className={cn('px-2 py-0.5 rounded text-xs font-medium', impactStyle.colorClass)}>
              {impactStyle.label}
            </span>
          )}
          {effortInfo && (
            <span className={cn('px-2 py-0.5 rounded text-xs font-medium', effortInfo.colorClass)}>
              {effortInfo.label}
            </span>
          )}
        </div>
      </div>

      {/* Body: Telemetry variant or generic Why/How */}
      {isTelemetryVariant ? (
        <TelemetryBody signals={telemetrySignals} />
      ) : (
        <GenericBody implication={upgrade.implication} remediation={upgrade.remediation} />
      )}

      {/* Evidence confidence */}
      <div className="flex items-center gap-4 text-xs text-muted-foreground mb-5 pb-5 border-b border-border">
        <span>{evalCoverageTopic?.label ?? 'Coverage'}: {upgrade.evidence.evaluatedCoveragePct}%</span>
        <span className="text-muted-foreground/40">·</span>
        <span>Updated: {formatLastEval(upgrade.evidence.lastEvalTs)}</span>
      </div>

      {/* CTAs */}
      <div className="flex items-center gap-3">
        {/* "Open fix steps" is hidden for telemetry variant — howToConnect is already inline per-signal */}
        {!isTelemetryVariant && (
          <button
            type="button"
            onClick={onOpenRemediation}
            className={cn(
              'flex items-center gap-2 px-4 py-2 rounded-md',
              'bg-primary text-primary-foreground',
              'text-sm font-medium',
              'hover:bg-primary/90 transition-colors'
            )}
          >
            Open fix steps
            <ArrowRight className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenEvidence?.(upgrade.ruleId)}
          className={cn(
            'flex items-center gap-2 px-4 py-2 rounded-md',
            'bg-secondary text-foreground',
            'text-sm font-medium',
            'hover:bg-secondary/80 transition-colors'
          )}
        >
          View Evidence
        </button>

        {upgrade.remediationUrl && (
          <a
            href={upgrade.remediationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'flex items-center gap-1.5 px-3 py-2 rounded-md',
              'text-sm text-muted-foreground',
              'hover:text-foreground transition-colors'
            )}
          >
            Open docs
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}

        {visibleAlternatives && visibleAlternatives.length > 0 && (
          <button
            type="button"
            onClick={() => setShowAlternatives(!showAlternatives)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-2 rounded-md ml-auto',
              'text-sm text-muted-foreground',
              'hover:text-foreground transition-colors'
            )}
          >
            {showAlternatives ? 'Hide' : 'View'} alternatives
            {showAlternatives ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Alternatives (expanded inline) */}
      {showAlternatives && visibleAlternatives && visibleAlternatives.length > 0 && (
        <div className="mt-5 pt-5 border-t border-border">
          <div className="text-xs text-muted-foreground mb-3">Other options</div>
          <div className="space-y-2">
            {visibleAlternatives.map((alt) => {
              const altVisuals = RECOMMENDATION_TYPE_CONFIG[alt.type];
              const AltIcon = altVisuals.icon;
              const altImpact = alt.impact ? IMPACT_CONFIG[alt.impact] : undefined;
              const altEffort = alt.effort ? EFFORT_CONFIG[alt.effort] : undefined;

              return (
                <div
                  key={alt.id}
                  onClick={() => onOpenAlternative?.(alt.type, alt.recommendationKey)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter') { onOpenAlternative?.(alt.type, alt.recommendationKey); } }}
                  className={cn(
                    'flex items-center justify-between p-3 rounded-md',
                    'bg-secondary/30 border border-border/50',
                    'hover:bg-secondary/50 transition-colors'
                  )}
                >
                  <div className="flex items-center gap-3">
                    <AltIcon className={cn('h-4 w-4', altVisuals.textColor)} />
                    <span className="text-sm font-medium">{alt.title}</span>
                    <AchievementBadge
                      achievementType={alt.achievementType}
                      onClick={() => openManual({ type: 'legend', id: 'vocabulary' }, 'legend')}
                    />
                    {alt.spotlight && (
                      <SpotlightBadge compact title={alt.spotlight.title} />
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {altImpact && (
                      <span className={cn('px-2 py-0.5 rounded text-xs', altImpact.colorClass)}>
                        {altImpact.label}
                      </span>
                    )}
                    {altEffort && (
                      <span className={cn('px-2 py-0.5 rounded text-xs', altEffort.colorClass)}>
                        {altEffort.label}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Subcomponents (file-local, not exported)
// ─────────────────────────────────────────────────────────────────

/** Generic body: Why it matters + How to do it */
function GenericBody({ implication, remediation }: { implication?: string; remediation?: string }) {
  return (
    <div className="space-y-3 mb-5">
      {implication && (
        <div>
          <div className="text-xs text-muted-foreground mb-1">Why it matters</div>
          <p className="text-sm text-foreground/90">{implication}</p>
        </div>
      )}
      {remediation && (
        <div>
          <div className="text-xs text-muted-foreground mb-1">How to do it</div>
          <p className="text-sm text-foreground/90">{remediation}</p>
        </div>
      )}
    </div>
  );
}

/** Telemetry body: per-signal expandable cards */
function TelemetryBody({ signals }: { signals: TelemetrySignalDetail[] }) {
  return (
    <div className="mb-5">
      <div className="text-xs text-muted-foreground mb-2">
        {signals.length} {signals.length === 1 ? 'signal source' : 'signal sources'} not connected
      </div>
      <div className="space-y-2">
        {signals.map((detail) => (
          <SignalCard key={detail.signal} detail={detail} />
        ))}
      </div>
    </div>
  );
}

/** Expandable row for a single missing signal */
function SignalCard({ detail }: { detail: TelemetrySignalDetail }) {
  const [expanded, setExpanded] = useState(false);
  const hasExpandableContent = detail.reason || detail.howToConnect;

  return (
    <div
      className={cn(
        'rounded-md border border-border/50',
        'bg-secondary/20',
        'transition-colors',
        hasExpandableContent && 'hover:bg-secondary/30',
      )}
    >
      <div
        className="flex items-center gap-3 px-3 py-2.5"
        onClick={hasExpandableContent ? () => setExpanded(!expanded) : undefined}
        role={hasExpandableContent ? 'button' : undefined}
        tabIndex={hasExpandableContent ? 0 : undefined}
        onKeyDown={hasExpandableContent ? (e) => { if (e.key === 'Enter') { setExpanded(!expanded); } } : undefined}
      >
        {hasExpandableContent ? (
          expanded
            ? <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
            : <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
        ) : (
          <AlertCircle className="h-4 w-4 text-[hsl(var(--gc-rec-telemetry))] shrink-0" />
        )}

        <span className="text-sm font-medium flex-1">{detail.label}</span>

        {detail.blockedProtocols.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {detail.blockedProtocols.length} {detail.blockedProtocols.length === 1 ? 'protocol' : 'protocols'} blocked
          </span>
        )}
      </div>

      {expanded && hasExpandableContent && (
        <div className="px-3 pb-3 space-y-2 border-t border-border/30">
          <div className="pt-2" />

          {detail.reason && (
            <div className="text-xs">
              <span className="text-muted-foreground">Reason: </span>
              <span className="text-foreground/80 font-mono">{detail.reason}</span>
            </div>
          )}

          {detail.howToConnect && (
            <div className="text-xs">
              <span className="text-muted-foreground">How to connect: </span>
              <span className="text-foreground/80">{detail.howToConnect}</span>
            </div>
          )}

          {detail.blockedProtocols.length > 0 && (
            <div className="text-xs">
              <span className="text-muted-foreground">Blocks: </span>
              <span className="text-foreground/80">
                {detail.blockedProtocols.map(p => p.name).join(', ')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Format an ISO timestamp as a relative time string */
function formatLastEval(isoDate: string): string {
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

export default NextBestUpgrade;
