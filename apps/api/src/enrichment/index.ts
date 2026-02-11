// apps/api/src/enrichment/index.ts
// Enrichment module - badge facts, scoring, and supporting components

// Core components
export * from './enricher.js';
export * from './scoring-policy.js';

// Badge evaluators (Phase 3)
export * from './badge-evaluators/index.js';

// Vitality layer (V3)
export * from './vitality-history.js';
export * from './vitality-evaluator.js';
