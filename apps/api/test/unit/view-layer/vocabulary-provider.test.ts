// apps/api/test/unit/view-layer/vocabulary-provider.test.ts
// Unit tests for VocabularyProvider — enum completeness + dynamic descriptions

import { describe, it, expect } from 'vitest';
import {
  getCheckStatusVocabulary,
  getUpgradeTypeVocabulary,
  getReadinessStateVocabulary,
  getCircuitStateVocabulary,
  getCoreStateVocabulary,
  getProtocolStateVocabulary,
  getBadgeTypeVocabulary,
  getImpactLevelVocabulary,
  getEffortLevelVocabulary,
  getEvidenceConclusionVocabulary,
  getCircuitStateDescription,
  getCoachingTopicVocabulary,
  getOrgCoachingLabels,
  getAllCoachingTopics,
  getFullVocabulary,
  mapCheckStatusToConclusion,
  mapProtocolStateToConclusion,
  mapReadinessToConclusion,
  formatRuleCriteria,
  formatLadderCriteria,
  formatGatekeeperProtocolCriteria,
  getSignalLabel,
  getBlockedSignalLabel,
  type CoachingTopic,
  type TopicVocabulary,
  type VocabularyEntry,
} from '../../../src/view-layer/vocabulary-provider.js';

import {
  CheckStatusSchema,
  UpgradeTypeSchema,
  ReadinessStateSchema,
  CircuitStateSchema,
  CoreStateSchema,
  ProtocolStateSchema,
  BadgeTypeSchema,
  ImpactLevelSchema,
  EffortLevelSchema,
  EvidenceConclusionStateSchema,
} from '../../../src/domain/schemas/enums.js';

// ─────────────────────────────────────────────────────────────────
// Helper: verify every enum value has a vocabulary entry
// ─────────────────────────────────────────────────────────────────

function assertCompleteness<T extends string>(
  enumValues: readonly T[],
  getter: (val: T) => VocabularyEntry,
  enumName: string,
) {
  for (const val of enumValues) {
    const entry = getter(val);
    expect(entry, `${enumName}.${val} must have a vocabulary entry`).toBeDefined();
    expect(entry.label, `${enumName}.${val}.label must be a non-empty string`).toBeTruthy();
    expect(entry.description, `${enumName}.${val}.description must be a non-empty string`).toBeTruthy();
  }
}

// ─────────────────────────────────────────────────────────────────
// Enum Completeness (OCP Guard)
// ─────────────────────────────────────────────────────────────────

describe('VocabularyProvider - Enum Completeness', () => {
  it('covers every CheckStatus value', () => {
    assertCompleteness(CheckStatusSchema.options, getCheckStatusVocabulary, 'CheckStatus');
  });

  it('covers every UpgradeType value', () => {
    assertCompleteness(UpgradeTypeSchema.options, getUpgradeTypeVocabulary, 'UpgradeType');
  });

  it('covers every ReadinessState value', () => {
    assertCompleteness(ReadinessStateSchema.options, getReadinessStateVocabulary, 'ReadinessState');
  });

  it('covers every CircuitState value', () => {
    assertCompleteness(CircuitStateSchema.options, getCircuitStateVocabulary, 'CircuitState');
  });

  it('covers every CoreState value', () => {
    assertCompleteness(CoreStateSchema.options, getCoreStateVocabulary, 'CoreState');
  });

  it('covers every ProtocolState value', () => {
    assertCompleteness(ProtocolStateSchema.options, getProtocolStateVocabulary, 'ProtocolState');
  });

  it('covers every BadgeType value', () => {
    assertCompleteness(BadgeTypeSchema.options, getBadgeTypeVocabulary, 'BadgeType');
  });

  it('covers every ImpactLevel value', () => {
    assertCompleteness(ImpactLevelSchema.options, getImpactLevelVocabulary, 'ImpactLevel');
  });

  it('covers every EffortLevel value', () => {
    assertCompleteness(EffortLevelSchema.options, getEffortLevelVocabulary, 'EffortLevel');
  });

  it('covers every EvidenceConclusionState value', () => {
    assertCompleteness(EvidenceConclusionStateSchema.options, getEvidenceConclusionVocabulary, 'EvidenceConclusionState');
  });
});

