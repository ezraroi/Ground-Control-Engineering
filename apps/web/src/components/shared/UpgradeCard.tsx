// apps/web/src/components/shared/UpgradeCard.tsx
// V7 Upgrade Card - Elevated cards for upgrade recommendations
// V7 changes: Added upgradeTitle subtitle for specificity, renamed from CampaignCard
// V6 changes: CTA is always "See affected services" for all cards; spotlight badge is visual only
// Cultural focus: Why (implication) + How (action) + Closest Wins

import { 
  ArrowRight,
  Lightbulb,
  CheckCircle2,
  Target,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTooltip } from '@/components/ui/tooltip';
import type { UpgradeRecommendation } from '@ground-control/shared';
import type { OrgDeckCard } from '@/lib/api';
import { EFFORT_CONFIG, IMPACT_CONFIG } from '@/lib/impact-effort';
import { RECOMMENDATION_TYPE_CONFIG } from '@/lib/recommendation-visuals';
import { useViewState } from '@/hooks/useViewState';
import { ManualEntryLink } from './ManualEntryLink';
import { useVocabulary, usePillarLookup } from '@/hooks/useConfig';
import { SpotlightBadge } from './SpotlightBadge';
import { SpotlightCard } from './SpotlightCard';
import { FormattedText } from '@/components/ui/formatted-text';

// Extended recommendation with coaching payload + additional meta
interface UpgradeRecommendationWithMeta extends UpgradeRecommendation {
  /** Number of services 1 step from completing this upgrade */
  closestWinsCount?: number;
}

interface UpgradeCardProps {
  /** Upgrade recommendation data with coaching payload */
  recommendation: UpgradeRecommendationWithMeta;
  /** Variant: 'campaign' for main view, 'upgrade' for service view */
  variant?: 'campaign' | 'upgrade';
  /** Additional className */
  className?: string;
  /** 
   * Primary CTA label - defaults to "See affected services"
   * Override only for custom use cases (e.g., service view)
   */
  primaryCtaLabel?: string;
  /** Click handler for primary CTA (overrides default Upgrade Brief drawer behavior) */
  onOpenUpgrade?: () => void;
}


/**
 * Upgrade Card component
 * Shows: Title, Subtitle (upgradeTitle), Why (implication), Next Action, Closest Wins, CTAs
 * V8: Added text truncation with "Read More" + flexbox CTA alignment to bottom
 * V7: Added upgradeTitle subtitle for specificity (clamped to 1 line)
 * V6: CTA is always "See affected services" - opens Upgrade Brief drawer
 * Designed to operationalize "permission to care"
 */
