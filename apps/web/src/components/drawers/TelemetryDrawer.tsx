// apps/web/src/components/drawers/TelemetryDrawer.tsx
// Telemetry Drawer - Shows raw signals and evidence (TRUTH)
// Refactored from EvidenceDrawer to use DrawerShell

import React, { useMemo, useState } from 'react';
import { 
  Radio, ExternalLink, Copy, Check, AlertCircle, Clock, Activity, 
  FileText, ChevronDown, ChevronRight, ArrowRight, Lightbulb, Wrench,
  GitBranch, FolderGit2, Link as LinkIcon
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getCollectorIcon, getCollectorLabel } from '@/lib/collector-icons';
import { getRuleStateVisuals } from '@/lib/rule-state-visuals';
import { useViewState, type TelemetryTarget } from '@/hooks/useViewState';
import { useAltitude } from '@/hooks/useAltitude';
import { useEvidence, useOrgEvidence } from '@/hooks/useServices';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { BadgePill } from '@/components/shared/BadgePill';
import { ManualEntryLink } from '@/components/shared/ManualEntryLink';
import { DrawerShell } from './DrawerShell';
import { 
  DrawerSection, 
  DrawerLoadingState, 
  DrawerErrorState, 
  DrawerEmptyState,
  TrustSection,
  formatTimestamp,
} from '@/components/shared/drawer-primitives';
import type { 
  EvidencePayload, 
  SignalEvidence, 
  TelemetryMissingInfo,
  EvidenceWindow,
  CoverageInfo,
  ImpactLevel,
  EffortLevel,
  EvidenceLink,
  RuleSummary,
} from '@ground-control/shared';
import type { OrgLevelEvidenceResponse } from '@/lib/api';
import { IMPACT_CONFIG, EFFORT_CONFIG } from '@/lib/impact-effort';

interface TelemetryDrawerProps {
  /** Telemetry target type */
  target: TelemetryTarget;
  /** Target ID (rule ID, protocol ID, or service ID) */
  targetId: string;
}

/**
 * Map telemetry target to API targetType
 */
function mapTargetToApiParams(target: TelemetryTarget, targetId: string): {
  targetType: 'rule' | 'check' | 'protocol' | 'service';
  targetId: string;
} {
  switch (target) {
    case 'rule':
      return { targetType: 'rule', targetId };
    case 'protocol':
      return { targetType: 'protocol', targetId };
    case 'service':
      return { targetType: 'service', targetId };
  }
}

/**
 * TelemetryDrawer - Shows raw signal data (TRUTH)
 * 
 * Title: "Telemetry"
 * Subtitle: "Signal readout · {Target Name}"
 * 
 * URL Patterns:
 *   - telemetry:rule:{ruleId}
 *   - telemetry:protocol:{rulepackId}
 *   - telemetry:service:{serviceId}
 */