// ─────────────────────────────────────────────────────────────────
// Coaching Topic Vocabulary
// ─────────────────────────────────────────────────────────────────

describe('VocabularyProvider - Coaching Topics', () => {
  const ALL_TOPICS: CoachingTopic[] = ['signalCoverage', 'evaluationCoverage', 'closestWins', 'nominalCircuits', 'evidenceBadgeAffectingRules', 'evidenceAdvisoryRules'];
  const ORG_TOPICS: Array<'signalCoverage' | 'closestWins' | 'nominalCircuits'> = ['signalCoverage', 'closestWins', 'nominalCircuits'];

  it('covers every coaching topic', () => {
    for (const topic of ALL_TOPICS) {
      const entry = getCoachingTopicVocabulary(topic);
      expect(entry, `${topic} must have a vocabulary entry`).toBeDefined();
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.description.length).toBeGreaterThan(0);
      expect(entry.shortDescription.length).toBeGreaterThan(0);
    }
  });

  it('getOrgCoachingLabels returns org-level topics', () => {
    const labels = getOrgCoachingLabels();
    for (const id of ORG_TOPICS) {
      expect(labels).toHaveProperty(id);
      expect(typeof labels[id].label).toBe('string');
      expect(typeof labels[id].description).toBe('string');
      expect(typeof labels[id].shortDescription).toBe('string');
    }
  });

  it('getAllCoachingTopics returns array with all topics', () => {
    const topics = getAllCoachingTopics();
    expect(topics).toHaveLength(ALL_TOPICS.length);
    const ids = topics.map(t => t.id);
    for (const topic of ALL_TOPICS) {
      expect(ids).toContain(topic);
    }
    for (const entry of topics) {
      expect(entry).toHaveProperty('id');
      expect(entry).toHaveProperty('label');
      expect(entry).toHaveProperty('description');
      expect(entry).toHaveProperty('shortDescription');
    }
  });
});

// ─────────────────────────────────────────────────────────────────
// Dynamic Circuit State Descriptions
// ─────────────────────────────────────────────────────────────────

describe('VocabularyProvider - getCircuitStateDescription', () => {
  const baseCtx = { degradingAfterHours: 24, downAfterHours: 72 };

  it('returns static description for nominal state', () => {
    const desc = getCircuitStateDescription('nominal', baseCtx);
    expect(desc).toContain('passing');
  });

  it('includes hoursSinceLastPass in degrading description', () => {
    const desc = getCircuitStateDescription('degrading', {
      ...baseCtx,
      hoursSinceLastPass: 36.7,
    });
    expect(desc).toContain('37h'); // rounded
    expect(desc).toContain('72h'); // down threshold
  });

  it('falls back to "unknown time" when hoursSinceLastPass is undefined', () => {
    const desc = getCircuitStateDescription('degrading', baseCtx);
    expect(desc).toContain('unknown time');
  });

  it('includes threshold in down description', () => {
    const desc = getCircuitStateDescription('down', {
      ...baseCtx,
      hoursSinceLastPass: 100,
    });
    expect(desc).toContain('100h');
    expect(desc).toContain('72h');
  });

  it('falls back to "unknown time" for down state without hoursSinceLastPass', () => {
    const desc = getCircuitStateDescription('down', baseCtx);
    expect(desc).toContain('unknown time');
  });
});

// ─────────────────────────────────────────────────────────────────
// getFullVocabulary — Bulk API Shape
// ─────────────────────────────────────────────────────────────────

