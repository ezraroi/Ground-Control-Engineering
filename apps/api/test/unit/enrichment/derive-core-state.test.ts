// apps/api/test/unit/enrichment/derive-core-state.test.ts
// Unit tests for deriveCoreState() - CoreState derivation from applicability + baselineMet
//
// DOMAIN LOGIC ISOLATION:
// This tests the pure function that defines what CoreState MEANS.
// The function lives in enrichment layer (not view layer) because
// it's domain logic, not view logic.
//
// TRUTH vs MEANING:
// - applicability: TRUTH (derived from check blockingStatus, stamped at enrichment)
// - baselineMet: TRUTH (is the Core earned?)
// - CoreState: MEANING (output, derived at view-time)

import { describe, it, expect } from 'vitest';
import {
  deriveCoreState,
  deriveProtocolState,
  deriveRulepackApplicability,
  type CoreState,
  type ProtocolState,
} from '../../../src/enrichment/core-evaluator.js';
import type { RulepackApplicability } from '../../../src/domain/schemas/enums.js';

describe('deriveRulepackApplicability', () => {
  it('returns NOT_APPLICABLE for empty checks', () => {
    expect(deriveRulepackApplicability([])).toBe('NOT_APPLICABLE');
  });

  it('returns NOT_APPLICABLE when all checks are NEUTRAL', () => {
    expect(deriveRulepackApplicability([
      { blockingStatus: 'NEUTRAL' },
      { blockingStatus: 'NEUTRAL' },
    ])).toBe('NOT_APPLICABLE');
  });

  it('returns BLOCKED when any check is BLOCKED', () => {
    expect(deriveRulepackApplicability([
      { blockingStatus: 'EVALUABLE' },
      { blockingStatus: 'BLOCKED' },
    ])).toBe('BLOCKED');
  });

  it('returns APPLICABLE when checks are EVALUABLE', () => {
    expect(deriveRulepackApplicability([
      { blockingStatus: 'EVALUABLE' },
    ])).toBe('APPLICABLE');
  });

  it('returns APPLICABLE for mixed EVALUABLE and NEUTRAL', () => {
    expect(deriveRulepackApplicability([
      { blockingStatus: 'EVALUABLE' },
      { blockingStatus: 'NEUTRAL' },
    ])).toBe('APPLICABLE');
  });
});

describe('deriveCoreState', () => {
  describe('priority order', () => {
    it('returns not_applicable when rulepack is NOT_APPLICABLE (highest priority)', () => {
      expect(deriveCoreState('NOT_APPLICABLE', true)).toBe('not_applicable');
      expect(deriveCoreState('NOT_APPLICABLE', false)).toBe('not_applicable');
    });

    it('returns telemetry_missing when rulepack is BLOCKED', () => {
      expect(deriveCoreState('BLOCKED', true)).toBe('telemetry_missing');
      expect(deriveCoreState('BLOCKED', false)).toBe('telemetry_missing');
    });

    it('returns earned when APPLICABLE and baseline met', () => {
      expect(deriveCoreState('APPLICABLE', true)).toBe('earned');
    });

    it('returns not_earned when APPLICABLE and baseline not met', () => {
      expect(deriveCoreState('APPLICABLE', false)).toBe('not_earned');
    });
  });

  describe('exhaustive state matrix', () => {
    const testCases: Array<{
      applicability: RulepackApplicability;
      baselineMet: boolean;
      expected: CoreState;
    }> = [
      { applicability: 'APPLICABLE', baselineMet: true, expected: 'earned' },
      { applicability: 'APPLICABLE', baselineMet: false, expected: 'not_earned' },
      { applicability: 'BLOCKED', baselineMet: true, expected: 'telemetry_missing' },
      { applicability: 'BLOCKED', baselineMet: false, expected: 'telemetry_missing' },
      { applicability: 'NOT_APPLICABLE', baselineMet: true, expected: 'not_applicable' },
      { applicability: 'NOT_APPLICABLE', baselineMet: false, expected: 'not_applicable' },
    ];

    it.each(testCases)(
      'returns $expected when applicability=$applicability and baselineMet=$baselineMet',
      ({ applicability, baselineMet, expected }) => {
        expect(deriveCoreState(applicability, baselineMet)).toBe(expected);
      }
    );
  });

  describe('type safety', () => {
    it('returns valid CoreState type', () => {
      const validStates: CoreState[] = ['earned', 'not_earned', 'telemetry_missing', 'not_applicable'];

      expect(validStates).toContain(deriveCoreState('APPLICABLE', true));
      expect(validStates).toContain(deriveCoreState('APPLICABLE', false));
      expect(validStates).toContain(deriveCoreState('BLOCKED', true));
      expect(validStates).toContain(deriveCoreState('NOT_APPLICABLE', false));
    });
  });
});

describe('deriveProtocolState', () => {
  describe('priority order', () => {
    it('returns not_applicable when rulepack is NOT_APPLICABLE', () => {
      expect(deriveProtocolState('NOT_APPLICABLE', true)).toBe('not_applicable');
      expect(deriveProtocolState('NOT_APPLICABLE', false)).toBe('not_applicable');
    });

    it('returns telemetry_missing when rulepack is BLOCKED', () => {
      expect(deriveProtocolState('BLOCKED', true)).toBe('telemetry_missing');
      expect(deriveProtocolState('BLOCKED', false)).toBe('telemetry_missing');
    });

    it('returns met when APPLICABLE and baseline met', () => {
      expect(deriveProtocolState('APPLICABLE', true)).toBe('met');
    });

    it('returns below when APPLICABLE and baseline not met', () => {
      expect(deriveProtocolState('APPLICABLE', false)).toBe('below');
    });
  });

  describe('exhaustive state matrix', () => {
    const testCases: Array<{
      applicability: RulepackApplicability;
      baselineMet: boolean;
      expected: ProtocolState;
    }> = [
      { applicability: 'APPLICABLE', baselineMet: true, expected: 'met' },
      { applicability: 'APPLICABLE', baselineMet: false, expected: 'below' },
      { applicability: 'BLOCKED', baselineMet: true, expected: 'telemetry_missing' },
      { applicability: 'BLOCKED', baselineMet: false, expected: 'telemetry_missing' },
      { applicability: 'NOT_APPLICABLE', baselineMet: true, expected: 'not_applicable' },
      { applicability: 'NOT_APPLICABLE', baselineMet: false, expected: 'not_applicable' },
    ];

    it.each(testCases)(
      'returns $expected when applicability=$applicability and baselineMet=$baselineMet',
      ({ applicability, baselineMet, expected }) => {
        expect(deriveProtocolState(applicability, baselineMet)).toBe(expected);
      }
    );
  });
});
