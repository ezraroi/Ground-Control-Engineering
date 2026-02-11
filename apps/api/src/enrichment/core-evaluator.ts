// apps/api/src/enrichment/core-evaluator.ts
// Enrichment Layer - Pure functions for rulepack-level state derivation
//
// SINGLE DERIVATION POINT:
// Rulepack applicability, CoreState, and ProtocolState are all derived here
// from the same truth (check-level blockingStatus). All consumers read these
// derived values — no re-computation of allNeutral/hasBlocked in the view layer.
//
// TRUTH vs MEANING:
// - blockingStatus per check: TRUTH (stamped by Enricher)
// - applicability / CoreState / ProtocolState: MEANING (derived here)

import type { RulepackApplicability } from '../domain/schemas/enums.js';
import type { BlockingStatus } from '../domain/interfaces/check.js';

/**
 * Core achievement state - MEANING derived from applicability + baselineMet
 * 
 * NOT stored in snapshots. Derived from applicability (truth)
 * and baselineMet (truth) at view-time.
 */
export type CoreState = 'earned' | 'not_earned' | 'telemetry_missing' | 'not_applicable';

/**
 * Protocol state - MEANING derived from applicability + baselineMet
 */
export type ProtocolState = 'met' | 'below' | 'telemetry_missing' | 'not_applicable';

/**
 * Derive rulepack-level applicability from check-level blockingStatus.
 * 
 * This is the SINGLE DERIVATION POINT for applicability.
 * Stamped once on RulepackResult during enrichment, consumed everywhere.
 * 
 * Rules:
 * - Empty checks → NOT_APPLICABLE (nothing to evaluate)
 * - All NEUTRAL → NOT_APPLICABLE (service doesn't use this capability)
 * - Any BLOCKED → BLOCKED (telemetry missing)
 * - Otherwise → APPLICABLE (at least one check ran successfully)
 */
export function deriveRulepackApplicability(
  checks: Pick<{ blockingStatus: BlockingStatus }, 'blockingStatus'>[],
): RulepackApplicability {
  if (checks.length === 0) return 'NOT_APPLICABLE';
  if (checks.every(c => c.blockingStatus === 'NEUTRAL')) return 'NOT_APPLICABLE';
  if (checks.some(c => c.blockingStatus === 'BLOCKED')) return 'BLOCKED';
  return 'APPLICABLE';
}

/**
 * Derive CoreState from rulepack applicability and baselineMet.
 * 
 * Pure function that determines the UI state of a Core achievement.
 * This is the PRIMARY function for Core state evaluation.
 * 
 * Priority order:
 * 1. not_applicable - rulepack doesn't apply to this service
 * 2. telemetry_missing - signals not connected, can't evaluate
 * 3. earned - baseline is met, Core is earned
 * 4. not_earned - baseline not met, Core not yet earned
 */
export function deriveCoreState(
  applicability: RulepackApplicability,
  baselineMet: boolean,
): CoreState {
  if (applicability === 'NOT_APPLICABLE') return 'not_applicable';
  if (applicability === 'BLOCKED') return 'telemetry_missing';
  if (baselineMet) return 'earned';
  return 'not_earned';
}

/**
 * Derive ProtocolState from rulepack applicability and baselineMet.
 * 
 * Pure function extracted from FlightDeckAggregator to the enrichment layer.
 * Follows the same pattern as deriveCoreState — single derivation point.
 */
export function deriveProtocolState(
  applicability: RulepackApplicability,
  baselineMet: boolean,
): ProtocolState {
  if (applicability === 'NOT_APPLICABLE') return 'not_applicable';
  if (applicability === 'BLOCKED') return 'telemetry_missing';
  return baselineMet ? 'met' : 'below';
}
