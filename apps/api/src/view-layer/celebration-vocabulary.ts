// apps/api/src/view-layer/celebration-vocabulary.ts
// View-layer text builder for the four-state celebration model.
//
// Maps (tier, altitude, context) → { text, subtitle }
// Follows the vocabulary-provider pattern — backend owns all display text.

import type { CelebrationTier } from '../domain/schemas/enums.js';

export type CelebrationAltitude = 'service' | 'team' | 'org';

export interface CelebrationContext {
  altitude: CelebrationAltitude;
  tier: CelebrationTier;
  /** Service: number of cores earned */
  coresEarned?: number;
  /** Service: total cores available */
  totalCores?: number;
  /** Team/Org: total services with circuits */
  servicesCount?: number;
  /** Team/Org: services still in pre-flight */
  preFlightCount?: number;
  /** Org: percentage of services at Flight Ready (0-100) */
  flightReadyPct?: number;
}

/**
 * Build celebration display text for a given tier + altitude + context.
 *
 * Tier B (crew_encouragement): Warm Mission Control tone. No Bowie.
 * Tier C (earned_celebration): David Bowie accent — "Ground Control to Major Tom: ..."
 * Tier C peak (full_mastery): David Bowie accent — peak celebration, all cores earned.
 */
export function buildCelebrationText(ctx: CelebrationContext): { text: string; subtitle: string } {
  switch (ctx.tier) {
    case 'full_mastery':
      return buildFullMasteryText(ctx);
    case 'earned_celebration':
      return buildEarnedCelebrationText(ctx);
    case 'crew_encouragement':
      return buildCrewEncouragementText(ctx);
  }
}

// ─────────────────────────────────────────────────────────────────
// Tier C peak — Full Mastery (Bowie accent, highest celebration)
// ─────────────────────────────────────────────────────────────────

function buildFullMasteryText(ctx: CelebrationContext): { text: string; subtitle: string } {
  switch (ctx.altitude) {
    case 'service':
      return {
        text: 'Ground Control to Major Tom — commencing countdown, engines on.',
        subtitle: 'Full mastery. Every core earned. Good flight.',
      };
    case 'team':
      return {
        text: 'Ground Control to Major Tom — the stars look very different today.',
        subtitle: `Full mastery across ${ctx.servicesCount ?? 0} services. Good flight.`,
      };
    case 'org':
      return {
        text: 'Ground Control to Major Tom — planet Earth is blue, and there\'s nothing left to do.',
        subtitle: 'Full mastery. The fleet has earned everything. Good flight.',
      };
  }
}

// ─────────────────────────────────────────────────────────────────
// Tier C — Earned Celebration (Bowie accent)
// ─────────────────────────────────────────────────────────────────

function buildEarnedCelebrationText(ctx: CelebrationContext): { text: string; subtitle: string } {
  const coresRemaining = (ctx.totalCores ?? 0) - (ctx.coresEarned ?? 0);

  switch (ctx.altitude) {
    case 'service':
      return {
        text: 'Ground Control to Major Tom — all systems verified.',
        subtitle: coresRemaining > 0
          ? `Flight Ready. ${coresRemaining} core${coresRemaining !== 1 ? 's' : ''} to explore.`
          : 'Flight Ready. Good flight.',
      };
    case 'team':
      return {
        text: 'Ground Control to Major Tom — full orbit.',
        subtitle: `All ${ctx.servicesCount ?? 0} services Flight Ready. Good flight.`,
      };
    case 'org':
      return {
        text: 'Ground Control to Major Tom — the fleet is flying.',
        subtitle: `All ${ctx.servicesCount ?? 0} services Flight Ready. Good flight.`,
      };
  }
}

// ─────────────────────────────────────────────────────────────────
// Tier B — Crew Encouragement (warm, no Bowie)
// ─────────────────────────────────────────────────────────────────

function buildCrewEncouragementText(ctx: CelebrationContext): { text: string; subtitle: string } {
  switch (ctx.altitude) {
    case 'service': {
      const coresRemaining = (ctx.totalCores ?? 0) - (ctx.coresEarned ?? 0);
      return {
        text: 'All circuits holding steady.',
        subtitle: coresRemaining > 0
          ? `${coresRemaining} core${coresRemaining !== 1 ? 's' : ''} to earn — next waypoint in sight.`
          : 'Vitality nominal — keep building toward Flight Ready.',
      };
    }
    case 'team': {
      const preFlightCount = ctx.preFlightCount ?? 0;
      return {
        text: `All circuits nominal across ${ctx.servicesCount ?? 0} services.`,
        subtitle: preFlightCount > 0
          ? `${preFlightCount} service${preFlightCount !== 1 ? 's' : ''} still pre-flight — keep building.`
          : 'Good operational health — keep building.',
      };
    }
    case 'org': {
      const pct = ctx.flightReadyPct ?? 0;
      return {
        text: 'Fleet vitality holding steady.',
        subtitle: `${pct}% of services at Flight Ready — keep building.`,
      };
    }
  }
}
