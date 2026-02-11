// apps/web/src/lib/celebration-tiers.ts
// Tier-to-visual helpers for celebration rendering.
//
// DRY helper so all 4 celebration surfaces share the same logic:
// CockpitHeader, HuddleHeader, VitalityBrief, MissionMapView.

import type { CelebrationTier } from '@ground-control/shared';

/** True for both earned_celebration and full_mastery — Tier C with Bowie accent */
export function isTierC(tier: CelebrationTier): boolean {
  return tier === 'earned_celebration' || tier === 'full_mastery';
}

/** True only for the peak celebration — all circuits nominal + flight ready + all cores earned */
export function isFullMastery(tier: CelebrationTier): boolean {
  return tier === 'full_mastery';
}
