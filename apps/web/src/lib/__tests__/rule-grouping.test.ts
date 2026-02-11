// apps/web/src/lib/__tests__/rule-grouping.test.ts
// Unit tests for hybrid rule grouping logic
//
// Vitality is determined solely by achievementType === 'CIRCUIT' (derived from check windowType)
// The 'vitality' tag is deprecated and no longer used for classification.

import { describe, it, expect } from 'vitest';
import { groupRules } from '../rule-grouping';
import type { ProtocolRule } from '@ground-control/shared';

// Factory for creating test rules
function createRule(overrides: Partial<ProtocolRule> = {}): ProtocolRule {
  return {
    ruleId: 'test-rule',
    title: 'Test Rule',
    state: 'not_met',
    isBaselineCritical: false,
    ...overrides,
  };
}

describe('groupRules', () => {
  describe('Blockers classification', () => {
    it('classifies rules with isBaselineCritical=true as blockers', () => {
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', isBaselineCritical: true, state: 'not_met' }),
        createRule({ ruleId: 'b', isBaselineCritical: false, state: 'warn' }),
      ];
      
      const result = groupRules(rules, 'CORE');
      
      expect(result.blockers).toHaveLength(1);
      expect(result.blockers[0].ruleId).toBe('a');
      expect(result.optimization).toHaveLength(1);
      expect(result.optimization[0].ruleId).toBe('b');
    });

    it('prioritizes isBaselineCritical over CIRCUIT achievementType', () => {
      // Even in a CIRCUIT rulepack, baseline-critical rules go to blockers
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', isBaselineCritical: true, state: 'not_met' }),
      ];
      
      const result = groupRules(rules, 'CIRCUIT');
      
      expect(result.blockers).toHaveLength(1);
      expect(result.vitality).toHaveLength(0);
    });
  });

  describe('Vitality classification', () => {
    it('classifies all rules in CIRCUIT rulepack as vitality (when not blocking)', () => {
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', tags: [], state: 'not_met' }),
        createRule({ ruleId: 'b', tags: [], state: 'warn' }),
      ];
      
      const result = groupRules(rules, 'CIRCUIT');
      
      expect(result.vitality).toHaveLength(2);
      expect(result.optimization).toHaveLength(0);
    });

    it('classifies CIRCUIT rules as vitality regardless of tags', () => {
      // Tags don't affect vitality classification - only achievementType matters
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', tags: ['faster-recovery'], state: 'not_met' }),
        createRule({ ruleId: 'b', tags: ['cost-efficiency'], state: 'warn' }),
      ];
      
      const result = groupRules(rules, 'CIRCUIT');
      
      expect(result.vitality).toHaveLength(2);
      expect(result.optimization).toHaveLength(0);
    });

    it('classifies CORE rules as optimization (not vitality)', () => {
      // CORE rulepacks don't have vitality rules
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', tags: ['faster-recovery'] }),
        createRule({ ruleId: 'b', tags: [] }),
      ];
      
      const result = groupRules(rules, 'CORE');
      
      expect(result.vitality).toHaveLength(0);
      expect(result.optimization).toHaveLength(2);
    });
  });

  describe('Optimization classification', () => {
    it('classifies remaining non-passing rules as optimization', () => {
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', tags: ['better-dx'], state: 'not_met' }),
        createRule({ ruleId: 'b', tags: ['safer-deploys'], state: 'warn' }),
        createRule({ ruleId: 'c', tags: [], state: 'not_met' }),
      ];
      
      const result = groupRules(rules, 'CORE');
      
      expect(result.optimization).toHaveLength(3);
    });

    it('handles rules with no tags', () => {
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', state: 'not_met' }),
      ];
      
      const result = groupRules(rules, 'CORE');
      
      expect(result.optimization).toHaveLength(1);
    });

    it('handles rules with undefined tags', () => {
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', tags: undefined, state: 'not_met' }),
      ];
      
      const result = groupRules(rules, 'CORE');
      
      expect(result.optimization).toHaveLength(1);
    });

    it('excludes passing rules from all groups', () => {
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', state: 'pass' }),
        createRule({ ruleId: 'b', state: 'pass' }),
      ];
      
      const result = groupRules(rules, 'CORE');
      
      expect(result.blockers).toHaveLength(0);
      expect(result.vitality).toHaveLength(0);
      expect(result.optimization).toHaveLength(0);
    });
  });

  describe('Edge cases', () => {
    it('handles empty rules array', () => {
      const result = groupRules([], 'CORE');
      
      expect(result.blockers).toHaveLength(0);
      expect(result.vitality).toHaveLength(0);
      expect(result.optimization).toHaveLength(0);
    });

    it('handles undefined achievementType (no vitality classification)', () => {
      // Without achievementType, non-passing rules go to optimization (no vitality)
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'a', tags: ['faster-recovery'], state: 'not_met' }),
        createRule({ ruleId: 'b', tags: [], state: 'warn' }),
      ];
      
      const result = groupRules(rules, undefined);
      
      expect(result.vitality).toHaveLength(0);
      expect(result.optimization).toHaveLength(2);
    });

    it('correctly orders rules within groups (maintains original order)', () => {
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'blocker-1', isBaselineCritical: true, state: 'not_met' }),
        createRule({ ruleId: 'opt-1', isBaselineCritical: false, state: 'not_met' }),
        createRule({ ruleId: 'blocker-2', isBaselineCritical: true, state: 'not_met' }),
        createRule({ ruleId: 'opt-2', isBaselineCritical: false, state: 'warn' }),
      ];
      
      const result = groupRules(rules, 'CORE');
      
      expect(result.blockers.map(r => r.ruleId)).toEqual(['blocker-1', 'blocker-2']);
      expect(result.optimization.map(r => r.ruleId)).toEqual(['opt-1', 'opt-2']);
    });

    it('handles mixed classification correctly', () => {
      const rules: ProtocolRule[] = [
        createRule({ ruleId: 'blocker', isBaselineCritical: true, state: 'not_met' }),
        createRule({ ruleId: 'vitality-1', isBaselineCritical: false, state: 'not_met' }),
        createRule({ ruleId: 'vitality-2', isBaselineCritical: false, tags: ['dx'], state: 'warn' }),
      ];
      
      // In a CIRCUIT rulepack, non-blocking rules go to vitality
      const result = groupRules(rules, 'CIRCUIT');
      
      expect(result.blockers).toHaveLength(1);
      expect(result.vitality).toHaveLength(2);
      expect(result.optimization).toHaveLength(0);
      expect(result.blockers[0].ruleId).toBe('blocker');
      expect(result.vitality[0].ruleId).toBe('vitality-1');
      expect(result.vitality[1].ruleId).toBe('vitality-2');
    });
  });
});
