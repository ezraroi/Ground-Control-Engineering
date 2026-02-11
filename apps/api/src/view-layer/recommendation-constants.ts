// apps/api/src/view-layer/recommendation-constants.ts
// Explicit impact/effort for recommendation types that don't derive from rule config.
// These are domain decisions, not UI fallbacks.
//
// Why this exists:
// - UNBLOCK_TELEMETRY recommendations come from missing signals, not rules
// - PROTECT_VITALITY recommendations may aggregate multiple rules
// - These types need explicit impact/effort rather than silent ?? fallbacks

import type { ImpactLevel, EffortLevel } from '../domain/schemas/enums.js';

export const RECOMMENDATION_TYPE_DEFAULTS = {
  UNBLOCK_TELEMETRY: { impact: 'HIGH' as ImpactLevel, effort: 'MODERATE' as EffortLevel },
  PROTECT_VITALITY:  { impact: 'HIGH' as ImpactLevel, effort: 'MODERATE' as EffortLevel },
} as const;
