// apps/api/src/view-layer/next-best-upgrade/index.ts
// Public API for the Next Best Upgrade algorithm

// Main algorithm export
export { selectNextBestUpgrade } from './algorithm.js';

// Type exports
export type { 
  ReadinessConfig, 
  SelectOptions, 
  RawCandidate, 
  ScoredCandidate,
  SpotlightMatchResult,
  ScoreOptions,
  GenerateCandidatesOptions,
} from './types.js';

// Pure function exports (for unit testing)
export {
  needsVitalityProtection,
  isBlockingTelemetryForBaseline,
  computeAnyCircuitNeedsProtection,
  calculateBaseLeverage,
  calculateConfidenceWeight,
  calculateMultipliers,
  compareCandidates,
  scoresEffectivelyEqual,
  matchCandidateToSpotlight,
  isServiceTelemetryMissing,
} from './pure-functions.js';
