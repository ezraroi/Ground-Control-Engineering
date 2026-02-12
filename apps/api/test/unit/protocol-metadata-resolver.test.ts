// apps/api/test/unit/protocol-metadata-resolver.test.ts
// Unit tests for ProtocolMetadataResolver — signal resolution, badge semantics, achievementType

import { describe, it, expect } from 'vitest';
import { ProtocolMetadataResolver } from '../../src/config/protocol-metadata-resolver.js';
import { CheckRegistry } from '../../src/engine/registries/check-registry.js';
import type { DefinedCheck } from '../../src/domain/interfaces/check.js';
import type { RulepackConfig } from '../../src/domain/interfaces/rulepack.js';
import type { PillarConfig } from '../../src/domain/interfaces/pillar.js';
import { z } from 'zod';

// ─────────────────────────────────────────────────────────────────
// Test fixtures
// ─────────────────────────────────────────────────────────────────

function makeCheck(overrides: Partial<DefinedCheck> = {}): DefinedCheck {
  return {
    id: 'test_check',
    name: 'Test Check',
    windowType: 'STATIC',
    schema: z.object({}),
    run: () => ({ observedValue: true, displayValue: 'yes' }),
    ...overrides,
  };
}

function makeRulepack(overrides: Partial<RulepackConfig> = {}): RulepackConfig {
  return {
    id: 'test_rulepack',
    name: 'Test Rulepack',
    description: 'A test rulepack for unit testing',
    rationale: 'Testing the resolver',
    pillarId: 'test_pillar',
    badge: { type: 'GATEKEEPER', baseline: 'PASS' },
    rules: [
      {
        ruleId: 'test_rule',
        checkId: 'test_check',
        name: 'Test Rule',
        impact: 'HIGH',
        effort: 'SMALL',
        threshold: { field: 'value', operator: 'equals', value: true },
      },
    ],
    ...overrides,
  };
}

const testPillar: PillarConfig = {
  id: 'test_pillar',
  name: 'Test Pillar',
  description: 'A test pillar',
};

// ─────────────────────────────────────────────────────────────────
// Signal source resolution — uses YAML config only
// ─────────────────────────────────────────────────────────────────

