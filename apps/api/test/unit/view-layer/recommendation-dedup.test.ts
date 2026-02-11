// apps/api/test/unit/view-layer/recommendation-dedup.test.ts
import { describe, it, expect } from 'vitest';
import {
  buildExclusionSet,
  buildRecommendationKey,
  buildRuleKey,
  buildTelemetryKey,
  buildTelemetryTitle,
  shouldExclude,
} from '../../../src/view-layer/recommendation-dedup.js';

describe('recommendation-dedup', () => {
  describe('buildRuleKey', () => {
    it('builds consistent key from pillar, rulepack, and rule', () => {
      const key = buildRuleKey({
        pillarId: 'ai_readiness',
        rulepackId: 'ai_development_readiness',
        ruleId: 'readme_has_structure',
      });
      expect(key).toBe('ai_readiness:ai_development_readiness:readme_has_structure');
    });

    it('uses _none suffix when ruleId is undefined', () => {
      const key = buildRuleKey({
        pillarId: 'production_health',
        rulepackId: 'safety_net',
        ruleId: undefined,
      });
      expect(key).toBe('production_health:safety_net:_none');
    });
  });

  describe('buildTelemetryKey', () => {
    it('builds telemetry key from missingContextKey', () => {
      const key = buildTelemetryKey('ci:gitlab');
      expect(key).toBe('telemetry:ci:gitlab');
    });

    it('handles simple context keys', () => {
      const key = buildTelemetryKey('ci');
      expect(key).toBe('telemetry:ci');
    });

    it('uses unknown suffix when missingContextKey is undefined', () => {
      const key = buildTelemetryKey(undefined);
      expect(key).toBe('telemetry:unknown');
    });

    it('produces consistent keys for deduplication across rulepacks', () => {
      // Same missingContextKey from different rulepacks should produce same key
      const key1 = buildTelemetryKey('datadog');
      const key2 = buildTelemetryKey('datadog');
      expect(key1).toBe(key2);
      expect(key1).toBe('telemetry:datadog');
    });
  });

  describe('buildTelemetryTitle', () => {
    it('builds title with missingContextKey', () => {
      expect(buildTelemetryTitle('git')).toBe('Connect telemetry: git');
    });

    it('handles composite context keys', () => {
      expect(buildTelemetryTitle('ci:gitlab')).toBe('Connect telemetry: ci:gitlab');
    });

    it('uses unknown for undefined missingContextKey', () => {
      expect(buildTelemetryTitle(undefined)).toBe('Connect telemetry: unknown');
    });

    it('produces consistent titles across views', () => {
      // Same missingContextKey from different sources should produce same title
      const title1 = buildTelemetryTitle('datadog');
      const title2 = buildTelemetryTitle('datadog');
      expect(title1).toBe(title2);
      expect(title1).toBe('Connect telemetry: datadog');
    });
  });

  describe('buildRecommendationKey', () => {
    it('builds telemetry key for UNBLOCK_TELEMETRY', () => {
      const key = buildRecommendationKey('UNBLOCK_TELEMETRY', {
        rulepackId: 'safety_net',
        missingContextKey: 'ci:gitlab',
      });
      expect(key).toBe('telemetry:ci:gitlab');
    });

    it('builds reach_baseline key for REACH_BASELINE', () => {
      const key = buildRecommendationKey('REACH_BASELINE', {
        rulepackId: 'safety_net',
      });
      expect(key).toBe('reach_baseline:safety_net');
    });

    it('builds protect_vitality key for PROTECT_VITALITY', () => {
      const key = buildRecommendationKey('PROTECT_VITALITY', {
        rulepackId: 'ci_stability',
      });
      expect(key).toBe('protect_vitality:ci_stability');
    });

    it('builds reduce_friction key for REDUCE_FRICTION', () => {
      const key = buildRecommendationKey('REDUCE_FRICTION', {
        rulepackId: 'safety_net',
        ruleId: 'probes_configured',
      });
      expect(key).toBe('reduce_friction:safety_net:probes_configured');
    });

    it('builds optimize key for OPTIMIZE', () => {
      const key = buildRecommendationKey('OPTIMIZE', {
        rulepackId: 'safety_net',
        ruleId: 'hpa_configured',
      });
      expect(key).toBe('optimize:safety_net:hpa_configured');
    });

    it('uses unknown for missing ruleId in REDUCE_FRICTION', () => {
      const key = buildRecommendationKey('REDUCE_FRICTION', {
        rulepackId: 'safety_net',
        ruleId: undefined,
      });
      expect(key).toBe('reduce_friction:safety_net:unknown');
    });

    it('uses unknown for missing ruleId in OPTIMIZE', () => {
      const key = buildRecommendationKey('OPTIMIZE', {
        rulepackId: 'safety_net',
      });
      expect(key).toBe('optimize:safety_net:unknown');
    });

    it('uses unknown for missing missingContextKey in UNBLOCK_TELEMETRY', () => {
      const key = buildRecommendationKey('UNBLOCK_TELEMETRY', {
        rulepackId: 'safety_net',
      });
      expect(key).toBe('telemetry:unknown');
    });

    it('produces keys matching parseRecommendationKey expectations', () => {
      // These keys should be parseable by parseRecommendationKey
      expect(buildRecommendationKey('UNBLOCK_TELEMETRY', { rulepackId: 'x', missingContextKey: 'ci' }))
        .toMatch(/^telemetry:/);
      expect(buildRecommendationKey('REACH_BASELINE', { rulepackId: 'x' }))
        .toMatch(/^reach_baseline:/);
      expect(buildRecommendationKey('PROTECT_VITALITY', { rulepackId: 'x' }))
        .toMatch(/^protect_vitality:/);
      expect(buildRecommendationKey('REDUCE_FRICTION', { rulepackId: 'x', ruleId: 'y' }))
        .toMatch(/^reduce_friction:/);
      expect(buildRecommendationKey('OPTIMIZE', { rulepackId: 'x', ruleId: 'y' }))
        .toMatch(/^optimize:/);
    });
  });

  describe('buildExclusionSet', () => {
    it('returns empty set for empty input', () => {
      const set = buildExclusionSet([]);
      expect(set.size).toBe(0);
    });

    it('includes rules with ruleId', () => {
      const set = buildExclusionSet([
        { pillarId: 'p1', rulepackId: 'rp1', ruleId: 'r1' },
        { pillarId: 'p1', rulepackId: 'rp1', ruleId: 'r2' },
      ]);
      expect(set.size).toBe(2);
      expect(set.has('p1:rp1:r1')).toBe(true);
      expect(set.has('p1:rp1:r2')).toBe(true);
    });

    it('skips rules without ruleId', () => {
      const set = buildExclusionSet([
        { pillarId: 'p1', rulepackId: 'rp1', ruleId: undefined },
        { pillarId: 'p1', rulepackId: 'rp1', ruleId: 'r1' },
      ]);
      expect(set.size).toBe(1);
      expect(set.has('p1:rp1:r1')).toBe(true);
    });
  });

  describe('shouldExclude', () => {
    it('returns true when rule is in exclusion set', () => {
      const exclusions = new Set(['p1:rp1:r1']);
      expect(shouldExclude({ pillarId: 'p1', rulepackId: 'rp1', ruleId: 'r1' }, exclusions)).toBe(true);
    });

    it('returns false when rule is NOT in exclusion set', () => {
      const exclusions = new Set(['p1:rp1:r1']);
      expect(shouldExclude({ pillarId: 'p1', rulepackId: 'rp1', ruleId: 'r2' }, exclusions)).toBe(false);
    });

    it('returns false when ruleId is undefined (cannot dedupe without ruleId)', () => {
      const exclusions = new Set(['p1:rp1:_none']);
      expect(shouldExclude({ pillarId: 'p1', rulepackId: 'rp1', ruleId: undefined }, exclusions)).toBe(false);
    });

    it('handles the actual bug case: same rule in baseline and quick wins', () => {
      // This is the exact scenario from the bug report
      const baselineIssues = [
        { pillarId: 'ai_development_readiness', rulepackId: 'ai_development_readiness', ruleId: 'readme_has_structure' },
      ];
      const exclusions = buildExclusionSet(baselineIssues);

      // Same rule trying to appear in quick wins
      const quickWinCandidate = {
        pillarId: 'ai_development_readiness',
        rulepackId: 'ai_development_readiness',
        ruleId: 'readme_has_structure',
      };

      expect(shouldExclude(quickWinCandidate, exclusions)).toBe(true);
    });

    it('allows different rules from same rulepack', () => {
      const baselineIssues = [
        { pillarId: 'ai_development_readiness', rulepackId: 'ai_development_readiness', ruleId: 'readme_has_structure' },
      ];
      const exclusions = buildExclusionSet(baselineIssues);

      // Different rule from same rulepack should NOT be excluded
      const otherRule = {
        pillarId: 'ai_development_readiness',
        rulepackId: 'ai_development_readiness',
        ruleId: 'ai_ide_config_exists',
      };

      expect(shouldExclude(otherRule, exclusions)).toBe(false);
    });
  });
});
