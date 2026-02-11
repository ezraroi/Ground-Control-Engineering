// apps/api/test/unit/spotlight-brief-schema.test.ts
// Validates that the spotlight brief response shape matches SpotlightBriefResponseSchema
// Reproduces "Response doesn't match the schema" (500) from GET /spotlight/:id/brief

import { describe, it, expect } from 'vitest';
import { SpotlightBriefResponseSchema } from '../../src/api/schemas/spotlight.js';

/** Minimal brief response as returned by the controller (with raw-query timestamp as string) */
function buildControllerBriefResponse() {
  const lastEvalTs = new Date().toISOString();
  return {
    spotlight: {
      id: 'secure-perimeter',
      title: 'Secure the Perimeter',
      description: 'Focus on eliminating production risks.',
      ui: undefined,
    },
    coverage: {
      evaluatedPct: 50,
      lastEvalTs,
      teamsCount: 2,
      servicesCount: 10,
    },
    evidenceSummary: {
      affectedServicesCount: 10,
      evaluatedPct: 50,
      lastEvalTs,
      topProtocols: undefined,
      topChecks: undefined,
    },
    startHere: null,
    protocols: [
      {
        id: 'safety_net',
        name: 'Safety Net',
        description: 'Runtime stability checks',
        servicesOneStepAway: 1,
        topChecks: [
          { ruleId: 'r1', title: 'Check 1', failingServices: 5 },
        ],
      },
    ],
  };
}

describe('GET /spotlight/:id/brief response schema', () => {
  it('validates minimal brief response from controller', () => {
    const payload = buildControllerBriefResponse();
    const parsed = SpotlightBriefResponseSchema.safeParse(payload);
    if (!parsed.success) {
      const issues = parsed.error.issues.map(
        (i) => `${i.path.join('.')}: ${i.message}`
      );
      expect.fail(`Response doesn't match schema. Zod issues: ${issues.join('; ')}`);
    }
    expect(parsed.data.spotlight.id).toBe('secure-perimeter');
    expect(parsed.data.evidenceSummary.lastEvalTs).toBeDefined();
  });
});
