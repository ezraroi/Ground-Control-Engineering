// apps/web/src/lib/readiness-visuals.ts
// Single source of truth for ReadinessState visual configuration.
// Used by IdentityBar, PillarReadinessStrip, and any future component
// that renders per-ReadinessState colors.
//
// Note: ServicesTable uses ReadinessStatus (uppercase FLIGHT_READY etc.)
// which is a different key space — it has its own local config.

import type { ReadinessState } from '@ground-control/shared';

export interface ReadinessVisualConfig {
  /** Text color class (e.g., badge label) */
  colorClass: string;
  /** Background color class (e.g., badge container, card tint) */
  bgClass: string;
  /** Solid dot/indicator color class */
  dotClass: string;
}

/**
 * Canonical visual config for each ReadinessState.
 * Colors reference --gc-* CSS variables defined in index.css.
 */
export const READINESS_STATE_STYLE: Record<ReadinessState, ReadinessVisualConfig> = {
  flight_ready: {
    colorClass: 'text-[hsl(var(--gc-flight-ready))]',
    bgClass: 'bg-[hsl(var(--gc-flight-ready))]/10',
    dotClass: 'bg-[hsl(var(--gc-flight-ready))]',
  },
  preflight: {
    colorClass: 'text-[hsl(var(--gc-preflight))]',
    bgClass: 'bg-[hsl(var(--gc-preflight))]/10',
    dotClass: 'bg-[hsl(var(--gc-preflight))]',
  },
  telemetry_missing: {
    colorClass: 'text-[hsl(var(--gc-telemetry-missing))]',
    bgClass: 'bg-[hsl(var(--gc-telemetry-missing))]/10',
    dotClass: 'bg-[hsl(var(--gc-telemetry-missing))]',
  },
};
