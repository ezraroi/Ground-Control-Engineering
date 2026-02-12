// apps/web/src/components/manual/renderers/RulepackDefinition.tsx
// Core view of Flight Manual — Ambition, Standard, Evaluation, Handshake

import { ExternalLink, GitBranch, Shield, Activity, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ProtocolDefinition } from '@/lib/api';
import { useFlightManual } from '@/hooks/useFlightManual';

interface RulepackDefinitionViewProps {
  protocol: ProtocolDefinition;
}

export function RulepackDefinitionView({ protocol }: RulepackDefinitionViewProps) {
  const { navigateManual } = useFlightManual();
  const { evaluation } = protocol;

  return (
    <div className="space-y-8 max-w-3xl">
      {/* Section: Ambition (Why) */}
      <section>
        <SectionHeader title="Ambition" subtitle="Why this matters" />
        <p className="text-sm text-foreground leading-relaxed">{protocol.description}</p>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed italic">{protocol.rationale}</p>
      </section>

      {/* Section: Standard (What) */}
      <section>
        <SectionHeader title="Standard" subtitle={`${protocol.rules.length} rules`} />
        <div className="space-y-2">
          {protocol.rules.map((rule) => (
            <button
              key={rule.ruleId}
              onClick={() => navigateManual({ type: 'rule', id: rule.ruleId })}
              className="w-full text-left p-3 rounded-md border border-border/50 hover:border-border hover:bg-muted/30 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{rule.name}</span>
                    {rule.blocking === false && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-muted text-muted-foreground font-medium">
                        non-blocking
                      </span>
                    )}
                  </div>
                  {rule.criteria && (
                    <div className="text-xs text-muted-foreground mt-1 font-mono">{rule.criteria}</div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[10px] text-muted-foreground/70">
                  <span>{rule.impact}</span>
                  <span>·</span>
                  <span>{rule.effort}</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Section: Evaluation (How) — system physics */}
      <section>
        <SectionHeader title="Evaluation" subtitle="How this is measured" />
        <div className="space-y-4">
          {/* Achievement type */}
          <div className="flex items-center gap-2">
            {evaluation.achievementType === 'CORE' ? (
              <Shield className="h-4 w-4 text-sky-500" />
            ) : (
              <Activity className="h-4 w-4 text-violet-500" />
            )}
            <span className="text-sm font-medium text-foreground">
              {evaluation.achievementType === 'CORE' ? 'Core Achievement' : 'Circuit (Vitality)'}
            </span>
            <span className="text-xs text-muted-foreground">
              {evaluation.achievementType === 'CORE'
                ? '— permanent once earned'
                : '— must be maintained over time'}
            </span>
          </div>

          {/* Signal sources */}
          <div>
            <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Signal Sources
            </h5>
            <div className="flex flex-wrap gap-2">
              {evaluation.signalSources.map((ss) => (
                <span
                  key={ss.contextKey}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-muted/50 border border-border/50 text-xs text-foreground"
                >
                  {ss.label}
                </span>
              ))}
            </div>
          </div>

          {/* Checks per rule */}
          <div>
            <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Checks
            </h5>
            <div className="space-y-1.5">
              {evaluation.checks.map((check) => {
                const sourceLabel = evaluation.signalSources.find(
                  ss => ss.contextKey === check.signalSource
                )?.label ?? check.signalSource;

                return (
                  <div key={check.ruleId} className="flex items-center gap-2 text-xs">
                    <span className="text-foreground font-medium">{check.checkName}</span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted/50 text-muted-foreground">
                      Reads from {sourceLabel}
                    </span>
                    <span className="text-muted-foreground/50">
                      {check.windowType === 'STATIC' ? 'snapshot' : 'rolling window'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Badge semantics */}
          <div>
            <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Badge Semantics ({evaluation.badgeSemantics.type === 'GATEKEEPER' ? 'Gatekeeper' : 'Ladder'})
            </h5>
            {evaluation.badgeSemantics.type === 'LADDER' && protocol.badge.type === 'LADDER' ? (
              <LadderTiersRow
                thresholds={protocol.badge.thresholds}
                baseline={protocol.badge.baseline}
                blockedDescription={evaluation.badgeSemantics.blockedDescription}
              />
            ) : (
              <div className="space-y-1.5">
                <SemanticRow icon={CheckCircle2} color="text-emerald-500" label="Pass" description={evaluation.badgeSemantics.passDescription} />
                <SemanticRow icon={XCircle} color="text-orange-500" label="Not Yet Met" description={evaluation.badgeSemantics.notMetDescription} />
                <SemanticRow icon={AlertTriangle} color="text-red-500" label="Telemetry Missing" description={evaluation.badgeSemantics.blockedDescription} />
              </div>
            )}
          </div>

          {/* Vitality thresholds (CIRCUIT only) */}
          {evaluation.vitalityThresholds && (
            <div>
              <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Urgency Profile
              </h5>
              <div className="flex gap-4 text-xs">
                <span className="text-amber-500">
                  Degrading after {evaluation.vitalityThresholds.degradingAfterHours}h
                </span>
                <span className="text-red-500">
                  Down after {evaluation.vitalityThresholds.downAfterHours}h
                </span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section: Handshake (Where) — Git link */}
      <section>
        <SectionHeader title="Handshake" subtitle="Where this is defined" />
        <a
          href={protocol.editUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors',
            'border border-border hover:bg-muted',
          )}
        >
          <GitBranch className="h-4 w-4" />
          Propose change in Git
          <ExternalLink className="h-3 w-3 text-muted-foreground" />
        </a>

        {/* Additional links */}
        {protocol.links && protocol.links.length > 0 && (
          <div className="mt-3 space-y-1">
            {protocol.links.map((link, i) => (
              <a
                key={i}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                <ExternalLink className="h-3 w-3" />
                {link.title}
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Shared sub-components
// ─────────────────────────────────────────────────────────────────

function SectionHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex items-baseline gap-2 mb-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </h4>
      {subtitle && (
        <span className="text-[10px] text-muted-foreground/60">{subtitle}</span>
      )}
    </div>
  );
}

function SemanticRow({
  icon: Icon,
  color,
  label,
  description,
}: {
  icon: React.ElementType;
  color: string;
  label: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-2 text-xs">
      <Icon className={cn('h-3.5 w-3.5 mt-0.5 shrink-0', color)} />
      <div>
        <span className="font-medium text-foreground">{label}:</span>{' '}
        <span className="text-muted-foreground">{description}</span>
      </div>
    </div>
  );
}

const TIER_PILL_STYLES: Record<string, string> = {
  GOLD: 'bg-[hsl(var(--gc-tier-gold)/0.2)] text-[hsl(var(--gc-tier-gold))] border-[hsl(var(--gc-tier-gold)/0.3)]',
  SILVER: 'bg-[hsl(var(--gc-tier-silver)/0.2)] text-[hsl(var(--gc-tier-silver))] border-[hsl(var(--gc-tier-silver)/0.3)]',
  BRONZE: 'bg-[hsl(var(--gc-tier-bronze)/0.2)] text-[hsl(var(--gc-tier-bronze))] border-[hsl(var(--gc-tier-bronze)/0.3)]',
};

function LadderTiersRow({
  thresholds,
  baseline,
  blockedDescription,
}: {
  thresholds: { gold: number; silver: number; bronze: number };
  baseline: string;
  blockedDescription: string;
}) {
  const tiers = [
    { name: 'Gold', value: thresholds.gold, style: TIER_PILL_STYLES.GOLD },
    { name: 'Silver', value: thresholds.silver, style: TIER_PILL_STYLES.SILVER },
    { name: 'Bronze', value: thresholds.bronze, style: TIER_PILL_STYLES.BRONZE },
  ];

  return (
    <div className="space-y-2">
      {/* Tier chips */}
      <div className="flex items-center gap-2">
        {tiers.map((tier) => (
          <span
            key={tier.name}
            className={cn(
              'inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs font-medium',
              tier.style,
            )}
          >
            {tier.name}
            <span className="font-mono">≤ {tier.value}</span>
          </span>
        ))}
      </div>

      {/* Baseline requirement */}
      <div className="text-xs text-muted-foreground">
        Baseline: <span className="font-medium text-foreground">{baseline}</span> required for readiness
      </div>

      {/* Telemetry Missing row */}
      <SemanticRow
        icon={AlertTriangle}
        color="text-red-500"
        label="Telemetry Missing"
        description={blockedDescription}
      />
    </div>
  );
}
