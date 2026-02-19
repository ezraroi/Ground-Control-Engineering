// apps/api/test/unit/view-layer/celebration-vocabulary.test.ts
// Unit tests for buildCelebrationText — pure view-layer text builder.
//
// Pure function with many branching scenarios (3 tiers × 3 altitudes × context variants).
// Tests verify copy correctness and milestone-awareness for service-level celebrations.

import { describe, it, expect } from 'vitest';
import { buildCelebrationText } from '../../../src/view-layer/celebration-vocabulary.js';

// ═══════════════════════════════════════════════════════════════════════════════
// Tier C peak — Full Mastery
// ═══════════════════════════════════════════════════════════════════════════════

describe('buildCelebrationText — full_mastery', () => {
  it('returns Bowie accent with peak celebration at service altitude', () => {
    const result = buildCelebrationText({
      tier: 'full_mastery',
      altitude: 'service',
    });
    expect(result.text).toContain('Ground Control to Major Tom');
    expect(result.subtitle).toContain('Good flight.');
  });

  it('includes service count at team altitude', () => {
    const result = buildCelebrationText({
      tier: 'full_mastery',
      altitude: 'team',
      servicesCount: 12,
    });
    expect(result.text).toContain('Ground Control to Major Tom');
    expect(result.subtitle).toContain('12 services');
    expect(result.subtitle).toContain('Good flight.');
  });

  it('returns fleet-level celebration at org altitude', () => {
    const result = buildCelebrationText({
      tier: 'full_mastery',
      altitude: 'org',
    });
    expect(result.text).toContain('Ground Control to Major Tom');
    expect(result.subtitle).toContain('Good flight.');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Tier C — Earned Celebration
// ═══════════════════════════════════════════════════════════════════════════════

describe('buildCelebrationText — earned_celebration', () => {
  it('returns warm Tier C close at service altitude without redirect', () => {
    const result = buildCelebrationText({
      tier: 'earned_celebration',
      altitude: 'service',
      coresEarned: 3,
      totalCores: 5,
    });
    expect(result.text).toContain('Ground Control to Major Tom');
    expect(result.subtitle).toBe('Flight Ready. Good flight.');
  });

  it('does not mention remaining cores at service altitude', () => {
    const result = buildCelebrationText({
      tier: 'earned_celebration',
      altitude: 'service',
      coresEarned: 4,
      totalCores: 6,
    });
    expect(result.subtitle).not.toContain('core');
    expect(result.subtitle).toBe('Flight Ready. Good flight.');
  });

  it('includes service count at team altitude', () => {
    const result = buildCelebrationText({
      tier: 'earned_celebration',
      altitude: 'team',
      servicesCount: 8,
    });
    expect(result.subtitle).toContain('8 services');
    expect(result.subtitle).toContain('Good flight.');
  });

  it('includes service count at org altitude', () => {
    const result = buildCelebrationText({
      tier: 'earned_celebration',
      altitude: 'org',
      servicesCount: 200,
    });
    expect(result.subtitle).toContain('200 services');
    expect(result.subtitle).toContain('Good flight.');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Tier B — Crew Encouragement (service: milestone-aware)
// ═══════════════════════════════════════════════════════════════════════════════

describe('buildCelebrationText — crew_encouragement service', () => {
  it('shows only required cores when no optional cores remain', () => {
    const result = buildCelebrationText({
      tier: 'crew_encouragement',
      altitude: 'service',
      coresEarned: 3,
      totalCores: 5,
      requiredCoresRemaining: 2,
    });
    expect(result.text).toBe('All circuits holding steady.');
    expect(result.subtitle).toBe('2 cores for Flight Ready — next waypoint in sight.');
  });

  it('uses singular "core" when only 1 required core remains', () => {
    const result = buildCelebrationText({
      tier: 'crew_encouragement',
      altitude: 'service',
      coresEarned: 3,
      totalCores: 4,
      requiredCoresRemaining: 1,
    });
    expect(result.subtitle).toBe('1 core for Flight Ready — next waypoint in sight.');
  });

  it('distinguishes required and optional when both remain', () => {
    const result = buildCelebrationText({
      tier: 'crew_encouragement',
      altitude: 'service',
      coresEarned: 2,
      totalCores: 5,
      requiredCoresRemaining: 1,
    });
    // totalRemaining = 5 - 2 = 3, required = 1, optional = 2
    expect(result.subtitle).toBe('1 core for Flight Ready. 2 more beyond baseline.');
  });

  it('shows mixed message with plural required and singular optional', () => {
    const result = buildCelebrationText({
      tier: 'crew_encouragement',
      altitude: 'service',
      coresEarned: 2,
      totalCores: 5,
      requiredCoresRemaining: 2,
    });
    // totalRemaining = 5 - 2 = 3, required = 2, optional = 1
    expect(result.subtitle).toBe('2 cores for Flight Ready. 1 more beyond baseline.');
  });

  it('falls back to generic text when zero cores remain (edge case)', () => {
    const result = buildCelebrationText({
      tier: 'crew_encouragement',
      altitude: 'service',
      coresEarned: 5,
      totalCores: 5,
      requiredCoresRemaining: 0,
    });
    expect(result.subtitle).toBe('Vitality nominal — keep building toward Flight Ready.');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Tier B — Crew Encouragement (team/org: regression safety)
// ═══════════════════════════════════════════════════════════════════════════════

describe('buildCelebrationText — crew_encouragement team/org', () => {
  it('shows pre-flight count at team altitude', () => {
    const result = buildCelebrationText({
      tier: 'crew_encouragement',
      altitude: 'team',
      servicesCount: 10,
      preFlightCount: 3,
    });
    expect(result.text).toContain('10 services');
    expect(result.subtitle).toContain('3 services still pre-flight');
  });

  it('uses singular when 1 service is pre-flight', () => {
    const result = buildCelebrationText({
      tier: 'crew_encouragement',
      altitude: 'team',
      servicesCount: 5,
      preFlightCount: 1,
    });
    expect(result.subtitle).toContain('1 service still pre-flight');
  });

  it('shows flight-ready percentage at org altitude', () => {
    const result = buildCelebrationText({
      tier: 'crew_encouragement',
      altitude: 'org',
      flightReadyPct: 72,
    });
    expect(result.text).toBe('Fleet vitality holding steady.');
    expect(result.subtitle).toContain('72%');
    expect(result.subtitle).toContain('Flight Ready');
  });
});
