// apps/api/test/unit/config/config-resolver.test.ts
// Unit tests for ConfigResolver - view-time config lookup for truth hydration

import { describe, it, expect } from 'vitest';
import { ConfigResolver } from '../../../src/config/config-resolver.js';
import { createRulepackConfig, createRuleConfig, createTruthCheckResult } from '../../helpers/factories.js';

describe('ConfigResolver', () => {
  describe('constructor', () => {
    it('builds rule index from rulepacks', () => {
      const rulepacks = [createRulepackConfig({
        rules: [createRuleConfig({ name: 'Test Rule Name' })],
      })];
      const resolver = new ConfigResolver(rulepacks);
      
      const rule = resolver.getRule('test-rulepack', 'test-rule');
      expect(rule).toBeDefined();
      expect(rule?.name).toBe('Test Rule Name');
    });

    it('builds rulepack index from rulepacks', () => {
      const rulepacks = [createRulepackConfig({ name: 'Test Rulepack' })];
      const resolver = new ConfigResolver(rulepacks);
      
      const rulepack = resolver.getRulepack('test-rulepack');
      expect(rulepack).toBeDefined();
      expect(rulepack?.name).toBe('Test Rulepack');
    });

    it('handles multiple rulepacks', () => {
      const rulepacks = [
        createRulepackConfig({ id: 'rulepack-a', rules: [createRuleConfig({ ruleId: 'rule-a', checkId: 'check-a' })] }),
        createRulepackConfig({ id: 'rulepack-b', rules: [createRuleConfig({ ruleId: 'rule-b', checkId: 'check-b' })] }),
      ];
      const resolver = new ConfigResolver(rulepacks);
      
      expect(resolver.getRule('rulepack-a', 'rule-a')).toBeDefined();
      expect(resolver.getRule('rulepack-b', 'rule-b')).toBeDefined();
    });
  });

  describe('getRule', () => {
    it('returns rule config for valid rulepackId and ruleId', () => {
      // Arrange: Create rulepack with specific config values we'll assert on
      const rulepacks = [createRulepackConfig({
        rules: [createRuleConfig({
          ruleId: 'test-rule',
          checkId: 'test-check',
          name: 'Test Rule Name',
          implication: 'Test implication text',
          remediation: 'Test remediation text',
          impact: 'HIGH',
          effort: 'SMALL',
          blocking: true,
          tags: ['test-tag', 'another-tag'],
          missingSignalText: 'Connect the test collector',
        })],
      })];
      const resolver = new ConfigResolver(rulepacks);
      
      const rule = resolver.getRule('test-rulepack', 'test-rule');
      
      expect(rule).toEqual(expect.objectContaining({
        ruleId: 'test-rule',
        checkId: 'test-check',
        name: 'Test Rule Name',
        implication: 'Test implication text',
        remediation: 'Test remediation text',
        impact: 'HIGH',
        effort: 'SMALL',
        blocking: true,
        tags: ['test-tag', 'another-tag'],
        missingSignalText: 'Connect the test collector',
      }));
    });

    it('returns undefined for unknown rulepackId', () => {
      const rulepacks = [createRulepackConfig()];
      const resolver = new ConfigResolver(rulepacks);
      
      const rule = resolver.getRule('unknown-rulepack', 'test-rule');
      
      expect(rule).toBeUndefined();
    });

    it('returns undefined for unknown ruleId', () => {
      const rulepacks = [createRulepackConfig()];
      const resolver = new ConfigResolver(rulepacks);
      
      const rule = resolver.getRule('test-rulepack', 'unknown-rule');
      
      expect(rule).toBeUndefined();
    });
  });

  describe('getRuleConfigFields', () => {
    it('extracts config fields from rule', () => {
      // Arrange: Create rulepack with specific config values we'll assert on
      const rulepacks = [createRulepackConfig({
        rules: [createRuleConfig({
          ruleId: 'test-rule',
          checkId: 'test-check',
          name: 'Test Rule Name',
          implication: 'Test implication text',
          remediation: 'Test remediation text',
          impact: 'HIGH',
          effort: 'SMALL',
          blocking: true,
          tags: ['test-tag', 'another-tag'],
          missingSignalText: 'Connect the test collector',
        })],
      })];
      const resolver = new ConfigResolver(rulepacks);
      
      const fields = resolver.getRuleConfigFields('test-rulepack', 'test-rule');
      
      expect(fields).toEqual({
        name: 'Test Rule Name',
        implication: 'Test implication text',
        remediation: 'Test remediation text',
        impact: 'HIGH',
        effort: 'SMALL',
        tags: ['test-tag', 'another-tag'],
        missingSignalText: 'Connect the test collector',
      });
    });

    it('does NOT include blocking (now view-derived from config)', () => {
      const rulepacks = [
        createRulepackConfig({
          rules: [createRuleConfig({ blocking: true })],
        }),
      ];
      const resolver = new ConfigResolver(rulepacks);
      
      const fields = resolver.getRuleConfigFields('test-rulepack', 'test-rule');
      
      // blocking is no longer a config field — affectsBadge is now view-derived from config
      expect(fields).not.toHaveProperty('blocking');
    });

    it('returns undefined for unknown rule (config validated at startup)', () => {
      const rulepacks = [createRulepackConfig()];
      const resolver = new ConfigResolver(rulepacks);
      
      const fields = resolver.getRuleConfigFields('unknown', 'unknown');
      
      expect(fields).toBeUndefined();
    });
  });

  describe('hydrateCheck', () => {
    it('merges truth with config fields', () => {
      // Arrange: Create rulepack with specific config values we'll assert on
      const rulepacks = [createRulepackConfig({
        rules: [createRuleConfig({
          ruleId: 'test-rule',
          checkId: 'test-check',
          name: 'Test Rule Name',
          implication: 'Test implication text',
          remediation: 'Test remediation text',
          impact: 'HIGH',
          effort: 'SMALL',
          blocking: true,
          tags: ['test-tag', 'another-tag'],
          missingSignalText: 'Connect the test collector',
        })],
      })];
      const resolver = new ConfigResolver(rulepacks);
      // Truth check with specific values we'll assert on
      const truthCheck = createTruthCheckResult({
        status: 'NOT_MET',
        observedValue: { value: 42 },
        displayValue: 'Observed value: 42',
      });
      
      const viewCheck = resolver.hydrateCheck(truthCheck);
      
      // Truth fields should be preserved
      expect(viewCheck.ruleId).toBe('test-rule');
      expect(viewCheck.checkId).toBe('test-check');
      expect(viewCheck.status).toBe('NOT_MET');
      expect(viewCheck.observedValue).toEqual({ value: 42 });
      expect(viewCheck.displayValue).toBe('Observed value: 42');
      expect(viewCheck.blockingStatus).toBe('EVALUABLE');
      
      // Config fields should be added
      expect(viewCheck.name).toBe('Test Rule Name');
      expect(viewCheck.implication).toBe('Test implication text');
      expect(viewCheck.remediation).toBe('Test remediation text');
      expect(viewCheck.impact).toBe('HIGH');
      expect(viewCheck.effort).toBe('SMALL');
      expect(viewCheck.tags).toEqual(['test-tag', 'another-tag']);
      expect(viewCheck.missingSignalText).toBe('Connect the test collector');
      // blocking is no longer a config field
      expect(viewCheck).not.toHaveProperty('blocking');
    });

    it('preserves truth when config is not found (graceful degradation)', () => {
      const rulepacks = [createRulepackConfig()];
      const resolver = new ConfigResolver(rulepacks);
      const truthCheck = createTruthCheckResult({
        ruleId: 'unknown-rule',
        rulepackId: 'unknown-rulepack',
        status: 'NOT_MET',
      });
      
      const viewCheck = resolver.hydrateCheck(truthCheck);
      
      // Truth fields should be preserved
      expect(viewCheck.ruleId).toBe('unknown-rule');
      expect(viewCheck.status).toBe('NOT_MET');
      
      // Config fields should be undefined (not present)
      expect(viewCheck.name).toBeUndefined();
      expect(viewCheck.implication).toBeUndefined();
    });

    it('preserves optional truth fields (message, errorKind, etc.)', () => {
      const rulepacks = [createRulepackConfig()];
      const resolver = new ConfigResolver(rulepacks);
      const truthCheck = createTruthCheckResult({
        status: 'ERROR',
        message: 'Custom message',
        errorKind: 'COLLECTOR_FAILED',
        missingContextKey: 'datadog',
        collector: 'datadog',
        evidence: {
          links: [{ title: 'Dashboard', url: 'https://datadog.example.com' }],
          raw: { query: 'test-query' },
        },
      });
      
      const viewCheck = resolver.hydrateCheck(truthCheck);
      
      expect(viewCheck.message).toBe('Custom message');
      expect(viewCheck.errorKind).toBe('COLLECTOR_FAILED');
      expect(viewCheck.missingContextKey).toBe('datadog');
      expect(viewCheck.collector).toBe('datadog');
      expect(viewCheck.evidence?.links).toHaveLength(1);
      expect(viewCheck.evidence?.raw).toEqual({ query: 'test-query' });
    });
  });

  describe('hydrateRulepack', () => {
    it('hydrates all checks in a rulepack result', () => {
      const rulepacks = [
        createRulepackConfig({
          rules: [
            { ruleId: 'rule-1', checkId: 'check-1', name: 'Rule 1 Name', impact: 'HIGH' },
            { ruleId: 'rule-2', checkId: 'check-2', name: 'Rule 2 Name', impact: 'MEDIUM' },
          ],
        }),
      ];
      const resolver = new ConfigResolver(rulepacks);
      
      const rulepackResult = {
        rulepackId: 'test-rulepack',
        pillarId: 'test-pillar',
        badge: {
          rulepackId: 'test-rulepack',
          pillarId: 'test-pillar',
          badgeType: 'GATEKEEPER' as const,
          badgeLevel: 'PASS' as const,
          achievementType: 'CORE' as const,
          baselineRequired: 'PASS',
          baselineMet: true,
        },
        checks: [
          createTruthCheckResult({ ruleId: 'rule-1', checkId: 'check-1', status: 'PASS' }),
          createTruthCheckResult({ ruleId: 'rule-2', checkId: 'check-2', status: 'NOT_MET' }),
        ],
      };
      
      const viewRulepack = resolver.hydrateRulepack(rulepackResult);
      
      expect(viewRulepack.checks).toHaveLength(2);
      expect(viewRulepack.checks[0].name).toBe('Rule 1 Name');
      expect(viewRulepack.checks[0].impact).toBe('HIGH');
      expect(viewRulepack.checks[1].name).toBe('Rule 2 Name');
      expect(viewRulepack.checks[1].impact).toBe('MEDIUM');
    });

    it('preserves rulepack-level fields', () => {
      const rulepacks = [createRulepackConfig()];
      const resolver = new ConfigResolver(rulepacks);
      
      const rulepackResult = {
        rulepackId: 'test-rulepack',
        pillarId: 'test-pillar',
        badge: {
          rulepackId: 'test-rulepack',
          pillarId: 'test-pillar',
          badgeType: 'GATEKEEPER' as const,
          badgeLevel: 'NOT_MET' as const,
          achievementType: 'CORE' as const,
          baselineRequired: 'PASS',
          baselineMet: false,
          rationale: 'One or more checks failed',
        },
        checks: [createTruthCheckResult()],
      };
      
      const viewRulepack = resolver.hydrateRulepack(rulepackResult);
      
      expect(viewRulepack.rulepackId).toBe('test-rulepack');
      expect(viewRulepack.pillarId).toBe('test-pillar');
      expect(viewRulepack.badge.badgeLevel).toBe('NOT_MET');
      expect(viewRulepack.badge.rationale).toBe('One or more checks failed');
    });
  });

  describe('hydrateRulepacks', () => {
    it('hydrates array of rulepack results', () => {
      const rulepacks = [
        createRulepackConfig({ id: 'rulepack-a', rules: [{ ruleId: 'rule-a', checkId: 'check-a', name: 'Rule A' }] }),
        createRulepackConfig({ id: 'rulepack-b', rules: [{ ruleId: 'rule-b', checkId: 'check-b', name: 'Rule B' }] }),
      ];
      const resolver = new ConfigResolver(rulepacks);
      
      const results = [
        {
          rulepackId: 'rulepack-a',
          pillarId: 'test-pillar',
          badge: { rulepackId: 'rulepack-a', pillarId: 'test-pillar', badgeType: 'GATEKEEPER' as const, badgeLevel: 'PASS' as const, achievementType: 'CORE' as const, baselineRequired: 'PASS', baselineMet: true },
          checks: [createTruthCheckResult({ ruleId: 'rule-a', checkId: 'check-a', rulepackId: 'rulepack-a' })],
        },
        {
          rulepackId: 'rulepack-b',
          pillarId: 'test-pillar',
          badge: { rulepackId: 'rulepack-b', pillarId: 'test-pillar', badgeType: 'GATEKEEPER' as const, badgeLevel: 'PASS' as const, achievementType: 'CORE' as const, baselineRequired: 'PASS', baselineMet: true },
          checks: [createTruthCheckResult({ ruleId: 'rule-b', checkId: 'check-b', rulepackId: 'rulepack-b' })],
        },
      ];
      
      const viewResults = resolver.hydrateRulepacks(results);
      
      expect(viewResults).toHaveLength(2);
      expect(viewResults[0].checks[0].name).toBe('Rule A');
      expect(viewResults[1].checks[0].name).toBe('Rule B');
    });
  });

  describe('edge cases', () => {
    it('handles empty rulepacks array', () => {
      const resolver = new ConfigResolver([]);
      
      const rule = resolver.getRule('any', 'any');
      
      expect(rule).toBeUndefined();
    });

    it('handles rulepack with no rules', () => {
      const rulepacks = [createRulepackConfig({ rules: [] })];
      const resolver = new ConfigResolver(rulepacks);
      
      const rulepack = resolver.getRulepack('test-rulepack');
      expect(rulepack).toBeDefined();
      
      const rule = resolver.getRule('test-rulepack', 'any-rule');
      expect(rule).toBeUndefined();
    });

    it('handles duplicate ruleIds across rulepacks (last wins)', () => {
      // This tests the lookup key uniqueness: "rulepackId:ruleId"
      const rulepacks = [
        createRulepackConfig({ 
          id: 'rulepack-a', 
          rules: [{ ruleId: 'shared-rule', checkId: 'check-a', name: 'From A' }],
        }),
        createRulepackConfig({ 
          id: 'rulepack-b', 
          rules: [{ ruleId: 'shared-rule', checkId: 'check-b', name: 'From B' }],
        }),
      ];
      const resolver = new ConfigResolver(rulepacks);
      
      // Each rulepack:rule combination should be unique
      const ruleA = resolver.getRule('rulepack-a', 'shared-rule');
      const ruleB = resolver.getRule('rulepack-b', 'shared-rule');
      
      expect(ruleA?.name).toBe('From A');
      expect(ruleB?.name).toBe('From B');
    });
  });
});
