// apps/web/src/lib/rule-state-visuals.ts
// Single source of truth for rule state visual configuration.
// All UI surfaces import from here — no local RULE_STATE_CONFIG maps allowed.
//
// Semantic Color Mapping (from Product Definition Section 13):
//   pass           → --gc-flight-ready       (teal)
//   not_met        → --gc-preflight          (amber)
//   warn           → yellow-500              (distinct from state colors)
//   missing_signal → --gc-telemetry-missing  (cool gray)

import {
  CheckCircle2,
  Circle,
  CircleSlash,
  AlertTriangle,
} from 'lucide-react';

export interface RuleStateVisualConfig {
  /** Lucide icon component */
  Icon: React.FC<{ className?: string }>;
  /** Text/icon color class using semantic --gc-* CSS variables */
  colorClass: string;
}

/**
 * Canonical visual config for each RuleState value.
 * Colors reference --gc-* CSS variables defined in index.css.
 * Icons are stable — changing them requires updating all surfaces simultaneously.
 */
export const RULE_STATE_CONFIG: Record<string, RuleStateVisualConfig> = {
  pass: {
    Icon: CheckCircle2,
    colorClass: 'text-[hsl(var(--gc-flight-ready))]',
  },
  not_met: {
    Icon: Circle,
    colorClass: 'text-[hsl(var(--gc-preflight))]',
  },
  warn: {
    Icon: AlertTriangle,
    colorClass: 'text-yellow-500',
  },
  missing_signal: {
    Icon: CircleSlash,
    colorClass: 'text-[hsl(var(--gc-telemetry-missing))]',
  },
};

/** Ergonomic accessor — returns the visual config for a given RuleState */
export function getRuleStateVisuals(state: string): RuleStateVisualConfig {
  return RULE_STATE_CONFIG[state] ?? RULE_STATE_CONFIG.not_met;
}
