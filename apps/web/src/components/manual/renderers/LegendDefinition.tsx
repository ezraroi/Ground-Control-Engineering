// apps/web/src/components/manual/renderers/LegendDefinition.tsx
// Legend tab — visually calibrated vocabulary with actual UI tokens

import { cn } from '@/lib/utils';
import { useVocabulary } from '@/hooks/useConfig';
import { AchievementBadge } from '@/components/shared/AchievementBadge';
import { BadgePill } from '@/components/shared/BadgePill';
import { READINESS_STATE_STYLE } from '@/lib/readiness-visuals';
import { RECOMMENDATION_TYPE_CONFIG } from '@/lib/recommendation-visuals';
import type { ReadinessState } from '@ground-control/shared';

interface VocabularyEntry {
  id: string;
  label: string;
  description: string;
}

export function LegendDefinitionView() {
  const { data: vocabulary, isLoading } = useVocabulary();

  if (isLoading || !vocabulary) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
        Loading vocabulary…
      </div>
    );
  }

  return (
    <div className="space-y-2 max-w-3xl">
      <div>
        <h3 className="text-lg font-semibold text-foreground">Legend</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Shared vocabulary used across Ground Control. Every label, state, and category below
          appears in the interface with the meaning defined here.
        </p>
      </div>

      {/* Readiness States — colored dots */}
      <LegendSection title="Readiness States" defaultOpen>
        <div className="space-y-2">
          {vocabulary.readinessStates.map((entry: VocabularyEntry) => {
            const style = READINESS_STATE_STYLE[entry.id as ReadinessState];
            return (
              <div key={entry.id} className="flex items-start gap-3">
                <span className={cn('mt-1.5 h-2.5 w-2.5 rounded-full shrink-0', style?.dotClass)} />
                <div>
                  <span className={cn('text-sm font-medium', style?.colorClass)}>{entry.label}</span>
                  <p className="text-sm text-muted-foreground">{entry.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </LegendSection>

      {/* Badge Types — BadgePill inline */}
      <LegendSection title="Badge Types" defaultOpen>
        <div className="space-y-3">
          {vocabulary.badgeTypes.map((entry: VocabularyEntry) => (
            <div key={entry.id} className="flex items-start gap-3">
              <BadgePill
                badgeType={entry.id as 'GATEKEEPER' | 'LADDER'}
                badgeLevel={entry.id === 'LADDER' ? 'GOLD' : 'PASS'}
                size="sm"
              />
              <div>
                <span className="text-sm font-medium text-foreground">{entry.label}</span>
                <p className="text-sm text-muted-foreground">{entry.description}</p>
              </div>
            </div>
          ))}
        </div>
      </LegendSection>

      {/* Achievement Types — AchievementBadge inline */}
      <LegendSection title="Achievement Types" defaultOpen>
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <AchievementBadge achievementType="CORE" />
            <div>
              <span className="text-sm font-medium text-foreground">Core</span>
              <p className="text-sm text-muted-foreground">Permanent achievement — once earned, always earned.</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <AchievementBadge achievementType="CIRCUIT" />
            <div>
              <span className="text-sm font-medium text-foreground">Circuit</span>
              <p className="text-sm text-muted-foreground">Vitality indicator — must be maintained over time.</p>
            </div>
          </div>
        </div>
      </LegendSection>

      {/* Check Statuses — colored indicator dots */}
      <LegendSection title="Check Statuses" defaultOpen>
        <div className="space-y-2">
          {vocabulary.checkStatuses.map((entry: VocabularyEntry) => {
            const dotColor = CHECK_STATUS_DOTS[entry.id] ?? 'bg-muted-foreground';
            return (
              <div key={entry.id} className="flex items-start gap-3">
                <span className={cn('mt-1.5 h-2.5 w-2.5 rounded-full shrink-0', dotColor)} />
                <div>
                  <span className="text-sm font-medium text-foreground">{entry.label}</span>
                  <p className="text-sm text-muted-foreground">{entry.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </LegendSection>

      {/* Upgrade Types — recommendation icons + colors */}
      <LegendSection title="Upgrade Types" defaultOpen>
        <div className="space-y-2">
          {vocabulary.upgradeTypes.map((entry: VocabularyEntry) => {
            const config = RECOMMENDATION_TYPE_CONFIG[entry.id as keyof typeof RECOMMENDATION_TYPE_CONFIG];
            const Icon = config?.icon;
            return (
              <div key={entry.id} className="flex items-start gap-3">
                {Icon && <Icon className={cn('h-4 w-4 mt-0.5 shrink-0', config.textColor)} />}
                <div>
                  <span className={cn('text-sm font-medium', config?.textColor)}>{entry.label}</span>
                  <p className="text-sm text-muted-foreground">{entry.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </LegendSection>

      {/* Text-only sections — collapsible */}
      <LegendSection title="Circuit States">
        <TextVocabularyList entries={vocabulary.circuitStates} />
      </LegendSection>

      <LegendSection title="Core States">
        <TextVocabularyList entries={vocabulary.coreStates} />
      </LegendSection>

      <LegendSection title="Protocol States">
        <TextVocabularyList entries={vocabulary.protocolStates} />
      </LegendSection>

      <LegendSection title="Impact Levels">
        <TextVocabularyList entries={vocabulary.impactLevels} />
      </LegendSection>

      <LegendSection title="Effort Levels">
        <TextVocabularyList entries={vocabulary.effortLevels} />
      </LegendSection>

      {vocabulary.evidenceConclusionStates && (
        <LegendSection title="Evidence Conclusions">
          <TextVocabularyList entries={vocabulary.evidenceConclusionStates} />
        </LegendSection>
      )}

      {/* Signal Labels — monospace context keys */}
      {vocabulary.signalLabels && vocabulary.signalLabels.length > 0 && (
        <LegendSection title="Signal Labels">
          <div className="space-y-1.5">
            {vocabulary.signalLabels.map((sl: { contextKey: string; label: string }) => (
              <div key={sl.contextKey} className="flex items-baseline gap-3 text-sm">
                <span className="font-mono text-xs text-muted-foreground w-24 shrink-0">{sl.contextKey}</span>
                <span className="text-foreground">{sl.label}</span>
              </div>
            ))}
          </div>
        </LegendSection>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Check status dot colors
// ─────────────────────────────────────────────────────────────────

const CHECK_STATUS_DOTS: Record<string, string> = {
  PASS: 'bg-emerald-500',
  NOT_MET: 'bg-orange-500',
  WARN: 'bg-amber-500',
  ERROR: 'bg-red-500',
};

// ─────────────────────────────────────────────────────────────────
// Collapsible section using native details/summary
// ─────────────────────────────────────────────────────────────────

function LegendSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen || undefined} className="group">
      <summary className="cursor-pointer list-none flex items-center gap-2 py-2 select-none">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground group-open:text-foreground transition-colors">
          {title}
        </span>
        <span className="text-[10px] text-muted-foreground/50 group-open:rotate-90 transition-transform">▶</span>
      </summary>
      <div className="pb-2 pl-1">
        {children}
      </div>
    </details>
  );
}

// ─────────────────────────────────────────────────────────────────
// Plain text vocabulary list (for secondary sections)
// ─────────────────────────────────────────────────────────────────

function TextVocabularyList({ entries }: { entries: VocabularyEntry[] }) {
  return (
    <div className="space-y-2">
      {entries.map((entry) => (
        <div key={entry.id} className="flex items-start gap-3">
          <span className="text-sm font-medium text-foreground min-w-[120px] shrink-0">
            {entry.label}
          </span>
          <span className="text-sm text-muted-foreground">{entry.description}</span>
        </div>
      ))}
    </div>
  );
}
