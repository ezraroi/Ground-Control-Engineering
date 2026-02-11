// apps/web/src/lib/impact-effort.ts
// Single source of truth for impact/effort display configuration.
// All UI surfaces import from here -- no local badge maps allowed.

import type { ImpactLevel, EffortLevel } from '@ground-control/shared';

interface DisplayConfig {
  label: string;
  colorClass: string;
}

export const IMPACT_CONFIG: Record<ImpactLevel, DisplayConfig> = {
  HIGH:   { label: 'High Impact',   colorClass: 'bg-primary/15 text-primary' },
  MEDIUM: { label: 'Medium Impact', colorClass: 'bg-muted text-muted-foreground' },
  LOW:    { label: 'Low Impact',    colorClass: 'bg-muted/50 text-muted-foreground/70' },
};

export const EFFORT_CONFIG: Record<EffortLevel, DisplayConfig> = {
  SMALL:       { label: 'Small Effort',       colorClass: 'bg-muted text-muted-foreground' },
  MODERATE:    { label: 'Moderate Effort',    colorClass: 'bg-muted text-muted-foreground' },
  SIGNIFICANT: { label: 'Significant Effort', colorClass: 'bg-muted text-muted-foreground' },
};