describe('VocabularyProvider - getFullVocabulary', () => {
  it('returns all vocabulary categories', () => {
    const vocab = getFullVocabulary();
    expect(vocab).toHaveProperty('checkStatuses');
    expect(vocab).toHaveProperty('upgradeTypes');
    expect(vocab).toHaveProperty('readinessStates');
    expect(vocab).toHaveProperty('circuitStates');
    expect(vocab).toHaveProperty('coreStates');
    expect(vocab).toHaveProperty('protocolStates');
    expect(vocab).toHaveProperty('badgeTypes');
    expect(vocab).toHaveProperty('impactLevels');
    expect(vocab).toHaveProperty('effortLevels');
    expect(vocab).toHaveProperty('coachingTopics');
  });

  it('each enum entry has id + label + description', () => {
    const vocab = getFullVocabulary();
    const allEntries = [
      ...vocab.checkStatuses,
      ...vocab.upgradeTypes,
      ...vocab.readinessStates,
      ...vocab.circuitStates,
      ...vocab.coreStates,
      ...vocab.protocolStates,
      ...vocab.badgeTypes,
      ...vocab.impactLevels,
      ...vocab.effortLevels,
    ];

    for (const entry of allEntries) {
      expect(entry).toHaveProperty('id');
      expect(entry).toHaveProperty('label');
      expect(entry).toHaveProperty('description');
      expect(typeof entry.id).toBe('string');
      expect(typeof entry.label).toBe('string');
      expect(typeof entry.description).toBe('string');
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.description.length).toBeGreaterThan(0);
    }
  });

  it('each coaching topic entry has id + label + description + shortDescription', () => {
    const vocab = getFullVocabulary();
    for (const entry of vocab.coachingTopics) {
      expect(entry).toHaveProperty('id');
      expect(entry).toHaveProperty('label');
      expect(entry).toHaveProperty('description');
      expect(entry).toHaveProperty('shortDescription');
      expect(typeof entry.shortDescription).toBe('string');
      expect(entry.shortDescription.length).toBeGreaterThan(0);
    }
  });

  it('checkStatuses count matches enum', () => {
    const vocab = getFullVocabulary();
    expect(vocab.checkStatuses).toHaveLength(CheckStatusSchema.options.length);
  });

  it('upgradeTypes count matches enum', () => {
    const vocab = getFullVocabulary();
    expect(vocab.upgradeTypes).toHaveLength(UpgradeTypeSchema.options.length);
  });

  it('readinessStates count matches enum', () => {
    const vocab = getFullVocabulary();
    expect(vocab.readinessStates).toHaveLength(ReadinessStateSchema.options.length);
  });

  it('circuitStates count matches enum', () => {
    const vocab = getFullVocabulary();
    expect(vocab.circuitStates).toHaveLength(CircuitStateSchema.options.length);
  });

  it('evidenceConclusionStates count matches enum', () => {
    const vocab = getFullVocabulary();
    expect(vocab.evidenceConclusionStates).toHaveLength(EvidenceConclusionStateSchema.options.length);
  });

  it('includes evidenceConclusionStates in bulk response', () => {
    const vocab = getFullVocabulary();
    expect(vocab).toHaveProperty('evidenceConclusionStates');
    for (const entry of vocab.evidenceConclusionStates) {
      expect(entry).toHaveProperty('id');
      expect(entry).toHaveProperty('label');
      expect(entry).toHaveProperty('description');
    }
  });
});

// ─────────────────────────────────────────────────────────────────
// Evidence Conclusion Mapping Functions
// ─────────────────────────────────────────────────────────────────

describe('VocabularyProvider - mapCheckStatusToConclusion', () => {
  it('maps PASS to passed', () => {
    expect(mapCheckStatusToConclusion('PASS')).toBe('passed');
  });

  it('maps NOT_MET to not_met', () => {
    expect(mapCheckStatusToConclusion('NOT_MET')).toBe('not_met');
  });

  it('maps WARN to warning', () => {
    expect(mapCheckStatusToConclusion('WARN')).toBe('warning');
  });

  it('maps ERROR with COLLECTOR_FAILED to blocked', () => {
    expect(mapCheckStatusToConclusion('ERROR', 'COLLECTOR_FAILED')).toBe('blocked');
  });

  it('maps ERROR with NOT_APPLICABLE to not_applicable', () => {
    expect(mapCheckStatusToConclusion('ERROR', 'NOT_APPLICABLE')).toBe('not_applicable');
  });

  it('maps ERROR without errorKind to blocked', () => {
    expect(mapCheckStatusToConclusion('ERROR')).toBe('blocked');
  });
});

describe('VocabularyProvider - mapProtocolStateToConclusion', () => {
  it('maps met to passed', () => {
    expect(mapProtocolStateToConclusion('met')).toBe('passed');
  });

  it('maps below to not_met', () => {
    expect(mapProtocolStateToConclusion('below')).toBe('not_met');
  });

  it('maps telemetry_missing to blocked', () => {
    expect(mapProtocolStateToConclusion('telemetry_missing')).toBe('blocked');
  });

  it('maps not_applicable to not_applicable', () => {
    expect(mapProtocolStateToConclusion('not_applicable')).toBe('not_applicable');
  });
});