export function TelemetryDrawer({ target, targetId }: TelemetryDrawerProps) {
  const { closeDrawer, openDrawer, timeframe, navigateToService } = useViewState();
  const { altitude, entityId } = useAltitude();
  
  // Evidence stack for breadcrumb navigation (protocol → rule drilling)
  const [evidenceStack, setEvidenceStack] = useState<Array<{ content: string; title: string }>>([]);
  
  const apiParams = useMemo(() => mapTargetToApiParams(target, targetId), [target, targetId]);
  
  // Service-level when at service altitude, org-level otherwise
  const serviceId = altitude === 'service' ? entityId : undefined;
  const isOrgLevel = !serviceId && (target === 'rule' || target === 'protocol');
  const orgTargetType = target === 'protocol' ? 'protocol' : 'rule';
  
  // Service-level evidence - only enabled when serviceId exists
  const { data: evidence, isLoading, error } = useEvidence(
    serviceId!,
    {
      targetType: apiParams.targetType,
      targetId: apiParams.targetId,
      timeframe: timeframe as '7d' | '30d' | '90d' | undefined,
    }
  );
  
  const { data: orgEvidence, isLoading: orgLoading, error: orgError } = useOrgEvidence(
    orgTargetType,
    isOrgLevel ? targetId : null
  );
  
  // Navigate to rule evidence with breadcrumb
  const handleNavigateToRule = (ruleId: string) => {
    const title = evidence?.target.title;
    if (!title) return;
    const drawerContent = `telemetry:${target}:${targetId}`;
    setEvidenceStack(prev => [...prev, { content: drawerContent, title }]);
    openDrawer(`telemetry:rule:${ruleId}`);
  };
  
  // Go back in evidence stack
  const handleBack = () => {
    const previous = evidenceStack[evidenceStack.length - 1];
    if (previous) {
      setEvidenceStack(prev => prev.slice(0, -1));
      openDrawer(previous.content);
    }
  };
  
  // Handle close - also clears stack
  const handleClose = () => {
    setEvidenceStack([]);
    closeDrawer();
  };
  
  const loading = isOrgLevel ? orgLoading : isLoading;
  const err = isOrgLevel ? orgError : error;
  const displayEvidence = isOrgLevel ? orgEvidence : evidence;
  
  // Get parent context for breadcrumb
  const parentContext = evidenceStack.length > 0 
    ? { type: 'protocol', title: evidenceStack[evidenceStack.length - 1].title }
    : undefined;
  
  // Build subtitle
  const subtitle = displayEvidence?.target?.title 
    ? `Signal readout · ${displayEvidence.target.title}`
    : 'Signal readout';
  
  return (
    <TooltipProvider>
      <DrawerShell
        title="Telemetry"
        icon={Radio}
        subtitle={subtitle}
        onClose={handleClose}
      >
        {loading ? (
          <DrawerLoadingState message="Loading telemetry..." />
        ) : err ? (
          <DrawerErrorState title="Failed to load telemetry" error={err as Error} />
        ) : isOrgLevel && orgEvidence ? (
          <OrgLevelTelemetryContent 
            evidence={orgEvidence} 
            onNavigateToService={navigateToService} 
          />
        ) : displayEvidence ? (
          <TelemetryContent 
            evidence={displayEvidence as EvidencePayload} 
            onNavigateToRule={handleNavigateToRule}
            parentContext={parentContext}
            onBack={evidenceStack.length > 0 ? handleBack : undefined}
          />
        ) : (
          <DrawerEmptyState message="No telemetry available" />
        )}
      </DrawerShell>
    </TooltipProvider>
  );
}

// ─────────────────────────────────────────────────────────────────
// Org-level Telemetry Content (no serviceId - from Mission Map)
// ─────────────────────────────────────────────────────────────────

interface OrgLevelTelemetryContentProps {
  evidence: OrgLevelEvidenceResponse;
  onNavigateToService: (serviceId: string) => void;
}

