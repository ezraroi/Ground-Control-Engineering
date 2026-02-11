// apps/api/src/view-layer/index.ts

export * from './readiness-aggregator.js';
export * from './team-console-aggregator.js';
export * from './flight-deck-aggregator.js';
export * from './recommendation-dedup.js';

// Recommendation Kernel: shared predicates and canonical priority
export {
  CANONICAL_PRIORITY,
  needsVitalityProtection,
  isHighImpactLowEffort,
  applyFocusModeBoost,
} from './recommendation-kernel.js';

// V3: Next Best Upgrade selector
export { selectNextBestUpgrade, type SelectOptions, type ReadinessConfig } from './next-best-upgrade/index.js';