describe('ProtocolMetadataResolver', () => {
  describe('signal source resolution', () => {
    it('uses rule.params.contextKey when present', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'param_check' }));

      const rulepack = makeRulepack({
        rules: [{
          ruleId: 'r1',
          checkId: 'param_check',
          name: 'Param Rule',
          impact: 'HIGH',
          effort: 'SMALL',
          params: { contextKey: 'gitops' },
          threshold: { field: 'v', operator: 'gt', value: 0 },
        }],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const protocol = resolver.get('test_rulepack');

      expect(protocol?.evaluation.checks[0].signalSource).toBe('gitops');
    });

    it('falls back to applicableWhen.contextKey when params.contextKey is absent', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'generic_check' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'datadog' },
        rules: [{
          ruleId: 'r1',
          checkId: 'generic_check',
          name: 'Generic Rule',
          impact: 'HIGH',
          effort: 'SMALL',
          threshold: { field: 'v', operator: 'gt', value: 0 },
        }],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const protocol = resolver.get('test_rulepack');

      expect(protocol?.evaluation.checks[0].signalSource).toBe('datadog');
    });

    it('prefers params.contextKey over applicableWhen.contextKey', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'dual_check' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'datadog' },
        rules: [{
          ruleId: 'r1',
          checkId: 'dual_check',
          name: 'Dual Source Rule',
          impact: 'HIGH',
          effort: 'SMALL',
          params: { contextKey: 'ci' },
          threshold: { field: 'v', operator: 'gt', value: 0 },
        }],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const protocol = resolver.get('test_rulepack');

      expect(protocol?.evaluation.checks[0].signalSource).toBe('ci');
    });

    it('returns "unknown" when no signal source can be resolved', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'bare_check' }));

      const rulepack = makeRulepack({
        rules: [{
          ruleId: 'r1',
          checkId: 'bare_check',
          name: 'Bare Rule',
          impact: 'HIGH',
          effort: 'SMALL',
          threshold: { field: 'v', operator: 'gt', value: 0 },
        }],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const protocol = resolver.get('test_rulepack');

      expect(protocol?.evaluation.checks[0].signalSource).toBe('unknown');
    });

    it('deduplicates signal sources across multiple rules', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'check_1' }));
      registry.register(makeCheck({ id: 'check_2' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'ci' },
        rules: [
          { ruleId: 'r1', checkId: 'check_1', name: 'Rule 1', impact: 'HIGH', effort: 'SMALL', threshold: { field: 'v', operator: 'gt', value: 0 } },
          { ruleId: 'r2', checkId: 'check_2', name: 'Rule 2', impact: 'HIGH', effort: 'SMALL', threshold: { field: 'v', operator: 'gt', value: 0 } },
        ],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const protocol = resolver.get('test_rulepack');

      expect(protocol?.evaluation.signalSources).toHaveLength(1);
      expect(protocol?.evaluation.signalSources[0].contextKey).toBe('ci');
    });
  });

  describe('achievementType derivation', () => {
    it('derives CORE when all checks are STATIC', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'static_check', windowType: 'STATIC' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'git' },
        rules: [{ ruleId: 'r1', checkId: 'static_check', name: 'Static Rule', impact: 'HIGH', effort: 'SMALL', threshold: { field: 'v', operator: 'gt', value: 0 } }],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      expect(resolver.get('test_rulepack')?.evaluation.achievementType).toBe('CORE');
    });

    it('derives CIRCUIT when any check is ROLLING', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'static_check', windowType: 'STATIC' }));
      registry.register(makeCheck({ id: 'rolling_check', windowType: 'ROLLING' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'ci' },
        rules: [
          { ruleId: 'r1', checkId: 'static_check', name: 'Static Rule', impact: 'HIGH', effort: 'SMALL', threshold: { field: 'v', operator: 'gt', value: 0 } },
          { ruleId: 'r2', checkId: 'rolling_check', name: 'Rolling Rule', impact: 'HIGH', effort: 'SMALL', threshold: { field: 'v', operator: 'gt', value: 0 } },
        ],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      expect(resolver.get('test_rulepack')?.evaluation.achievementType).toBe('CIRCUIT');
    });
  });

  describe('badge semantics', () => {
    it('generates GATEKEEPER semantics with canonical vocabulary terms', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'gk_check' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'git' },
        badge: { type: 'GATEKEEPER', baseline: 'PASS' },
        rules: [
          { ruleId: 'r1', checkId: 'gk_check', name: 'Blocking', impact: 'HIGH', effort: 'SMALL', blocking: true, threshold: { field: 'v', operator: 'gt', value: 0 } },
          { ruleId: 'r2', checkId: 'gk_check', name: 'Non-blocking', impact: 'LOW', effort: 'SMALL', blocking: false, threshold: { field: 'v', operator: 'gt', value: 0 } },
        ],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const semantics = resolver.get('test_rulepack')?.evaluation.badgeSemantics;

      expect(semantics?.type).toBe('GATEKEEPER');
      expect(semantics?.passDescription).toContain('1'); // 1 blocking rule
      expect(semantics?.notMetDescription).toContain('Not Yet Met');
      expect(semantics?.blockedDescription).toContain('cannot evaluate');
    });

    it('generates LADDER semantics with canonical vocabulary terms', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'ladder_check', windowType: 'ROLLING' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'ci' },
        badge: { type: 'LADDER', baseline: 'BRONZE', thresholds: { gold: 100, silver: 200, bronze: 300 } },
        rules: [
          { ruleId: 'r1', checkId: 'ladder_check', name: 'Speed', impact: 'HIGH', effort: 'MODERATE' },
        ],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const semantics = resolver.get('test_rulepack')?.evaluation.badgeSemantics;

      expect(semantics?.type).toBe('LADDER');
      expect(semantics?.passDescription).toContain('Gold');
      expect(semantics?.passDescription).toContain('100');
      expect(semantics?.notMetDescription).toContain('Not Yet Met');
      expect(semantics?.blockedDescription).toContain('cannot evaluate');
    });
  });

  describe('editUrl generation', () => {
    it('generates a valid GitLab edit URL with master branch', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck());

      const resolver = new ProtocolMetadataResolver(registry, [makeRulepack()], [testPillar]);
      const protocol = resolver.get('test_rulepack');

      expect(protocol?.editUrl).toContain('/-/edit/');
      expect(protocol?.editUrl).toContain('master');
      expect(protocol?.editUrl).toContain('.yaml');
    });
  });

  describe('vitality thresholds', () => {
    it('includes vitalityThresholds for CIRCUIT rulepacks that have them', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'rolling', windowType: 'ROLLING' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'datadog' },
        vitalityThresholds: { degradingAfterHours: 6, downAfterHours: 24 },
        rules: [{ ruleId: 'r1', checkId: 'rolling', name: 'Rolling', impact: 'HIGH', effort: 'SMALL', threshold: { field: 'v', operator: 'gt', value: 0 } }],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const protocol = resolver.get('test_rulepack');

      expect(protocol?.evaluation.vitalityThresholds).toEqual({
        degradingAfterHours: 6,
        downAfterHours: 24,
      });
    });

    it('omits vitalityThresholds for CORE rulepacks', () => {
      const registry = new CheckRegistry();
      registry.register(makeCheck({ id: 'static', windowType: 'STATIC' }));

      const rulepack = makeRulepack({
        applicableWhen: { contextKey: 'git' },
        rules: [{ ruleId: 'r1', checkId: 'static', name: 'Static', impact: 'HIGH', effort: 'SMALL', threshold: { field: 'v', operator: 'gt', value: 0 } }],
      });

      const resolver = new ProtocolMetadataResolver(registry, [rulepack], [testPillar]);
      const protocol = resolver.get('test_rulepack');

      expect(protocol?.evaluation.vitalityThresholds).toBeUndefined();
    });
  });
});
