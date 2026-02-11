// apps/api/test/unit/evidence-org-response-schema.test.ts
// Validates that the org-level evidence response shape matches GetOrgEvidenceResponseSchema
// Reproduces "Response doesn't match the schema" (500) by building the exact controller payload

import { describe, it, expect } from 'vitest';
import { GetOrgEvidenceResponseSchema } from '../../src/api/schemas/flight-deck.js';

/**
 * Exact shape returned by evidence controller for GET /evidence (rule branch)
 */
function buildControllerRuleResponse() {
  const lastEvalTs = new Date().toISOString();
  return {
    target: {
      type: 'rule' as const,
      id: 'runtime_stability_24h',
      title: 'Some implication',
    },
    conclusion: {
      state: 'org',
      stateLabel: 'Org-wide',
      stateDescription: 'Aggregated view across all evaluated services.',
      summary: '0 services affected',
    },
    coverage: {
      evaluatedPct: 0,
      lastEvaluatedAt: lastEvalTs,
      label: 'Evaluation Coverage',
      description: 'Percentage of rules that could be evaluated for this service.',
    },
    signals: [],
    versions: { protocolVersion: 'v1' },
    implication: 'Why it matters',
    remediation: 'How to fix',
    impact: 'HIGH' as const,
    effort: 'MODERATE' as const,
    orgLevel: {
      failingServicesCount: 0,
      sampleServices: [],
    },
  };
}

/**
 * Exact shape returned by evidence controller for GET /evidence (protocol branch)
 */
function buildControllerProtocolResponse() {
  const lastEvalTs = new Date().toISOString();
  return {
    target: {
      type: 'protocol' as const,
      id: 'safety_net',
      title: 'Safety Net',
    },
    conclusion: {
      state: 'org',
      stateLabel: 'Org-wide',
      stateDescription: 'Aggregated view across all evaluated services.',
      summary: '0 services affected',
    },
    coverage: {
      evaluatedPct: 0,
      lastEvaluatedAt: lastEvalTs,
      label: 'Evaluation Coverage',
      description: 'Percentage of rules that could be evaluated for this service.',
    },
    signals: [],
    versions: { protocolVersion: 'v1' },
    implication: undefined,
    remediation: undefined,
    orgLevel: {
      failingServicesCount: 0,
      sampleServices: [],
    },
  };
}

describe('GET /evidence org-level response schema', () => {
  it('validates rule response from controller', () => {
    const payload = buildControllerRuleResponse();
    const parsed = GetOrgEvidenceResponseSchema.safeParse(payload);
    if (!parsed.success) {
      const issues = parsed.error.issues.map(
        (i) => `${i.path.join('.')}: ${i.message}`
      );
      expect.fail(`Response doesn't match schema. Zod issues: ${issues.join('; ')}`);
    }
    expect(parsed.data.target.type).toBe('rule');
    expect(parsed.data.orgLevel).toBeDefined();
  });

  it('validates protocol response from controller', () => {
    const payload = buildControllerProtocolResponse();
    const parsed = GetOrgEvidenceResponseSchema.safeParse(payload);
    if (!parsed.success) {
      const issues = parsed.error.issues.map(
        (i) => `${i.path.join('.')}: ${i.message}`
      );
      expect.fail(`Response doesn't match schema. Zod issues: ${issues.join('; ')}`);
    }
    expect(parsed.data.target.type).toBe('protocol');
  });
});
