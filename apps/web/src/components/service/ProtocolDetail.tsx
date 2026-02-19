// apps/web/src/components/service/ProtocolDetail.tsx
// V2 Flight Deck - Protocol Detail (expanded view with rules)
// Designer feedback: No duplicate header (row serves as header), sentence-case labels
//
// Uses hybrid rule grouping:
// - Blockers: isBaselineCritical === true
// - Vitality: tags includes 'vitality' OR achievementType === 'CIRCUIT'
// - Optimization: everything else

import { useEffect, useRef, useState } from 'react';
import { 
  ExternalLink, 
  ChevronRight, 
  ChevronDown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { groupRules } from '@/lib/rule-grouping';
import { IMPACT_CONFIG, EFFORT_CONFIG } from '@/lib/impact-effort';
import { RULE_STATE_CONFIG } from '@/lib/rule-state-visuals';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import type { ProtocolDetail as ProtocolDetailType, ProtocolRule } from '@/hooks/useServices';

interface ProtocolDetailProps {
  /** Protocol detail data */
  protocol: ProtocolDetailType;
  /** Scroll to blockers section (one-shot event) */
  scrollToBlockers?: boolean;
  /** Callback when scroll is complete (resets the flag) */
  onScrollComplete?: () => void;
  /** Open evidence for a specific rule */
  onOpenEvidence?: (ruleId: string) => void;
  /** Additional className */
  className?: string;
}

/**
 * ProtocolDetail component
 * Expanded view of a protocol with all its rules
 * Row serves as header - no duplicate name/badge here
 */
export function ProtocolDetail({
  protocol,
  scrollToBlockers,
  onScrollComplete,
  onOpenEvidence,
  className,
}: ProtocolDetailProps) {
  // Refs and state for scroll-to-blockers one-shot event
  const blockersRef = useRef<HTMLDivElement>(null);
  const [hasPulsed, setHasPulsed] = useState(false);
  // State for passing rules toggle
  const [showPassing, setShowPassing] = useState(false);
  
  // Handle scroll-to-blockers one-shot event
  useEffect(() => {
    if (scrollToBlockers && blockersRef.current) {
      blockersRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setHasPulsed(true);
      onScrollComplete?.();
      const timer = setTimeout(() => setHasPulsed(false), 1000);
      return () => clearTimeout(timer);
    }
  }, [scrollToBlockers, onScrollComplete]);

  // Use hybrid rule grouping
  const { blockers, vitality, optimization } = groupRules(protocol.rules, protocol.achievementType);
  
  // Separate out missing signal rules and passing rules
  const missingRules = protocol.rules.filter(r => r.state === 'missing_signal');
  const passingRules = protocol.rules.filter(r => r.state === 'pass');

  return (
    <div className={cn('p-4 bg-card rounded-lg border border-border', className)}>
      {/* Description only - row serves as header */}
      {protocol.description && (
        <p className="text-sm text-muted-foreground mb-4">{protocol.description}</p>
      )}

      {/* Rules grouped by section */}
      <div className="space-y-6">
        {/* Blockers to baseline - top priority */}
        {blockers.length > 0 && (
          <div ref={blockersRef} className={cn(hasPulsed && 'blocker-pulse')}>
            <RuleSection
              title="Blockers to baseline"
              rules={blockers}
              onOpenEvidence={onOpenEvidence}
            />
          </div>
        )}

        {/* Missing signal rules */}
        {missingRules.length > 0 && (
          <RuleSection
            title="Telemetry missing"
            rules={missingRules}
            onOpenEvidence={onOpenEvidence}
          />
        )}

        {/* Vitality checks */}
        {vitality.length > 0 && (
          <RuleSection
            title="Vitality checks"
            rules={vitality}
            onOpenEvidence={onOpenEvidence}
          />
        )}

        {/* Improvements */}
        {optimization.length > 0 && (
          <RuleSection
            title="Improvements"
            rules={optimization}
            onOpenEvidence={onOpenEvidence}
            compact
          />
        )}

        {/* Passing rules - hidden by default with toggle */}
        {passingRules.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowPassing(!showPassing)}
              className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              {showPassing ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
              <span>{showPassing ? 'Hide' : 'Show'} passing ({passingRules.length})</span>
            </button>
            {showPassing && (
              <div className="mt-3">
                <RuleSection
                  title="Passing checks"
                  rules={passingRules}
                  onOpenEvidence={onOpenEvidence}
                  compact
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Rule section with sentence-case title
 */
interface RuleSectionProps {
  title: string;
  rules: ProtocolRule[];
  onOpenEvidence?: (ruleId: string) => void;
  compact?: boolean;
}

function RuleSection({ title, rules, onOpenEvidence, compact = false }: RuleSectionProps) {
  return (
    <div>
      <div className="text-xs text-muted-foreground mb-2 font-medium">
        {title} ({rules.length})
      </div>
      <div className="space-y-2">
        {rules.map((rule) => (
          <RuleRow
            key={rule.ruleId}
            rule={rule}
            compact={compact}
            onOpenEvidence={() => onOpenEvidence?.(rule.ruleId)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Individual rule row
 */
interface RuleRowProps {
  rule: ProtocolRule;
  compact?: boolean;
  onOpenEvidence?: () => void;
}

function RuleRow({ rule, compact = false, onOpenEvidence }: RuleRowProps) {
  const stateConfig = RULE_STATE_CONFIG[rule.state] || RULE_STATE_CONFIG.not_met;
  const StateIcon = stateConfig.Icon;
  const impactStyle = rule.impact ? IMPACT_CONFIG[rule.impact] : undefined;
  const effortInfo = rule.effort ? EFFORT_CONFIG[rule.effort] : undefined;

  if (compact) {
    // Compact view for passing/optimization rules
    return (
      <div
        className={cn(
          'flex items-center gap-3 p-2 rounded-md',
          'bg-secondary/20 border border-border/30',
          'hover:bg-secondary/40 transition-colors'
        )}
        onClick={onOpenEvidence}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onOpenEvidence?.()}
      >
        <StateIcon className={cn('h-4 w-4', stateConfig.colorClass)} />
        <div className="flex-1 min-w-0 flex items-center gap-1">
          <span className="text-sm text-muted-foreground">{rule.title}</span>
          <ManualEntryLink
            target={{ type: 'rule', id: rule.ruleId }}
            variant="icon"
          />
          {rule.displayValue && (
            <span className="text-xs text-muted-foreground/70 ml-1">
              — {rule.displayValue}
            </span>
          )}
        </div>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </div>
    );
  }

  // Expanded view for blockers/missing
  return (
    <div
      className={cn(
        'p-3 rounded-md',
        'bg-secondary/30 border border-border/50',
        'hover:bg-secondary/50 transition-colors'
      )}
      onClick={onOpenEvidence}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpenEvidence?.()}
    >
      <div className="flex items-start gap-3">
        {/* State icon */}
        <StateIcon className={cn('h-4 w-4 shrink-0 mt-0.5', stateConfig.colorClass)} />

        {/* Rule info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-sm font-medium">{rule.title}</span>
            <ManualEntryLink
              target={{ type: 'rule', id: rule.ruleId }}
              variant="icon"
            />
            {impactStyle && (
              <span className={cn('px-1.5 py-0.5 rounded text-xs', impactStyle.colorClass)}>
                {impactStyle.label}
              </span>
            )}
            {effortInfo && (
              <span className={cn('px-1.5 py-0.5 rounded text-xs', effortInfo.colorClass)}>
                {effortInfo.label}
              </span>
            )}
          </div>
          {/* Observed value */}
          {rule.displayValue && (
            <p className="text-xs text-muted-foreground/80 font-mono mb-1">
              Observed value: {rule.displayValue}
            </p>
          )}
          {rule.implication && (
            <p className="text-xs text-muted-foreground line-clamp-2">{rule.implication}</p>
          )}
          
          {/* Tags */}
          {rule.tags && rule.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {rule.tags.map((tag) => (
                <span
                  key={tag}
                  className="text-xs px-1.5 py-0.5 rounded bg-secondary/50 text-muted-foreground"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {rule.remediationUrl && (
            <a
              href={rule.remediationUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="p-1 rounded hover:bg-secondary transition-colors"
            >
              <ExternalLink className="h-4 w-4 text-muted-foreground" />
            </a>
          )}
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </div>
      </div>
    </div>
  );
}

export default ProtocolDetail;
