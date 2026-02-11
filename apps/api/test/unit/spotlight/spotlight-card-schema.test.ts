// apps/api/test/unit/spotlight/spotlight-card-schema.test.ts
// Schema tests for SpotlightCardSummary and GetActiveSpotlightResponse

import { describe, it, expect } from 'vitest';
import {
  SpotlightCardSummarySchema,
  GetActiveSpotlightResponseSchema,
  MatchedProtocolSchema,
} from '../../../src/api/schemas/spotlight.js';

describe('SpotlightCardSummarySchema', () => {
  const validPayload = {
    id: 'secure-perimeter',
    title: 'Secure the Perimeter',
    description: 'Prioritize production stability.',
    scope: {
      servicesAffected: 12,
      teamsAffected: 4,
      closestWinsCount: 3,
    },
    startHere: {
      title: 'Restarts hurt user experience',
      action: 'Investigate crash signature and add retry logic',
      impact: 'HIGH',
      effort: 'MODERATE',
      rulepackId: 'safety_net',
      ruleId: 'runtime_stability_24h',
    },
    matchedProtocols: [
      { id: 'safety_net', name: 'Safety Net' },
      { id: 'safe_releases', name: 'Safe Releases' },
    ],
  };

  it('validates a complete payload', () => {
    const result = SpotlightCardSummarySchema.safeParse(validPayload);
    expect(result.success).toBe(true);
  });

  it('validates with startHere=null', () => {
    const result = SpotlightCardSummarySchema.safeParse({
      ...validPayload,
      startHere: null,
    });
    expect(result.success).toBe(true);
  });

  it('validates with optional why field', () => {
    const result = SpotlightCardSummarySchema.safeParse({
      ...validPayload,
      why: 'Without production stability safeguards, incidents cascade.',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.why).toBe('Without production stability safeguards, incidents cascade.');
    }
  });

  it('validates with optional ui field', () => {
    const result = SpotlightCardSummarySchema.safeParse({
      ...validPayload,
      ui: { badgeText: 'Org Focus', badgeIcon: 'shield' },
    });
    expect(result.success).toBe(true);
  });

  it('validates with empty matchedProtocols', () => {
    const result = SpotlightCardSummarySchema.safeParse({
      ...validPayload,
      matchedProtocols: [],
    });
    expect(result.success).toBe(true);
  });

  it('rejects missing required fields', () => {
    const { scope: _, ...noScope } = validPayload;
    const result = SpotlightCardSummarySchema.safeParse(noScope);
    expect(result.success).toBe(false);
  });
});

describe('GetActiveSpotlightResponseSchema', () => {
  it('validates with spotlight=null', () => {
    const result = GetActiveSpotlightResponseSchema.safeParse({ spotlight: null });
    expect(result.success).toBe(true);
  });

  it('validates with full spotlight payload', () => {
    const result = GetActiveSpotlightResponseSchema.safeParse({
      spotlight: {
        id: 'secure-perimeter',
        title: 'Secure the Perimeter',
        description: 'Focus on stability.',
        scope: { servicesAffected: 5, teamsAffected: 2, closestWinsCount: 1 },
        startHere: null,
        matchedProtocols: [{ id: 'safety_net', name: 'Safety Net' }],
      },
    });
    expect(result.success).toBe(true);
  });
});

describe('MatchedProtocolSchema', () => {
  it('validates a protocol entry', () => {
    const result = MatchedProtocolSchema.safeParse({ id: 'safety_net', name: 'Safety Net' });
    expect(result.success).toBe(true);
  });

  it('rejects missing name', () => {
    const result = MatchedProtocolSchema.safeParse({ id: 'safety_net' });
    expect(result.success).toBe(false);
  });
});