describe('VocabularyProvider - mapReadinessToConclusion', () => {
  it('maps flight_ready to passed', () => {
    expect(mapReadinessToConclusion('flight_ready')).toBe('passed');
  });

  it('maps preflight to not_met', () => {
    expect(mapReadinessToConclusion('preflight')).toBe('not_met');
  });

  it('maps telemetry_missing to blocked', () => {
    expect(mapReadinessToConclusion('telemetry_missing')).toBe('blocked');
  });
});

// ─────────────────────────────────────────────────────────────────
// Criteria Formatting
// ─────────────────────────────────────────────────────────────────

describe('VocabularyProvider - formatRuleCriteria', () => {
  it('prefers criteriaText over threshold', () => {
    const result = formatRuleCriteria('README.md must exist', {
      field: 'exists',
      operator: 'equals',
      value: true,
    });
    expect(result).toBe('README.md must exist');
  });

  it('auto-formats from threshold when no criteriaText', () => {
    const result = formatRuleCriteria(undefined, {
      field: 'exists',
      operator: 'equals',
      value: true,
    });
    expect(result).toBe('exists = true');
  });

  it('formats gte operator as ≥', () => {
    const result = formatRuleCriteria(undefined, {
      field: 'matchCount',
      operator: 'gte',
      value: 1,
    });
    expect(result).toBe('matchCount ≥ 1');
  });

  it('formats lte operator as ≤', () => {
    const result = formatRuleCriteria(undefined, {
      field: 'value',
      operator: 'lte',
      value: 480,
    });
    expect(result).toBe('value ≤ 480');
  });

  it('returns undefined when both criteriaText and threshold are absent', () => {
    const result = formatRuleCriteria(undefined, undefined);
    expect(result).toBeUndefined();
  });
});

describe('VocabularyProvider - formatLadderCriteria', () => {
  it('formats tier thresholds with separator', () => {
    const result = formatLadderCriteria({ gold: 480, silver: 900, bronze: 1500 });
    expect(result).toBe('Gold ≤ 480 · Silver ≤ 900 · Bronze ≤ 1500');
  });
});

describe('VocabularyProvider - formatGatekeeperProtocolCriteria', () => {
  it('formats blocking rule count', () => {
    expect(formatGatekeeperProtocolCriteria(3)).toBe('All 3 blocking rules must pass');
  });

  it('handles single blocking rule', () => {
    expect(formatGatekeeperProtocolCriteria(1)).toBe('All 1 blocking rules must pass');
  });
});

describe('VocabularyProvider - getSignalLabel', () => {
  it('returns known label for registered context keys', () => {
    expect(getSignalLabel('ci')).toBe('CI');
    expect(getSignalLabel('git')).toBe('Git Repository');
    expect(getSignalLabel('datadog')).toBe('Datadog APM');
    expect(getSignalLabel('ci:gitlab')).toBe('CI Pipeline');
    expect(getSignalLabel('gitops')).toBe('GitOps Manifests');
    expect(getSignalLabel('sonic')).toBe('Sonic Testing');
    expect(getSignalLabel('k8s')).toBe('Kubernetes');
  });

  it('falls back to capitalized key for unknown signals', () => {
    expect(getSignalLabel('prometheus')).toBe('Prometheus');
  });

  it('handles colon-separated keys in fallback', () => {
    expect(getSignalLabel('ci:jenkins')).toBe('Ci Jenkins');
  });

  it('handles underscore-separated keys in fallback', () => {
    expect(getSignalLabel('custom_collector')).toBe('Custom Collector');
  });
});

describe('VocabularyProvider - getBlockedSignalLabel', () => {
  it('returns "Collector Failed" for COLLECTOR_FAILED errorKind', () => {
    expect(getBlockedSignalLabel('COLLECTOR_FAILED')).toBe('Collector Failed');
  });

  it('returns "Telemetry Missing" for undefined errorKind', () => {
    expect(getBlockedSignalLabel(undefined)).toBe('Telemetry Missing');
  });

  it('returns "Telemetry Missing" for unknown errorKind', () => {
    expect(getBlockedSignalLabel('NOT_APPLICABLE')).toBe('Telemetry Missing');
  });
});
