// apps/api/test/unit/spotlight/spotlight-loader.test.ts
// Unit tests for spotlight semantic validation (loadSpotlights cross-validation)

import { describe, it, expect } from 'vitest';
import {
  validateSpotlightSemantics,
  buildConfigIndexes,
  type ConfigIndexes,
} from '../../../src/config/loader.js';
import type { SpotlightConfig } from '../../../src/config/spotlight-schemas.js';
import type { PillarConfig } from '../../../src/domain/interfaces/pillar.js';
import type { RulepackConfig } from '../../../src/domain/interfaces/rulepack.js';

// Helper to create minimal valid spotlight
function createSpotlight(overrides: Partial<SpotlightConfig> = {}): SpotlightConfig {
  return {
    id: 'test-spotlight',
    title: 'Test Spotlight',
    description: 'Test description',
    enabled: false,
    multiplier: 1.5,
    matchAny: { pillarIds: ['production_health'] },
    ...overrides,
  };
}

// Helper to create minimal valid indexes
function createIndexes(overrides: Partial<ConfigIndexes> = {}): ConfigIndexes {
  return {
    pillarIds: new Set(['production_health', 'delivery_confidence']),
    rulepackIds: new Set(['safety_net', 'ci_performance']),
    globalRuleIds: new Set(['runtime_stability_24h', 'deployment_speed_p90']),
    allTags: new Set(['stability', 'ci-cd']),
    ...overrides,
  };
}

