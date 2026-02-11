// apps/api/src/domain/celebration.ts
// Pure domain logic for celebration tier resolution.
//
// Altitude-agnostic: works identically at service, team, and org level.
// The caller is responsible for computing the boolean inputs from its context.

import type { CelebrationTier } from './schemas/enums.js';

export interface CelebrationInput {
  /** True when all circuits are in NOMINAL state (no DEGRADING or DOWN) */
  allCircuitsNominal: boolean;
  /** True when readiness is FLIGHT_READY (all required protocols met) */
  isFlightReady: boolean;
  /** True when every available core has been earned */
  allCoresEarned: boolean;
}

/**
 * Resolve the celebration tier from circuit health + readiness + core mastery.
 *
 * Charter v4.0 Tone Model alignment:
 * - null: Any circuit DEGRADING/DOWN → Tier A (Mission Control). No celebration.
 * - crew_encouragement: All NOMINAL, not FLIGHT_READY → Tier B. Warm redirect.
 * - earned_celebration: All NOMINAL AND FLIGHT_READY → Tier C. Bowie accent.
 * - full_mastery: All NOMINAL AND FLIGHT_READY AND all Cores earned → Tier C peak. Bowie accent.
 */
export function resolveCelebrationTier(input: CelebrationInput): CelebrationTier | null {
  if (!input.allCircuitsNominal) return null;
  if (!input.isFlightReady) return 'crew_encouragement';
  return input.allCoresEarned ? 'full_mastery' : 'earned_celebration';
}