export function UpgradeCard({
  recommendation,
  variant: _variant = 'campaign',
  className,
  primaryCtaLabel,
  onOpenUpgrade,
}: UpgradeCardProps) {
  const { openDrawer } = useViewState();
  const { data: vocabulary } = useVocabulary();
  const pillarLookup = usePillarLookup();
  const closestWinsTopic = vocabulary?.coachingTopics?.find(t => t.id === 'closestWins');

  const typeConfig = RECOMMENDATION_TYPE_CONFIG[recommendation.type];
  const pillarName = recommendation.pillarId
    ? pillarLookup.get(recommendation.pillarId)
    : undefined;
  const Icon = typeConfig.icon;

  // V6: CTA is always "See affected services" for upgrade cards
  // Spotlight badge is shown separately; dedicated SpotlightFocusCard handles "View Focus Area"
  const resolvedCtaLabel = primaryCtaLabel ?? 'See affected services';

  // V8: Check if text needs truncation (simple length check for "Read More" link)
  const implicationNeedsTruncation = (recommendation.implication?.length ?? 0) > 180;
  const actionNeedsTruncation = (recommendation.action?.length ?? 0) > 180;

  // V6: Handle primary CTA click - opens Upgrade Brief drawer
  // V8: Include type in drawer URL for new key format
  const handlePrimaryClick = () => {
    if (onOpenUpgrade) {
      // Parent provided handler override
      onOpenUpgrade();
    } else if (recommendation.recommendationKey) {
      // Default: Open Upgrade Brief drawer with type
      openDrawer(`brief:upgrade:${recommendation.type}:${recommendation.recommendationKey}`);
    } else if (recommendation.rulepackId) {
      // Open telemetry drawer for protocol
      openDrawer(`telemetry:protocol:${recommendation.rulepackId}`);
    }
  };

  return (
    <div
      className={cn(
        'rounded-lg border-2 shadow-xs flex flex-col',
        typeConfig.borderColor, typeConfig.bgColor,
        className
      )}
    >
      {/* Header */}
      <div className="p-4 pb-3">
        <div className="flex items-start gap-3">
          <div className={cn('p-2 rounded-md bg-card/50', typeConfig.textColor)}>
            <Icon className="h-5 w-5" />
          </div>
          
          <div className="flex-1 min-w-0">
            {/* Type + Impact/Effort badges + Spotlight badge */}
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className={cn('text-xs font-medium inline-flex items-center gap-1', typeConfig.textColor)}>
                {recommendation.typeLabel}
                {recommendation.typeDescription && (
                  <InfoTooltip content={recommendation.typeDescription} />
                )}
              </span>
              {pillarName && recommendation.pillarId && (
                <ManualEntryLink
                  target={{ type: 'pillar', id: recommendation.pillarId }}
                  className="text-xs px-1.5 py-0.5 rounded bg-secondary text-muted-foreground"
                >
                  {pillarName}
                </ManualEntryLink>
              )}
              {recommendation.impact && (
                <span className={cn('text-xs px-1.5 py-0.5 rounded', IMPACT_CONFIG[recommendation.impact].colorClass)}>
                  {IMPACT_CONFIG[recommendation.impact].label}
                </span>
              )}
              {recommendation.effort && (
                <span className={cn('text-xs px-1.5 py-0.5 rounded', EFFORT_CONFIG[recommendation.effort].colorClass)}>
                  {EFFORT_CONFIG[recommendation.effort].label}
                </span>
              )}
              {recommendation.spotlight && (
                <SpotlightBadge 
                  title={recommendation.spotlight.title} 
                  className="ml-auto"
                />
              )}
            </div>

            {/* Title (area anchor) */}
            <h3 className="font-semibold text-foreground">
              {recommendation.title}
            </h3>

            {/* Subtitle (specific rule name) - only rendered when upgradeTitle exists */}
            {recommendation.upgradeTitle && (
              <p className="text-sm text-muted-foreground mt-0.5 line-clamp-1">
                Upgrade: {recommendation.upgradeTitle}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Coaching Payload - Flexbox layout with CTA pinned to bottom */}
      <div className="px-4 pb-4 flex-1 flex flex-col">
        {/* Content area - flexible height */}
        <div className="flex-1 space-y-3">
          {/* Why (Implication) - Truncated with "Read More" */}
          {recommendation.implication && (
            <div className="flex gap-2">
              <Lightbulb className="h-4 w-4 shrink-0 mt-0.5 text-[hsl(var(--gc-preflight))]" />
              <div className="text-sm text-foreground/80 min-w-0 flex-1">
                <span className="font-medium text-foreground">Why: </span>
                <FormattedText 
                  text={recommendation.implication} 
                  className={cn("inline", implicationNeedsTruncation && "line-clamp-3")} 
                />
                {implicationNeedsTruncation && (
                  <button
                    type="button"
                    onClick={handlePrimaryClick}
                    className="text-xs text-primary hover:underline ml-1"
                  >
                    Read More
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Next Action (Remediation) - Truncated with "Read More" */}
          {recommendation.action && (
            <div className="flex gap-2">
              <ArrowRight className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <div className="text-sm text-foreground/80 min-w-0 flex-1">
                <span className="font-medium text-foreground">Next: </span>
                <FormattedText 
                  text={recommendation.action} 
                  className={cn("inline", actionNeedsTruncation && "line-clamp-3")} 
                />
                {actionNeedsTruncation && (
                  <button
                    type="button"
                    onClick={handlePrimaryClick}
                    className="text-xs text-primary hover:underline ml-1"
                  >
                    Read More
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Closest Wins */}
          {recommendation.closestWinsCount !== undefined && recommendation.closestWinsCount > 0 && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-[hsl(var(--gc-flight-ready))]/10 border border-[hsl(var(--gc-flight-ready))]/20">
              <CheckCircle2 className="h-4 w-4 text-[hsl(var(--gc-flight-ready))]" />
              <span className="text-sm font-medium text-[hsl(var(--gc-flight-ready))]">
                {recommendation.closestWinsCount} service{recommendation.closestWinsCount !== 1 ? 's' : ''} {closestWinsTopic?.shortDescription ?? '1 step away'}
              </span>
            </div>
          )}

          {/* Tags */}
          {recommendation.tags && recommendation.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {recommendation.tags.map(tag => (
                <span
                  key={tag}
                  className="px-2 py-0.5 text-xs rounded bg-secondary text-muted-foreground"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* CTA section - pinned to bottom */}
        <div className="flex items-center gap-2 pt-3 mt-auto">
          <button
            type="button"
            onClick={handlePrimaryClick}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md transition-colors bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Users className="h-3.5 w-3.5" />
            {resolvedCtaLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Upgrade Deck — polymorphic card grid
 *
 * Renders a list of OrgDeckCards (spotlight + recommendation).
 * The backend owns the card composition: the deck simply renders
 * whatever cards it receives, dispatching by `kind`.
 */
interface UpgradeDeckProps {
  cards: OrgDeckCard[];
  /** Callback when a spotlight card CTA is clicked */
  onOpenSpotlight?: (id: string) => void;
  /** Optional click handler override for recommendation cards */
  onOpenUpgrade?: (rec: UpgradeRecommendationWithMeta) => void;
  className?: string;
}

export function UpgradeDeck({
  cards,
  onOpenSpotlight,
  onOpenUpgrade,
  className,
}: UpgradeDeckProps) {
  if (cards.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <Target className="h-8 w-8 mx-auto mb-2 opacity-50" />
        <p>No suggested upgrades</p>
        <p className="text-sm">All services are meeting their baselines</p>
      </div>
    );
  }

  return (
    <div className={cn('grid gap-4 md:grid-cols-2 lg:grid-cols-3', className)}>
      {cards.map((card, idx) => {
        if (card.kind === 'spotlight') {
          return (
            <SpotlightCard
              key={card.id}
              spotlight={card}
              onOpenFocusArea={() => onOpenSpotlight?.(card.id)}
            />
          );
        }
        return (
          <UpgradeCard
            key={`${card.rulepackId}-${card.ruleId ?? ''}-${idx}`}
            recommendation={card}
            onOpenUpgrade={onOpenUpgrade ? () => onOpenUpgrade(card) : undefined}
          />
        );
      })}
    </div>
  );
}

export default UpgradeCard;
