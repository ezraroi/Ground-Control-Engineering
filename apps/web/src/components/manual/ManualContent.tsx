// apps/web/src/components/manual/ManualContent.tsx
// Right pane content router — dispatches to target-specific renderers

import type { ManualTarget } from '@/hooks/useFlightManual';
import { useProtocols } from '@/hooks/useProtocols';
import type { PillarConfig, ProtocolDefinition, ProtocolRuleMeta } from '@/lib/api';
import { PillarDefinitionView } from './renderers/PillarDefinition';
import { RulepackDefinitionView } from './renderers/RulepackDefinition';
import { RuleDefinitionView } from './renderers/RuleDefinition';
import { LegendDefinitionView } from './renderers/LegendDefinition';

interface ManualContentProps {
  target: ManualTarget;
}

export function ManualContent({ target }: ManualContentProps) {
  const { getProtocol, getRulepackForRule, protocols } = useProtocols();

  if (target.type === 'legend') {
    return <LegendDefinitionView />;
  }

  const resolved = getProtocol(target);

  if (!resolved) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
        Protocol not found: {target.type}:{target.id}
      </div>
    );
  }

  switch (target.type) {
    case 'pillar':
      return (
        <PillarDefinitionView
          pillar={resolved as PillarConfig}
          rulepacks={protocols.filter(rp => rp.pillarId === target.id)}
        />
      );

    case 'rulepack':
      return <RulepackDefinitionView protocol={resolved as ProtocolDefinition} />;

    case 'rule': {
      const parentRulepack = getRulepackForRule(target.id);
      return (
        <RuleDefinitionView
          rule={resolved as ProtocolRuleMeta}
          parentRulepack={parentRulepack}
        />
      );
    }

    default:
      return null;
  }
}
