// apps/web/src/components/manual/renderers/RuleDefinition.tsx
// Individual rule view in Flight Manual — scoped to one rule with parent context

import { ExternalLink, ChevronRight, GitBranch, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ProtocolDefinition, ProtocolRuleMeta } from '@/lib/api';
import { useFlightManual } from '@/hooks/useFlightManual';

interface RuleDefinitionViewProps {
  rule: ProtocolRuleMeta;
  parentRulepack: ProtocolDefinition | null;
}

export function RuleDefinitionView({ rule, parentRulepack }: RuleDefinitionViewProps) {
  const { navigateManual } = useFlightManual();

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Breadcrumb */}
      {parentRulepack && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <button
            onClick={() => navigateManual({ type: 'rulepack', id: parentRulepack.id })}
            className="hover:text-foreground transition-colors"
          >
            {parentRulepack.name}
          </button>
          <ChevronRight className="h-3 w-3" />
          <span className="text-foreground font-medium">{rule.name}</span>
        </div>
      )}

      {/* Rule header */}
      <div>
        <div className="flex items-center gap-2">
          <h3 className="text-lg font-semibold text-foreground">{rule.name}</h3>
          {rule.blocking === false && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-muted text-muted-foreground font-medium">
              non-blocking
            </span>
          )}
        </div>
      </div>

      {/* Criteria */}
      {rule.criteria && (
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            Criteria
          </h4>
          <div className="text-sm font-mono text-foreground bg-muted/30 border border-border/50 rounded-md px-3 py-2">
            {rule.criteria}
          </div>
        </section>
      )}

      {/* Impact & Effort */}
      <section>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
          Impact & Effort
        </h4>
        <div className="flex gap-4 text-sm">
          <div>
            <span className="text-muted-foreground">Impact: </span>
            <span className="font-medium text-foreground">{rule.impact}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Effort: </span>
            <span className="font-medium text-foreground">{rule.effort}</span>
          </div>
        </div>
      </section>

      {/* Tags */}
      {rule.tags && rule.tags.length > 0 && (
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            Tags
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {rule.tags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-md bg-muted/50 border border-border/50 text-xs text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Physics — system evaluation context from parent rulepack */}
      {parentRulepack && (
        <PhysicsSection rule={rule} parentRulepack={parentRulepack} />
      )}

      {/* Links */}
      {rule.links && rule.links.length > 0 && (
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            Resources
          </h4>
          <div className="space-y-1.5">
            {rule.links.map((link, i) => (
              <a
                key={i}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{link.title}</span>
                {link.description && (
                  <span className="text-xs text-muted-foreground/60">— {link.description}</span>
                )}
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Physics section — evaluation context from parent rulepack
// ─────────────────────────────────────────────────────────────────

function PhysicsSection({
  rule,
  parentRulepack,
}: {
  rule: ProtocolRuleMeta;
  parentRulepack: ProtocolDefinition;
}) {
  const { evaluation, editUrl } = parentRulepack;
  const checkMeta = evaluation.checks.find(c => c.ruleId === rule.ruleId);
  const sourceLabel = checkMeta
    ? evaluation.signalSources.find(ss => ss.contextKey === checkMeta.signalSource)?.label ?? checkMeta.signalSource
    : null;

  return (
    <section>
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
        Physics
      </h4>
      <div className="space-y-2 rounded-md border border-border/50 bg-muted/20 px-3 py-2.5">
        {/* Measured by */}
        {sourceLabel && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground w-20 shrink-0">Measured by</span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted/50 text-foreground">
              {sourceLabel}
            </span>
          </div>
        )}

        {/* Check */}
        {checkMeta && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground w-20 shrink-0">Check</span>
            <span className="text-foreground font-medium">{checkMeta.checkName}</span>
            <span className="text-muted-foreground/50">
              {checkMeta.windowType === 'STATIC' ? 'snapshot' : 'rolling window'}
            </span>
          </div>
        )}

        {/* Semantics */}
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground w-20 shrink-0">Semantics</span>
          <div className="flex items-center gap-3">
            <span className={cn('inline-flex items-center gap-1', 'text-emerald-500')}>
              <CheckCircle2 className="h-3 w-3" /> Pass
            </span>
            <span className={cn('inline-flex items-center gap-1', 'text-orange-500')}>
              <XCircle className="h-3 w-3" /> Not Yet Met
            </span>
            <span className={cn('inline-flex items-center gap-1', 'text-red-500')}>
              <AlertTriangle className="h-3 w-3" /> Telemetry Missing
            </span>
          </div>
        </div>

        {/* Git handshake */}
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground w-20 shrink-0">Defined in</span>
          <a
            href={editUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-foreground hover:underline"
          >
            <GitBranch className="h-3 w-3" />
            Propose change in Git
            <ExternalLink className="h-2.5 w-2.5 text-muted-foreground" />
          </a>
        </div>
      </div>
    </section>
  );
}
