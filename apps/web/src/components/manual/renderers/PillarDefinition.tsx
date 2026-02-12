// apps/web/src/components/manual/renderers/PillarDefinition.tsx
// Pillar view in Flight Manual — description + list of rulepacks

import { BookOpen } from 'lucide-react';
import type { PillarConfig, ProtocolDefinition } from '@/lib/api';
import { useFlightManual } from '@/hooks/useFlightManual';

interface PillarDefinitionViewProps {
  pillar: PillarConfig;
  rulepacks: ProtocolDefinition[];
}

export function PillarDefinitionView({ pillar, rulepacks }: PillarDefinitionViewProps) {
  const { navigateManual } = useFlightManual();

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Header */}
      <div>
        <h3 className="text-lg font-semibold text-foreground">{pillar.name}</h3>
        <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{pillar.description}</p>
      </div>

      {/* Rulepack list */}
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
          Protocols ({rulepacks.length})
        </h4>
        <div className="space-y-2">
          {rulepacks.map((rp) => (
            <button
              key={rp.id}
              onClick={() => navigateManual({ type: 'rulepack', id: rp.id })}
              className="w-full text-left p-3 rounded-md border border-border/50 hover:border-border hover:bg-muted/30 transition-colors group"
            >
              <div className="flex items-start gap-2.5">
                <BookOpen className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0 group-hover:text-foreground transition-colors" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-foreground">{rp.name}</div>
                  <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{rp.description}</div>
                  <div className="flex items-center gap-2 mt-1.5 text-xs text-muted-foreground/70">
                    <span>{rp.evaluation.achievementType === 'CORE' ? 'Core' : 'Circuit'}</span>
                    <span>·</span>
                    <span>{rp.badgeType === 'GATEKEEPER' ? 'Gatekeeper' : 'Ladder'}</span>
                    <span>·</span>
                    <span>{rp.rules.length} rules</span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
