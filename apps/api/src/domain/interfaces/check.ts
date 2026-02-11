// apps/api/src/domain/interfaces/check.ts
// Check interfaces - the evaluation unit
//
// TRUTH vs MEANING SEPARATION:
// - Check = TRUTH: Measures and returns observed facts (observedValue, displayValue)
// - Rulepack = MEANING: Defines thresholds that determine pass/fail (via ThresholdConfig)
// - Enricher = JUDGMENT: Applies thresholds to measurements to produce badge results
//
// Checks NEVER decide pass/fail. They only measure.

import type { ZodType, z } from 'zod';
import type { EvaluationContext, ErrorKind } from './context.js';

/**
 * Window type - determines data scope and achievement type derivation
 * - STATIC: Point-in-time snapshot (current config state) → derives CORE
 * - ROLLING: Time or event-based window (24h metrics, last N merges) → derives CIRCUIT
 */
export type WindowType = 'STATIC' | 'ROLLING';

/**
 * Blocking status - pre-computed during enrichment
 * Determines how the measurement affects evaluation and mastery:
 * - EVALUABLE: Measurement successful, can apply threshold
 * - BLOCKED: COLLECTOR_FAILED - telemetry missing, blocks mastery
 * - NEUTRAL: NOT_APPLICABLE - excluded from evaluation, never blocks
 */
export type BlockingStatus = 'EVALUABLE' | 'BLOCKED' | 'NEUTRAL';

// ─────────────────────────────────────────────────────────────────
// Evidence V2 - Extended evidence for check results
// ─────────────────────────────────────────────────────────────────

/**
 * A link to an external resource for evidence verification
 * Check authors provide the best verification paths (pipelines, dashboards, repo files, docs)
 */
export interface EvidenceLink {
  /** Human-readable link title */
  title: string;
  /** URL to the resource */
  url: string;
  /** Freeform link type (e.g., 'gitlab', 'datadog', 'docs', 'repo') */
  kind?: string;
  /** Optional note explaining the link's relevance */
  note?: string;
}

/**
 * Extended evidence attached to a check result
 * 
 * This enables the Evidence Drawer's "raw facts + versioning + links" requirements
 * while keeping the system OCP-compliant (check authors own evidence content).
 * 
 * Guidelines for check authors:
 * - `links`: Provide the best verification paths (pipelines, dashboards, repo files, docs)
 * - `raw`: Provide what helps answer "why do you believe this?" and "how do I debug it?"
 *         (window bounds, query used, IDs sampled, response fragments)
 * - Avoid secrets in `raw`
 */
export interface CheckEvidence {
  /** Links to external resources for verification (pipelines, dashboards, docs) */
  links?: EvidenceLink[];
  /** Check-owned debug/provenance object (query details, sampled IDs, window bounds) */
  raw?: Record<string, unknown>;
  /** Optional version marker for evidence structure evolution */
  version?: string;
}

/**
 * Error information when measurement cannot be completed
 * Used when collector failed or context is not applicable
 */
export interface MeasurementError {
  kind: ErrorKind;
  message: string;
  missingContextKey?: string;
}

/**
 * Result of a single check execution - MEASUREMENT ONLY
 * 
 * TRUTH vs MEANING: Check produces measurement (truth), NOT judgment (pass/fail).
 * The threshold from YAML config determines pass/fail at enrichment time.
 */
export interface MeasurementResult {
  /** Raw observed data (for programmatic use and threshold evaluation) */
  observedValue: unknown;
  
  /** Human-readable summary of the observed value (for UI display) */
  displayValue: string;
  
  /** Error information if measurement could not be completed */
  error?: MeasurementError;
  
  /** Evidence V2: Extended evidence for verification and debugging */
  evidence?: CheckEvidence;
}

/**
 * A reusable, typed evaluator that measures without judging
 * 
 * TRUTH vs MEANING: Check measures and returns facts. It does NOT decide pass/fail.
 * Thresholds in YAML config determine what the measurement means.
 * 
 * P = type of params from YAML rulepack (output of schema.parse)
 */
export interface DefinedCheck<P = unknown> {
  /** Unique check ID referenced from YAML */
  id: string;
  
  /** Human-readable name */
  name: string;
  
  /**
   * Window type - determines data scope and achievement type derivation
   * - STATIC: Point-in-time snapshot → derives CORE (permanent)
   * - ROLLING: Time/event window → derives CIRCUIT (temporary)
   */
  windowType: WindowType;
  
  /** Zod schema for runtime validation of YAML params */
  schema: ZodType<P, z.ZodTypeDef, unknown>;
  
  /** Execute the check against the context - returns measurement, NOT judgment */
  run(context: EvaluationContext, params: P): MeasurementResult;
}