describe('validateSpotlightSemantics', () => {
  describe('multiple spotlights enabled', () => {
    it('passes when no spotlights are enabled', () => {
      const spotlights = [
        createSpotlight({ id: 'spotlight-1', enabled: false }),
        createSpotlight({ id: 'spotlight-2', enabled: false }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('passes when exactly one spotlight is enabled', () => {
      const spotlights = [
        createSpotlight({ id: 'spotlight-1', enabled: true }),
        createSpotlight({ id: 'spotlight-2', enabled: false }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('throws when multiple spotlights are enabled', () => {
      const spotlights = [
        createSpotlight({ id: 'spotlight-1', enabled: true }),
        createSpotlight({ id: 'spotlight-2', enabled: true }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).toThrow(
        'Multiple spotlights enabled: ["spotlight-1", "spotlight-2"]. Only one spotlight may be enabled at a time.'
      );
    });

    it('throws with all enabled spotlight IDs in error message', () => {
      const spotlights = [
        createSpotlight({ id: 'alpha', enabled: true }),
        createSpotlight({ id: 'beta', enabled: true }),
        createSpotlight({ id: 'gamma', enabled: true }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).toThrow(
        /\["alpha", "beta", "gamma"\]/
      );
    });
  });

  describe('pillarIds validation', () => {
    it('passes when pillarId exists in config', () => {
      const spotlights = [
        createSpotlight({ matchAny: { pillarIds: ['production_health'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('passes with multiple valid pillarIds', () => {
      const spotlights = [
        createSpotlight({ matchAny: { pillarIds: ['production_health', 'delivery_confidence'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('throws when pillarId does not exist', () => {
      const spotlights = [
        createSpotlight({ id: 'my-spotlight', matchAny: { pillarIds: ['nonexistent_pillar'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).toThrow(
        'Spotlight "my-spotlight" references unknown pillarId "nonexistent_pillar"'
      );
    });

    it('throws on first invalid pillarId', () => {
      const spotlights = [
        createSpotlight({
          id: 'my-spotlight',
          matchAny: { pillarIds: ['production_health', 'invalid_one', 'invalid_two'] },
        }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).toThrow(
        'Spotlight "my-spotlight" references unknown pillarId "invalid_one"'
      );
    });
  });

  describe('rulepackIds validation', () => {
    it('passes when rulepackId exists in config', () => {
      const spotlights = [
        createSpotlight({ matchAny: { rulepackIds: ['safety_net'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('passes with multiple valid rulepackIds', () => {
      const spotlights = [
        createSpotlight({ matchAny: { rulepackIds: ['safety_net', 'ci_performance'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('throws when rulepackId does not exist', () => {
      const spotlights = [
        createSpotlight({ id: 'my-spotlight', matchAny: { rulepackIds: ['nonexistent_rulepack'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).toThrow(
        'Spotlight "my-spotlight" references unknown rulepackId "nonexistent_rulepack"'
      );
    });
  });

  describe('ruleIds validation', () => {
    it('passes when ruleId exists in config', () => {
      const spotlights = [
        createSpotlight({ matchAny: { ruleIds: ['runtime_stability_24h'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('passes with multiple valid ruleIds', () => {
      const spotlights = [
        createSpotlight({ matchAny: { ruleIds: ['runtime_stability_24h', 'deployment_speed_p90'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('throws when ruleId does not exist', () => {
      const spotlights = [
        createSpotlight({ id: 'my-spotlight', matchAny: { ruleIds: ['nonexistent_rule'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).toThrow(
        'Spotlight "my-spotlight" references unknown ruleId "nonexistent_rule"'
      );
    });
  });

  describe('tags validation (warning only)', () => {
    it('does not throw for unknown tags', () => {
      const spotlights = [
        createSpotlight({ matchAny: { tags: ['unknown-tag'] } }),
      ];
      const indexes = createIndexes();

      // Tags are warnings, not errors
      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('does not throw for known tags', () => {
      const spotlights = [
        createSpotlight({ matchAny: { tags: ['stability'] } }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });
  });

  describe('combined selectors', () => {
    it('validates all selector types in one spotlight', () => {
      const spotlights = [
        createSpotlight({
          matchAny: {
            pillarIds: ['production_health'],
            rulepackIds: ['safety_net'],
            ruleIds: ['runtime_stability_24h'],
            tags: ['stability'],
          },
        }),
      ];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });

    it('throws on first invalid reference found (pillarId before rulepackId)', () => {
      const spotlights = [
        createSpotlight({
          id: 'my-spotlight',
          matchAny: {
            pillarIds: ['invalid_pillar'],
            rulepackIds: ['invalid_rulepack'],
          },
        }),
      ];
      const indexes = createIndexes();

      // pillarIds are checked first, so we expect pillar error
      expect(() => validateSpotlightSemantics(spotlights, indexes)).toThrow(
        /pillarId/
      );
    });
  });

  describe('empty spotlights array', () => {
    it('passes with empty array', () => {
      const spotlights: SpotlightConfig[] = [];
      const indexes = createIndexes();

      expect(() => validateSpotlightSemantics(spotlights, indexes)).not.toThrow();
    });
  });
});

describe('buildConfigIndexes', () => {
  it('extracts pillarIds from pillars', () => {
    const pillars: PillarConfig[] = [
      { id: 'pillar-1', name: 'Pillar 1' },
      { id: 'pillar-2', name: 'Pillar 2' },
    ];
    const rulepacks: RulepackConfig[] = [];

    const indexes = buildConfigIndexes(pillars, rulepacks);

    expect(indexes.pillarIds.has('pillar-1')).toBe(true);
    expect(indexes.pillarIds.has('pillar-2')).toBe(true);
    expect(indexes.pillarIds.size).toBe(2);
  });

  it('extracts rulepackIds from rulepacks', () => {
    const pillars: PillarConfig[] = [];
    const rulepacks: RulepackConfig[] = [
      { id: 'rulepack-1', pillarId: 'p1', name: 'RP1', badge: { type: 'GATEKEEPER' as const, baseline: 'PASS' as const }, rules: [] },
      { id: 'rulepack-2', pillarId: 'p1', name: 'RP2', badge: { type: 'GATEKEEPER' as const, baseline: 'PASS' as const }, rules: [] },
    ];

    const indexes = buildConfigIndexes(pillars, rulepacks);

    expect(indexes.rulepackIds.has('rulepack-1')).toBe(true);
    expect(indexes.rulepackIds.has('rulepack-2')).toBe(true);
    expect(indexes.rulepackIds.size).toBe(2);
  });

  it('extracts globalRuleIds from rulepack rules', () => {
    const pillars: PillarConfig[] = [];
    const rulepacks: RulepackConfig[] = [
      {
        id: 'rp1',
        pillarId: 'p1',
        name: 'RP1',
        badge: { type: 'GATEKEEPER' as const, baseline: 'PASS' as const },
        rules: [
          { ruleId: 'rule-a', checkId: 'check-a' },
          { ruleId: 'rule-b', checkId: 'check-b', blocking: false },
        ],
      },
    ];

    const indexes = buildConfigIndexes(pillars, rulepacks);

    expect(indexes.globalRuleIds.has('rule-a')).toBe(true);
    expect(indexes.globalRuleIds.has('rule-b')).toBe(true);
    expect(indexes.globalRuleIds.size).toBe(2);
  });

  it('extracts tags from rules across rulepacks', () => {
    const pillars: PillarConfig[] = [];
    const rulepacks: RulepackConfig[] = [
      {
        id: 'rp1',
        pillarId: 'p1',
        name: 'RP1',
        badge: { type: 'GATEKEEPER' as const, baseline: 'PASS' as const },
        rules: [
          { ruleId: 'rule-a', checkId: 'check-a', tags: ['stability', 'prod'] },
        ],
      },
      {
        id: 'rp2',
        pillarId: 'p1',
        name: 'RP2',
        badge: { type: 'GATEKEEPER' as const, baseline: 'PASS' as const },
        rules: [
          { ruleId: 'rule-b', checkId: 'check-b', tags: ['ci-cd', 'stability'] },
        ],
      },
    ];

    const indexes = buildConfigIndexes(pillars, rulepacks);

    expect(indexes.allTags.has('stability')).toBe(true);
    expect(indexes.allTags.has('prod')).toBe(true);
    expect(indexes.allTags.has('ci-cd')).toBe(true);
    expect(indexes.allTags.size).toBe(3); // 'stability' is deduplicated
  });

  it('handles rules without tags', () => {
    const pillars: PillarConfig[] = [];
    const rulepacks: RulepackConfig[] = [
      {
        id: 'rp1',
        pillarId: 'p1',
        name: 'RP1',
        badge: { type: 'GATEKEEPER' as const, baseline: 'PASS' as const },
        rules: [
          { ruleId: 'rule-a', checkId: 'check-a' }, // no tags
        ],
      },
    ];

    const indexes = buildConfigIndexes(pillars, rulepacks);

    expect(indexes.allTags.size).toBe(0);
  });
});
