// apps/web/src/lib/momentum-visuals.ts
// Single source of truth for momentum/trajectory visual configuration.
// All UI surfaces import from here — no local icon, color, or size overrides allowed.
//
// Pattern mirrors recommendation-visuals.ts and impact-effort.ts.
// Colors reference --gc-trajectory* CSS variables defined in index.css.

import { TrendingUp } from 'lucide-react';
import type { MomentumTrend } from '@ground-control/shared';

// ── Canonical icon ──────────────────────────────────────────────

/** The one icon used for trajectory across every view */
export const TRAJECTORY_ICON = TrendingUp;

// ── Section label ───────────────────────────────────────────────

/** Section header text used wherever trajectory is labelled */
export const TRAJECTORY_SECTION_LABEL = 'Trajectory';

// ── Sparkline dimensions (locked per variant) ───────────────────

interface SparklineSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Canonical sparkline dimensions per MomentumDisplay variant.
 *
 * full   — service cockpit, team huddle (detail contexts)
 * visual — org summary (shape + direction word)
 * spark  — team rows, service table rows (compact contexts)
 */
export const SPARKLINE_SIZES = {
  full:   { width: 100, height: 28 } satisfies SparklineSize,
  visual: { width: 120, height: 28 } satisfies SparklineSize,
  spark:  { width: 60,  height: 20 } satisfies SparklineSize,
} as const;

// ── Sparkline stroke color ──────────────────────────────────────

/** Semantic sparkline stroke — references --gc-trajectory CSS variable */
export const SPARKLINE_COLOR = 'hsl(var(--gc-trajectory))';

// ── Trend arrow ─────────────────────────────────────────────────

/** Unicode trend arrow for spark variant */
export function trendArrow(trend: MomentumTrend): string {
  switch (trend) {
    case 'up': return '↑';
    case 'down': return '↓';
    case 'flat': return '→';
  }
}

// ── Trend color ─────────────────────────────────────────────────

/**
 * Trend color class (P-M6: no alarm state — declining uses neutral, not amber/red)
 * References --gc-trajectory* CSS variables for semantic consistency.
 */
export function getTrendColor(trend: MomentumTrend): string {
  switch (trend) {
    case 'up':
      return 'text-[hsl(var(--gc-trajectory))]';
    case 'down':
    case 'flat':
      return 'text-[hsl(var(--gc-trajectory-muted))]';
  }
}