function OrgLevelTelemetryContent({ evidence, onNavigateToService }: OrgLevelTelemetryContentProps) {
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
          <span className="uppercase tracking-wide">{evidence.target.type}</span>
          {evidence.impact && <ImpactBadge impact={evidence.impact} />}
        </div>
        <div className="flex items-center gap-2">
          <h3 className="text-base font-medium">
            {evidence.target.title || evidence.target.id}
          </h3>
          {(evidence.target.type === 'protocol' || evidence.target.type === 'rule') && (
            <ManualEntryLink
              target={{
                type: evidence.target.type === 'protocol' ? 'rulepack' : 'rule',
                id: evidence.target.id,
              }}
              variant="icon"
            />
          )}
        </div>
      </div>

      <DrawerSection title="Conclusion">
        <div className="flex items-start gap-3">
          <StatusIndicator state={evidence.conclusion.state} label={evidence.conclusion.stateLabel} />
          <div className="flex-1">
            <ConclusionSummary summary={evidence.conclusion.summary} />
          </div>
        </div>
      </DrawerSection>

      {evidence.implication && (
        <DrawerSection title="Why This Matters">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-blue-500/5 border border-blue-500/20">
            <Lightbulb className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
            <p className="text-sm">{evidence.implication}</p>
          </div>
        </DrawerSection>
      )}

      {evidence.remediation && (
        <DrawerSection title="Next Step">
          <RemediationCard
            remediation={evidence.remediation}
            remediationUrl={undefined}
            effort={evidence.effort}
          />
        </DrawerSection>
      )}

      {evidence.orgLevel && (
        <DrawerSection title="Sample Services">
          <p className="text-xs text-muted-foreground mb-2">
            {evidence.orgLevel.failingServicesCount} services affected. Open a service to act:
          </p>
          <div className="space-y-2">
            {evidence.orgLevel.sampleServices.map((s) => (
              <button
                key={s.serviceId}
                type="button"
                onClick={() => onNavigateToService(s.serviceId)}
                className="flex items-center justify-between w-full p-2 rounded-lg border border-border bg-secondary/20 hover:bg-secondary/40 text-left text-sm"
              >
                <span className="font-medium truncate">{s.serviceName}</span>
                <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </DrawerSection>
      )}
      
      <TrustSection />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Telemetry Content - renders the full EvidencePayload
// TRUTH-FIRST layout:
// Target → Conclusion → Blocking Rules → Observed → Signals → Window → Coaching → Details
// ─────────────────────────────────────────────────────────────────

interface TelemetryContentProps {
  evidence: EvidencePayload;
  onNavigateToRule?: (ruleId: string) => void;
  parentContext?: { type: string; title: string };
  onBack?: () => void;
}

function TelemetryContent({ 
  evidence, 
  onNavigateToRule,
  parentContext,
  onBack,
}: TelemetryContentProps) {
  return (
    <div className="space-y-6">
      {/* Breadcrumb - when navigated from protocol to rule */}
      {parentContext && onBack && (
        <button 
          onClick={onBack} 
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4 rotate-180" />
          Back to {parentContext.title}
        </button>
      )}

      {/* Target Header */}
      <div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
          <span className="uppercase tracking-wide">{evidence.target.type}</span>
          {evidence.impact && <ImpactBadge impact={evidence.impact} />}
        </div>
        <div className="flex items-center gap-2">
          <h3 className="text-base font-medium">
            {evidence.target.title || evidence.target.id}
          </h3>
          {(evidence.target.type === 'protocol' || evidence.target.type === 'rule') && (
            <ManualEntryLink
              target={{
                type: evidence.target.type === 'protocol' ? 'rulepack' : 'rule',
                id: evidence.target.id,
              }}
              variant="icon"
            />
          )}
          {evidence.target.type === 'protocol' && evidence.badgeLevel && (
            <BadgePill
              badgeType={evidence.badgeType}
              badgeLevel={evidence.badgeLevel}
              baselineRequired={evidence.baselineRequired}
            />
          )}
        </div>
      </div>

      {/* TRUTH FIRST - Conclusion */}
      <DrawerSection title="Conclusion">
        <div className="flex items-start gap-3">
          <StatusIndicator state={evidence.conclusion.state} label={evidence.conclusion.stateLabel} />
          <div className="flex-1">
            <ConclusionSummary summary={evidence.conclusion.summary} />
            {evidence.conclusion.criteria && (
              <div className="text-xs text-muted-foreground mt-1.5">
                Criteria: {evidence.conclusion.criteria}
              </div>
            )}
            {evidence.conclusion.baseline && (
              <div className="text-xs text-muted-foreground mt-1">
                Required: {evidence.conclusion.baseline.required} for {evidence.conclusion.baseline.pillarName}
              </div>
            )}
          </div>
        </div>
      </DrawerSection>

      {/* TRUTH - Rules shortlist (protocol only), grouped by badge role */}
      {evidence.target.type === 'protocol' && 
       evidence.rulesSummary && 
       evidence.rulesSummary.length > 0 && (
        <RulesSummarySection 
          rules={evidence.rulesSummary} 
          onRuleClick={onNavigateToRule}
        />
      )}

      {/* TRUTH - Observed Value (suppressed when identical to conclusion summary) */}
      {evidence.displayValue && 
       evidence.displayValue !== evidence.conclusion.summary && (
        <DrawerSection title="Observed">
          <div className="p-3 rounded-lg bg-secondary/30 border border-border/50">
            <p className="text-sm font-mono">{evidence.displayValue}</p>
          </div>
        </DrawerSection>
      )}

      {/* TRUTH - Signals Used */}
      {evidence.signals.length > 0 && (
        <DrawerSection title="Signals">
          <div className="space-y-3">
            {evidence.signals.map((signal, idx) => (
              <SignalCard key={`${signal.key}-${idx}`} signal={signal} />
            ))}
          </div>
        </DrawerSection>
      )}

      {/* TRUTH - Window Logic */}
      {evidence.window && (
        <DrawerSection title="Evaluation Window">
          <WindowInfo window={evidence.window} />
        </DrawerSection>
      )}

      {/* SECONDARY - Coaching (collapsible) */}
      <CoachingCollapsible evidence={evidence} />

      {/* Confidence - only shown for service-level evidence */}
      {evidence.target.type === 'service' && (
        <ConfidenceCard coverage={evidence.coverage} />
      )}

      {/* Telemetry Missing */}
      {evidence.telemetryMissing && (
        <DrawerSection title="Signals Not Connected">
          <TelemetryMissingCard info={evidence.telemetryMissing} />
        </DrawerSection>
      )}

      {/* TRUTH - Links - placed just before Details */}
      {evidence.links && evidence.links.length > 0 && (
        <DrawerSection title="Links">
          <div className="space-y-1">
            {evidence.links.map((link, idx) => (
              <LinkRow key={idx} link={link} />
            ))}
          </div>
        </DrawerSection>
      )}

      {/* SECONDARY - Details (collapsible) */}
      <DetailsCollapsible 
        versions={evidence.versions}
        target={evidence.target}
        coverage={evidence.coverage}
      />
      
      <TrustSection timestamp={evidence.coverage?.lastEvaluatedAt} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Rules Summary Section - groups rules by badge role with state icons
// Three groups: Needs Attention (badge-affecting) → Advisory → Passing (collapsed)
// State icons from shared RULE_STATE_CONFIG for visual continuity with ProtocolDetail
// ─────────────────────────────────────────────────────────────────

interface RulesSummarySectionProps {
  rules: RuleSummary[];
  onRuleClick?: (ruleId: string) => void;
}

function RulesSummarySection({ rules, onRuleClick }: RulesSummarySectionProps) {
  const [showPassing, setShowPassing] = useState(false);

  const needsAttention = rules.filter(r => r.affectsBadge && r.state !== 'pass');
  const advisory = rules.filter(r => !r.affectsBadge && r.state !== 'pass');
  const passing = rules.filter(r => r.state === 'pass');

  return (
    <>
      {needsAttention.length > 0 && (
        <DrawerSection title="Badge-Affecting Rules">
          <RulesList rules={needsAttention} onRuleClick={onRuleClick} />
        </DrawerSection>
      )}
      {advisory.length > 0 && (
        <DrawerSection title="Advisory Rules">
          <RulesList rules={advisory} onRuleClick={onRuleClick} />
        </DrawerSection>
      )}
      {passing.length > 0 && (
        <DrawerSection title="">
          <button
            type="button"
            onClick={() => setShowPassing(!showPassing)}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground w-full"
          >
            {showPassing 
              ? <ChevronDown className="h-4 w-4" /> 
              : <ChevronRight className="h-4 w-4" />
            }
            <span>Passing ({passing.length})</span>
          </button>
          {showPassing && (
            <div className="mt-2">
              <RulesList rules={passing} onRuleClick={onRuleClick} compact />
            </div>
          )}
        </DrawerSection>
      )}
    </>
  );
}

interface RulesListProps {
  rules: RuleSummary[];
  onRuleClick?: (ruleId: string) => void;
  /** Compact mode for passing rules — smaller rows */
  compact?: boolean;
}

function RulesList({ rules, onRuleClick, compact = false }: RulesListProps) {
  return (
    <div className="space-y-1.5">
      {rules.map((rule) => {
        const { Icon: StateIcon, colorClass } = getRuleStateVisuals(rule.state);
        return (
          <div
            key={rule.ruleId}
            className={cn(
              'flex items-center gap-2 w-full text-sm transition-colors',
              compact
                ? 'py-1.5 px-2 rounded hover:bg-secondary/30 text-muted-foreground'
                : 'p-2 rounded-lg border border-border/50 bg-secondary/20 hover:bg-secondary/40',
            )}
          >
            <button
              type="button"
              onClick={() => onRuleClick?.(rule.ruleId)}
              className="flex items-center gap-2 flex-1 min-w-0 text-left"
            >
              <StateIcon className={cn('h-4 w-4 shrink-0', colorClass)} />
              <span className="flex-1 truncate">{rule.title}</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
            </button>
            <ManualEntryLink
              target={{ type: 'rule', id: rule.ruleId }}
              variant="icon"
            />
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Coaching Collapsible - secondary coaching content
// ─────────────────────────────────────────────────────────────────

function CoachingCollapsible({ evidence }: { evidence: EvidencePayload }) {
  const [isOpen, setIsOpen] = useState(true);
  const isFailState = evidence.conclusion.state === 'not_met' || evidence.conclusion.state === 'warning';
  const hasCoaching = evidence.implication || (isFailState && evidence.remediation);
  
  if (!hasCoaching) return null;
  
  return (
    <div className="border-t border-border pt-4">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground w-full"
      >
        {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <span>Coaching</span>
      </button>
      
      {isOpen && (
        <div className="mt-3 space-y-4">
          {evidence.implication && (
            <div className="p-3 rounded-lg bg-blue-500/5 border border-blue-500/20">
              <div className="flex items-start gap-2">
                <Lightbulb className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">Why This Matters</p>
                  <p className="text-sm">{evidence.implication}</p>
                </div>
              </div>
            </div>
          )}
          {isFailState && evidence.remediation && (
            <RemediationCard 
              remediation={evidence.remediation} 
              remediationUrl={evidence.remediationUrl}
              effort={evidence.effort}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Conclusion Summary - formats missing items as bullets
// ─────────────────────────────────────────────────────────────────

function ConclusionSummary({ summary }: { summary: string }) {
  const missingMatch = summary.match(/Missing:\s*(.+)$/i);
  
  if (missingMatch) {
    const prefix = summary.slice(0, summary.indexOf('Missing:')).trim();
    const missingItems = missingMatch[1]
      .split(/,\s*/)
      .map(item => item.trim())
      .filter(Boolean);
    
    return (
      <div className="text-sm space-y-2">
        {prefix && <p>{prefix}</p>}
        <div>
          <p className="text-muted-foreground mb-1">Missing:</p>
          <ul className="list-disc list-inside space-y-0.5 text-muted-foreground">
            {missingItems.map((item, idx) => (
              <li key={idx} className="text-sm">{item}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  return <p className="text-sm">{summary}</p>;
}

// ─────────────────────────────────────────────────────────────────
// Remediation Card
// ─────────────────────────────────────────────────────────────────

interface RemediationCardProps {
  remediation: string;
  remediationUrl?: string;
  effort?: EffortLevel;
}

function RemediationCard({ remediation, remediationUrl, effort }: RemediationCardProps) {
  return (
    <div className="p-4 rounded-lg border border-green-500/30 bg-green-500/5 space-y-3">
      <div className="flex items-start gap-3">
        <Wrench className="h-4 w-4 text-green-600 shrink-0 mt-0.5" />
        <div className="flex-1 space-y-2">
          <p className="text-sm">{remediation}</p>
          {effort && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Effort:</span>
              <EffortBadge effort={effort} />
            </div>
          )}
        </div>
      </div>
      {remediationUrl && (
        <a
          href={remediationUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
        >
          <FileText className="h-4 w-4" />
          Open Guide
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Confidence Card
// ─────────────────────────────────────────────────────────────────

function ConfidenceCard({ coverage }: { coverage: CoverageInfo }) {
  const confidenceColor = coverage.evaluatedPct >= 80 
    ? 'text-green-600' 
    : coverage.evaluatedPct >= 50 
      ? 'text-yellow-600' 
      : 'text-orange-600';

  return (
    <DrawerSection title="">
      <div className="p-3 rounded-lg bg-secondary/30 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-muted-foreground">Confidence</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="text-muted-foreground hover:text-foreground">
                  <Activity className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs">
                <p className="text-xs">
                  Confidence reflects how complete the signals are for this rule. 
                  Higher confidence means more data points were available for evaluation.
                </p>
              </TooltipContent>
            </Tooltip>
          </div>
          <span className={cn('text-sm font-medium', confidenceColor)}>
            {coverage.evaluatedPct}%
          </span>
        </div>
        <div className="w-full h-2 bg-secondary rounded-full overflow-hidden">
          <div 
            className={cn('h-full rounded-full transition-all', 
              coverage.evaluatedPct >= 80 ? 'bg-green-500' :
              coverage.evaluatedPct >= 50 ? 'bg-yellow-500' : 'bg-orange-500'
            )}
            style={{ width: `${coverage.evaluatedPct}%` }}
          />
        </div>
        <div className="text-xs text-muted-foreground">
          Last evaluated: {formatTimestamp(coverage.lastEvaluatedAt)}
        </div>
      </div>
    </DrawerSection>
  );
}

// ─────────────────────────────────────────────────────────────────
// Details Collapsible
// ─────────────────────────────────────────────────────────────────

interface DetailsCollapsibleProps {
  versions: EvidencePayload['versions'];
  target: EvidencePayload['target'];
  coverage: CoverageInfo;
}

function DetailsCollapsible({ 
  versions, 
  target, 
  coverage,
}: DetailsCollapsibleProps) {
  const [isOpen, setIsOpen] = useState(false);
  
  const hasVersions = versions.protocolVersion || versions.checkVersion || versions.ruleVersion;
  
  if (!hasVersions) return null;

  return (
    <div className="border-t border-border pt-4">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors w-full"
      >
        {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <span>Details</span>
      </button>
      
      <div 
        className={cn(
          'overflow-hidden transition-all duration-200',
          isOpen ? 'max-h-[800px] opacity-100 mt-3' : 'max-h-0 opacity-0'
        )}
      >
        <div className="space-y-3">
          {/* Target ID */}
          {(() => {
            const targetLabel: Record<string, string> = {
              rule: 'Rule ID',
              protocol: 'Protocol ID',
              check: 'Check ID',
              service: 'Service ID',
            };
            const label = targetLabel[target.type];
            if (!label) return null;
            return (
              <div className="p-2 rounded bg-secondary/30">
                <div className="text-xs text-muted-foreground">{label}</div>
                <div className="text-sm font-mono truncate">{target.id}</div>
              </div>
            );
          })()}
          
          {/* Versions */}
          {hasVersions && (
            <div className="grid grid-cols-2 gap-2">
              {versions.protocolVersion && (
                <div className="p-2 rounded bg-secondary/30">
                  <div className="text-xs text-muted-foreground">Protocol Version</div>
                  <div className="text-sm font-mono truncate">{versions.protocolVersion}</div>
                </div>
              )}
              {versions.checkVersion && (
                <div className="p-2 rounded bg-secondary/30">
                  <div className="text-xs text-muted-foreground">Check Version</div>
                  <div className="text-sm font-mono truncate">{versions.checkVersion}</div>
                </div>
              )}
              {versions.ruleVersion && (
                <div className="p-2 rounded bg-secondary/30">
                  <div className="text-xs text-muted-foreground">Rule Version</div>
                  <div className="text-sm font-mono truncate">{versions.ruleVersion}</div>
                </div>
              )}
            </div>
          )}
          
          {/* Evaluation timestamp */}
          <div className="p-2 rounded bg-secondary/30">
            <div className="text-xs text-muted-foreground">Evaluated At</div>
            <div className="text-sm font-mono">
              {new Date(coverage.lastEvaluatedAt).toLocaleString()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Links Section
// ─────────────────────────────────────────────────────────────────

function getLinkIcon(kind?: string) {
  switch (kind?.toLowerCase()) {
    case 'gitlab': return GitBranch;
    case 'datadog': return Activity;
    case 'docs': return FileText;
    case 'repo': return FolderGit2;
    default: return LinkIcon;
  }
}

function LinkRow({ link }: { link: EvidenceLink }) {
  const [copied, setCopied] = useState(false);
  const Icon = getLinkIcon(link.kind);
  
  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    await navigator.clipboard.writeText(link.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  
  return (
    <div className="flex items-center gap-2 py-1 group">
      <Icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
      <a 
        href={link.url} 
        target="_blank" 
        rel="noopener noreferrer"
        className="text-sm text-primary hover:underline truncate flex-1"
      >
        {link.title}
      </a>
      {link.kind && (
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-secondary/50 text-muted-foreground shrink-0">
          {link.kind}
        </span>
      )}
      <ExternalLink className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 shrink-0" />
      <button 
        onClick={handleCopy} 
        className="p-1 opacity-0 group-hover:opacity-100 shrink-0"
        title="Copy URL"
      >
        {copied ? (
          <Check className="h-3 w-3 text-green-500" />
        ) : (
          <Copy className="h-3 w-3 text-muted-foreground hover:text-foreground" />
        )}
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Debug Data Section
// ─────────────────────────────────────────────────────────────────

function DebugDataSection({ raw, version }: { raw: Record<string, unknown>; version?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  
  if (!raw || Object.keys(raw).length === 0) return null;
  
  const keyPreview = Object.keys(raw).join(', ');
  
  const handleCopyJson = async () => {
    await navigator.clipboard.writeText(JSON.stringify(raw, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  
  return (
    <div className="border-t border-border/50 pt-3 mt-3">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground w-full text-left"
      >
        {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
        <span>Debug Data</span>
        {version && (
          <span className="text-[10px] px-1 py-0.5 rounded bg-secondary shrink-0">{version}</span>
        )}
        {!isOpen && (
          <span className="text-[10px] text-muted-foreground truncate">{`{ ${keyPreview} }`}</span>
        )}
      </button>
      
      {isOpen && (
        <div className="mt-2 space-y-2">
          <div className="p-3 rounded bg-secondary/30 overflow-x-auto overflow-y-auto max-h-[300px]">
            <JsonViewer data={raw} />
          </div>
          <button
            onClick={handleCopyJson}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-green-500" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy JSON</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// JSON Viewer - recursive collapsible JSON display
// ─────────────────────────────────────────────────────────────────

interface JsonViewerProps {
  data: unknown;
  depth?: number;
}

function JsonViewer({ data, depth = 0 }: JsonViewerProps) {
  const [expanded, setExpanded] = useState(depth < 2);
  
  if (data === null) {
    return <span className="text-orange-500 font-mono text-xs">null</span>;
  }
  if (typeof data === 'boolean') {
    return <span className="text-blue-500 font-mono text-xs">{String(data)}</span>;
  }
  if (typeof data === 'number') {
    return <span className="text-green-500 font-mono text-xs">{data}</span>;
  }
  if (typeof data === 'string') {
    return <span className="text-amber-500 font-mono text-xs">"{data}"</span>;
  }
  
  if (Array.isArray(data)) {
    if (data.length === 0) {
      return <span className="text-muted-foreground font-mono text-xs">[]</span>;
    }
    
    return (
      <div className="inline">
        <button onClick={() => setExpanded(!expanded)} className="text-muted-foreground hover:text-foreground">
          {expanded ? '▼' : '▶'} <span className="text-xs">[{data.length}]</span>
        </button>
        {expanded && (
          <div className="ml-4 border-l border-border/30 pl-2">
            {data.map((item, idx) => (
              <div key={idx} className="py-0.5">
                <span className="text-muted-foreground text-xs">{idx}: </span>
                <JsonViewer data={item} depth={depth + 1} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  
  if (typeof data === 'object') {
    const entries = Object.entries(data as Record<string, unknown>);
    if (entries.length === 0) {
      return <span className="text-muted-foreground font-mono text-xs">{'{}'}</span>;
    }
    
    return (
      <div className="inline">
        <button onClick={() => setExpanded(!expanded)} className="text-muted-foreground hover:text-foreground">
          {expanded ? '▼' : '▶'} <span className="text-xs">{'{'}...{'}'}</span>
        </button>
        {expanded && (
          <div className="ml-4 border-l border-border/30 pl-2">
            {entries.map(([key, value]) => (
              <div key={key} className="py-0.5">
                <span className="text-purple-500 font-mono text-xs">{key}</span>
                <span className="text-muted-foreground text-xs">: </span>
                <JsonViewer data={value} depth={depth + 1} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  
  return <span className="text-muted-foreground font-mono text-xs">{String(data)}</span>;
}

// ─────────────────────────────────────────────────────────────────
// Impact & Effort Badges
// ─────────────────────────────────────────────────────────────────

function ImpactBadge({ impact }: { impact: ImpactLevel }) {
  if (!impact || !IMPACT_CONFIG[impact]) return null;
  const { colorClass, label } = IMPACT_CONFIG[impact];
  return (
    <span className={cn('px-1.5 py-0.5 text-xs rounded', colorClass)}>{label}</span>
  );
}

function EffortBadge({ effort }: { effort: EffortLevel }) {
  if (!effort || !EFFORT_CONFIG[effort]) return null;
  const { colorClass, label } = EFFORT_CONFIG[effort];
  return (
    <span className={cn('px-1.5 py-0.5 text-xs rounded', colorClass)}>{label}</span>
  );
}

// ─────────────────────────────────────────────────────────────────
// Status Indicator
// ─────────────────────────────────────────────────────────────────

// Visual-only color mapping — labels come from the backend via conclusion.stateLabel
// Uses semantic --gc-* CSS variables aligned with ProtocolList and ProtocolDetail
const STATE_COLOR: Record<string, string> = {
  passed:         'bg-[hsl(var(--gc-flight-ready))]',
  not_met:        'bg-[hsl(var(--gc-preflight))]',
  warning:        'bg-yellow-500',
  blocked:        'bg-[hsl(var(--gc-telemetry-missing))]',
  not_applicable: 'bg-muted-foreground',
  org:            'bg-blue-500',
};

function StatusIndicator({ state, label }: { state: string; label: string }) {
  const color = STATE_COLOR[state] ?? 'bg-muted-foreground';

  return (
    <div className="flex items-center gap-2 shrink-0">
      <div className={cn('w-2.5 h-2.5 rounded-full', color)} />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Window Info
// ─────────────────────────────────────────────────────────────────

function WindowInfo({ window }: { window: EvidenceWindow }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-secondary/30">
      <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
      <div className="text-sm">
        <span className="font-medium capitalize">{window.type} window:</span>{' '}
        <span className="text-muted-foreground">{window.size}</span>
        {window.description && (
          <p className="text-xs text-muted-foreground mt-1">{window.description}</p>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Signal Card
// ─────────────────────────────────────────────────────────────────

function SignalCard({ signal }: { signal: SignalEvidence }) {
  const [copied, setCopied] = useState(false);
  const CollectorIcon = getCollectorIcon(signal.collector);
  const collectorLabel = getCollectorLabel(signal.collector);

  const handleCopy = async () => {
    const text = JSON.stringify(signal, null, 2);
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 bg-secondary/30">
        <div className="flex items-center gap-2 min-w-0">
          {collectorLabel ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="shrink-0 text-muted-foreground">
                  <CollectorIcon className="h-3.5 w-3.5" color="currentColor" />
                </div>
              </TooltipTrigger>
              <TooltipContent side="top">
                <p className="text-xs">{collectorLabel}</p>
              </TooltipContent>
            </Tooltip>
          ) : (
            <div className="shrink-0 text-muted-foreground">
              <CollectorIcon className="h-3.5 w-3.5" color="currentColor" />
            </div>
          )}
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary shrink-0">
              {signal.sourceName || signal.source}
            </span>
            <span className="text-sm font-mono truncate">{signal.keyName || signal.key}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {signal.linkUrl && (
            <a
              href={signal.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary rounded transition-colors"
              title="View source"
            >
              <ExternalLink className="h-3 w-3" />
              <span className="hidden sm:inline">View</span>
            </a>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="p-1 text-muted-foreground hover:text-foreground hover:bg-secondary rounded transition-colors"
            aria-label="Copy signal data"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {signal.sample && signal.sample.length > 0 && (
        <div className="px-3 py-2 space-y-1">
          {signal.sample.map((item, idx) => (
            <div key={idx} className="flex justify-between text-sm">
              <span className="text-muted-foreground">{item.label}</span>
              <span className="font-mono">{String(item.value)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Per-signal debug data (collector errors, provenance) */}
      {signal.raw && Object.keys(signal.raw).length > 0 && (
        <div className="px-3 py-2 border-t border-border/50">
          <DebugDataSection raw={signal.raw} />
        </div>
      )}

      <div className="px-3 py-1.5 bg-secondary/20 text-xs text-muted-foreground">
        Updated: {formatTimestamp(signal.lastUpdatedTs)}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Telemetry Missing Card
// ─────────────────────────────────────────────────────────────────

function TelemetryMissingCard({ info }: { info: TelemetryMissingInfo }) {
  return (
    <div className="p-4 rounded-lg border border-orange-500/30 bg-orange-500/5 space-y-3">
      <div className="flex items-start gap-3">
        <AlertCircle className="h-5 w-5 text-orange-500 shrink-0 mt-0.5" />
        <div className="space-y-2">
          <p className="text-sm font-medium">Missing Signals</p>
          <div className="flex flex-wrap gap-1.5">
            {info.missingSignals.map((signal) => (
              <span key={signal} className="px-2 py-0.5 text-xs font-mono rounded bg-secondary">
                {signal}
              </span>
            ))}
          </div>
        </div>
      </div>
      {info.reason && (
        <div className="p-3 rounded bg-secondary/30 border border-border/50">
          <p className="text-xs text-muted-foreground mb-1">Collector error:</p>
          <p className="text-sm font-mono">{info.reason}</p>
        </div>
      )}
      {info.howToConnect && (
        <div className="text-sm text-muted-foreground">
          <p className="font-medium text-foreground mb-1">Connect signals:</p>
          <p>{info.howToConnect}</p>
        </div>
      )}
      {info.docsUrl && (
        <a
          href={info.docsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
        >
          <FileText className="h-4 w-4" />
          Open Documentation
        </a>
      )}
    </div>
  );
}
