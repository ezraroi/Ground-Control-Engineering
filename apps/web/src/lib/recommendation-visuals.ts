// apps/web/src/lib/recommendation-visuals.ts
// Single source of truth for recommendation type visual configuration.
// All UI surfaces import from here — no local TYPE_CONFIG maps allowed.
//
// Semantic Color Mapping:
//   PROTECT_VITALITY  → --gc-rec-vitality  (amber, from --gc-degrading)
//   UNBLOCK_TELEMETRY → --gc-rec-telemetry (gray, from --gc-telemetry-missing)
//   REACH_BASELINE    → --gc-rec-baseline  (warm amber, from --gc-preflight)
//   REDUCE_FRICTION   → --gc-rec-friction  (calm blue, distinct from state colors)
//   OPTIMIZE          → --gc-rec-optimize  (muted violet, lowest priority)

import {
  ShieldAlert,
  Signal,
  Target,
  Wrench,
  Lightbulb,
} from 'lucide-react';
import type { UpgradeType } from '@ground-control/shared';

export interface RecommendationVisualConfig {
  /** Lucide icon component */
  icon: React.FC<{ className?: string }>;
  /** Text color class (e.g., type badge label) */
  textColor: string;
  /** Background color class (e.g., icon container, card tint) */
  bgColor: string;
  /** Border color class (e.g., card border accent) */
  borderColor: string;
}

/**
 * Canonical visual config for each UpgradeType.
 * Colors reference --gc-rec-* CSS variables defined in index.css.
 * Icons are stable — changing them requires updating all surfaces simultaneously.
 */
export const RECOMMENDATION_TYPE_CONFIG: Record<UpgradeType, RecommendationVisualConfig> = {
  PROTECT_VITALITY: {
    icon: ShieldAlert,
    textColor: 'text-[hsl(var(--gc-rec-vitality))]',
    bgColor: 'bg-[hsl(var(--gc-rec-vitality))]/10',
    borderColor: 'border-[hsl(var(--gc-rec-vitality))]/50',
  },
  UNBLOCK_TELEMETRY: {
    icon: Signal,
    textColor: 'text-[hsl(var(--gc-rec-telemetry))]',
    bgColor: 'bg-[hsl(var(--gc-rec-telemetry))]/10',
    borderColor: 'border-[hsl(var(--gc-rec-telemetry))]/50',
  },
  REACH_BASELINE: {
    icon: Target,
    textColor: 'text-[hsl(var(--gc-rec-baseline))]',
    bgColor: 'bg-[hsl(var(--gc-rec-baseline))]/10',
    borderColor: 'border-[hsl(var(--gc-rec-baseline))]/50',
  },
  REDUCE_FRICTION: {
    icon: Wrench,
    textColor: 'text-[hsl(var(--gc-rec-friction))]',
    bgColor: 'bg-[hsl(var(--gc-rec-friction))]/10',
    borderColor: 'border-[hsl(var(--gc-rec-friction))]/50',
  },
  OPTIMIZE: {
    icon: Lightbulb,
    textColor: 'text-[hsl(var(--gc-rec-optimize))]',
    bgColor: 'bg-[hsl(var(--gc-rec-optimize))]/10',
    borderColor: 'border-[hsl(var(--gc-rec-optimize))]/50',
  },
};

/** Ergonomic accessor — returns the visual config for a given UpgradeType */
export function getRecommendationVisuals(type: UpgradeType): RecommendationVisualConfig {
  return RECOMMENDATION_TYPE_CONFIG[type];
}
