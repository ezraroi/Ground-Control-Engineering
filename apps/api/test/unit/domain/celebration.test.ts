// apps/api/test/unit/domain/celebration.test.ts
// Unit tests for resolveCelebrationTier — pure domain logic.
//
// Four-state model (Charter v4.0 Tone Model):
// - null: circuits degrading/down → no celebration
// - crew_encouragement: all nominal, not flight ready → Tier B
// - earned_celebration: all nominal AND flight ready, but not all cores earned → Tier C
// - full_mastery: all nominal AND flight ready AND all cores earned → Tier C peak

import { describe, it, expect } from 'vitest';
import { resolveCelebrationTier } from '../../../src/domain/celebration.js';

describe('resolveCelebrationTier', () => {
  // ─── Tier A: No celebration ──────────────────────────────────
  it('returns null when circuits are not all nominal', () => {
    const result = resolveCelebrationTier({
      allCircuitsNominal: false,
      isFlightReady: false,
      allCoresEarned: false,
    });
    expect(result).toBeNull();
  });

  it('returns null when circuits are not nominal even if flight ready and all cores earned', () => {
    const result = resolveCelebrationTier({
      allCircuitsNominal: false,
      isFlightReady: true,
      allCoresEarned: true,
    });
    expect(result).toBeNull();
  });

  // ─── Tier B: Crew Encouragement ──────────────────────────────
  it('returns crew_encouragement when all nominal but not flight ready', () => {
    const result = resolveCelebrationTier({
      allCircuitsNominal: true,
      isFlightReady: false,
      allCoresEarned: false,
    });
    expect(result).toBe('crew_encouragement');
  });

  it('returns crew_encouragement when all nominal, not flight ready, even with all cores earned', () => {
    const result = resolveCelebrationTier({
      allCircuitsNominal: true,
      isFlightReady: false,
      allCoresEarned: true,
    });
    expect(result).toBe('crew_encouragement');
  });

  // ─── Tier C: Earned Celebration ──────────────────────────────
  it('returns earned_celebration when all nominal AND flight ready but not all cores earned', () => {
    const result = resolveCelebrationTier({
      allCircuitsNominal: true,
      isFlightReady: true,
      allCoresEarned: false,
    });
    expect(result).toBe('earned_celebration');
  });

  // ─── Tier C peak: Full Mastery ───────────────────────────────
  it('returns full_mastery when all nominal AND flight ready AND all cores earned', () => {
    const result = resolveCelebrationTier({
      allCircuitsNominal: true,
      isFlightReady: true,
      allCoresEarned: true,
    });
    expect(result).toBe('full_mastery');
  });
});
