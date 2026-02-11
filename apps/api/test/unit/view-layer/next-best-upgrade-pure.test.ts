// apps/api/test/unit/view-layer/next-best-upgrade-pure.test.ts
// Unit tests for Next Best Upgrade pure functions
// Organized by algorithm phase: ENUMERATION → SCORING → SELECTION → SPOTLIGHT

import { describe, it, expect } from 'vitest';
import {
  // Enumeration predicates
  needsVitalityProtection,
  computeAnyCircuitNeedsProtection,
  // Scoring math
  calculateBaseLeverage,
  calculateConfidenceWeight,
  calculateMultipliers,
  // Selection logic
  compareCandidates,
  scoresEffectivelyEqual,
  // Spotlight matching
  matchCandidateToSpotlight,
} from '../../../src/view-layer/next-best-upgrade/index.js';
import type { EvaluationSnapshot, RulepackResult } from '../../../src/domain/interfaces/snapshot.js';
import type { RulepackConfig, VitalityThresholds } from '../../../src/domain/interfaces/rulepack.js';
import type { RawCandidate, ScoredCandidate } from '../../../src/view-layer/next-best-upgrade/types.js';
import type { SpotlightConfig } from '../../../src/config/spotlight-schemas.js';
import type { FocusModeConfig } from '../../../src/config/focus-mode-schemas.js';

import { selectNextBestUpgrade } from '../../../src/view-layer/next-best-upgrade/index.js';
import type { ReadinessConfig, SelectOptions } from '../../../src/view-layer/next-best-upgrade/types.js';
import type { ConfigResolver } from '../../../src/config/config-resolver.js';

// ═══════════════════════════════════════════════════════════════════════════════
// TEST HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Helper to create ISO timestamp N hours ago
 */
function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

/**
 * Helper to create a RulepackResult with specific badge properties
 */
function createRulepackResult(overrides: {
  achievementType?: 'CORE' | 'CIRCUIT';
  baselineMet?: boolean;
  lastPassedAt?: string;
}): RulepackResult {
  return {
    rulepackId: 'test_rulepack',
    pillarId: 'test_pillar',
    badge: {
      rulepackId: 'test_rulepack',
      pillarId: 'test_pillar',
      badgeType: 'LADDER',
      badgeLevel: 'GOLD',
      achievementType: overrides.achievementType ?? 'CIRCUIT',
      baselineMet: overrides.baselineMet ?? true,
      baselineRequired: 'PASS',
      lastPassedAt: overrides.lastPassedAt,
    },
    checks: [],
  };
}

/**
 * Helper to create RulepackConfig with specific vitality thresholds
 */
function createRulepackConfig(thresholds?: VitalityThresholds): RulepackConfig {
  return {
    id: 'test_rulepack',
    name: 'Test Rulepack',
    pillarId: 'test_pillar',
    badge: {
      type: 'LADDER',
      thresholds: { gold: 90, silver: 70, bronze: 50 },
    },
    rules: [],
    vitalityThresholds: thresholds,
  };
}

/**
 * Create a minimal mock snapshot for testing
 */
function createMockSnapshot(overrides: Partial<EvaluationSnapshot> = {}): EvaluationSnapshot {
  return {
    serviceId: 'test-service',
    timestamp: new Date().toISOString(),
    scoringPolicyVersion: 'v1',
    telemetryCoverage: {
      evaluatedRuleCount: 10,
      totalRuleCount: 10,
      blockedRuleCount: 0,
      notApplicableRuleCount: 0,
    },
    pillarScores: { production_health: 80 },
    pillarReadiness: { production_health: 'PRE_FLIGHT' },
    pillarReadinessReasons: {},
    rulepackResults: [],
    contextErrors: {},
    coreCount: 0,
    circuitCount: 0,
    riskLevel: 'NOMINAL',
    riskDrivers: [],
    isClosestWin: false,
    failingRequiredCount: 0,
    ...overrides,
  };
}

/**
 * Create a minimal raw candidate for testing
 */
function createRawCandidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    type: 'REACH_BASELINE',
    title: 'Test upgrade',
    action: 'Test action',
    pillarId: 'production_health',
    rulepackId: 'safety_net',
    impact: 'MEDIUM',
    effort: 'MODERATE',
    moveKind: 'baseline',
    moveDescription: 'Test move',
    isClosestWin: false,
    completesGoNoGo: false,
    blocksBaseline: true,
    ...overrides,
  };
}

/**
 * Create a minimal scored candidate for testing
 */
function createScoredCandidate(overrides: Partial<ScoredCandidate> = {}): ScoredCandidate {
  return {
    type: 'REACH_BASELINE',
    title: 'Test upgrade',
    action: 'Test action',
    pillarId: 'production_health',
    rulepackId: 'safety_net',
    impact: 'MEDIUM',
    effort: 'MODERATE',
    moveKind: 'baseline',
    moveDescription: 'Test move',
    isClosestWin: false,
    completesGoNoGo: false,
    blocksBaseline: true,
    score: 1.0,
    confidence: 1.0,
    ...overrides,
  };
}

/**
 * Create a minimal spotlight config for testing
 */
function createSpotlightConfig(overrides: Partial<SpotlightConfig> = {}): SpotlightConfig {
  return {
    id: 'test-spotlight',
    title: 'Test Spotlight',
    description: 'Test description',
    enabled: true,
    multiplier: 1.5,
    matchAny: {
      pillarIds: ['production_health'],
    },
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// ENUMERATION: Vitality Detection
// ═══════════════════════════════════════════════════════════════════════════════

describe('NextBestUpgrade Pure Functions', () => {
  describe('ENUMERATION: Vitality Detection', () => {
    // Default thresholds: degradingAfterHours: 24, downAfterHours: 72 (medium urgency)
    const defaultThresholds: VitalityThresholds = { degradingAfterHours: 24, downAfterHours: 72 };
    // Custom thresholds for urgent Circuits
    const urgentThresholds: VitalityThresholds = { degradingAfterHours: 6, downAfterHours: 24 };

    describe('needsVitalityProtection', () => {
      describe('DEGRADING state detection', () => {
        it('returns true for DEGRADING Circuit (25h old, default thresholds)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(25),
          });
          
          const rulepackConfig = createRulepackConfig(defaultThresholds);
          
          expect(needsVitalityProtection(pack, rulepackConfig)).toBe(true);
        });

        it('returns true for DEGRADING Circuit at exact threshold boundary (24h)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(24),
          });
          
          const rulepackConfig = createRulepackConfig(defaultThresholds);
          
          expect(needsVitalityProtection(pack, rulepackConfig)).toBe(true);
        });

        it('returns true for DEGRADING Circuit (48h old, before down threshold)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(48),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(true);
        });
      });

      describe('DOWN state detection', () => {
        it('returns true for DOWN Circuit (80h old)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false,
            lastPassedAt: hoursAgo(80),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(true);
        });

        it('returns true for DOWN Circuit with baselineMet=false and no lastPassedAt (never passed in history)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false,
            lastPassedAt: undefined,
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(true);
        });

        it('returns true for DOWN Circuit at exact threshold boundary (72h)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(72),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(true);
        });

        it('returns true for very old DOWN Circuit (100h old)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(100),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(true);
        });
      });

      describe('NOMINAL state (no protection needed)', () => {
        it('returns false for NOMINAL Circuit (lastPassedAt undefined = currently passing)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: true,
            lastPassedAt: undefined,
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(false);
        });

        it('returns false for NOMINAL Circuit (5h old, within grace period)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: true,
            lastPassedAt: hoursAgo(5),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(false);
        });

        it('returns false for NOMINAL Circuit (23h old, just before degrading threshold)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing but within grace period
            lastPassedAt: hoursAgo(23),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(false);
        });

        it('returns false for brand new Circuit (0h old)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing but just started
            lastPassedAt: hoursAgo(0),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(false);
        });
      });

      describe('per-rulepack custom thresholds', () => {
        it('respects custom thresholds (7h old with urgent 6h threshold = DEGRADING)', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(7),
          });
          
          const urgentRulepack = createRulepackConfig(urgentThresholds);
          
          expect(needsVitalityProtection(pack, urgentRulepack)).toBe(true);
        });

        it('7h old Circuit is NOMINAL with default thresholds but DEGRADING with urgent thresholds', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(7),
          });
          
          const defaultConfig = createRulepackConfig(defaultThresholds);
          const urgentConfig = createRulepackConfig(urgentThresholds);
          
          expect(needsVitalityProtection(pack, defaultConfig)).toBe(false);
          expect(needsVitalityProtection(pack, urgentConfig)).toBe(true);
        });

        it('uses global defaults when rulepackConfig is undefined', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(30), // 30h > 24h default threshold = DEGRADING
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(true);
        });

        it('uses global defaults when rulepackConfig has no vitalityThresholds', () => {
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            baselineMet: false, // Currently failing
            lastPassedAt: hoursAgo(30), // 30h > 24h default threshold = DEGRADING
          });
          
          const configWithoutThresholds = createRulepackConfig(undefined);
          
          expect(needsVitalityProtection(pack, configWithoutThresholds)).toBe(true);
        });
      });

      describe('CORE achievement type (not vitality)', () => {
        it('returns false for CORE achievement (not a Circuit)', () => {
          const pack = createRulepackResult({
            achievementType: 'CORE',
            baselineMet: false,
            lastPassedAt: hoursAgo(100),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(false);
        });

        it('returns false for CORE with same timestamps that would trigger CIRCUIT protection', () => {
          const pack = createRulepackResult({
            achievementType: 'CORE',
            lastPassedAt: hoursAgo(40),
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(false);
        });
      });

      describe('edge cases', () => {
        it('returns false when badge is undefined', () => {
          const pack: RulepackResult = {
            rulepackId: 'test_rulepack',
            pillarId: 'test_pillar',
            badge: undefined as unknown as RulepackResult['badge'],
            checks: [],
          };
          
          expect(needsVitalityProtection(pack, undefined)).toBe(false);
        });

        it('handles future lastPassedAt timestamp (clock skew) as NOMINAL', () => {
          const futureTime = new Date(Date.now() + 60 * 60 * 1000).toISOString();
          const pack = createRulepackResult({
            achievementType: 'CIRCUIT',
            lastPassedAt: futureTime,
          });
          
          expect(needsVitalityProtection(pack, undefined)).toBe(false);
        });
      });
    });

    describe('computeAnyCircuitNeedsProtection', () => {
      it('returns true when a CIRCUIT is DEGRADING (uses deriveCircuitState)', () => {
        const snapshot = createMockSnapshot({
          rulepackResults: [
            createRulepackResult({
              achievementType: 'CIRCUIT',
              baselineMet: false,
              lastPassedAt: hoursAgo(30), // 30h > 24h default = DEGRADING
            }),
          ],
        });
        const rulepacks = [createRulepackConfig(defaultThresholds)];
        
        expect(computeAnyCircuitNeedsProtection(snapshot, rulepacks)).toBe(true);
      });

      it('returns true when a CIRCUIT is DOWN (never passed)', () => {
        const snapshot = createMockSnapshot({
          rulepackResults: [
            createRulepackResult({
              achievementType: 'CIRCUIT',
              baselineMet: false,
              lastPassedAt: undefined, // Never passed = DOWN
            }),
          ],
        });
        const rulepacks = [createRulepackConfig(defaultThresholds)];
        
        expect(computeAnyCircuitNeedsProtection(snapshot, rulepacks)).toBe(true);
      });

      it('returns false when CIRCUIT is NOMINAL (within grace period) -- false-positive fix', () => {
        // This is the key bug scenario: old hasAnyCircuitNeedingProtection would return true
        // because lastPassedAt is set, but the circuit is actually NOMINAL (within grace period).
        const snapshot = createMockSnapshot({
          rulepackResults: [
            createRulepackResult({
              achievementType: 'CIRCUIT',
              baselineMet: false, // Currently failing...
              lastPassedAt: hoursAgo(5), // ...but only 5h ago (within 24h grace period)
            }),
          ],
        });
        const rulepacks = [createRulepackConfig(defaultThresholds)];
        
        expect(computeAnyCircuitNeedsProtection(snapshot, rulepacks)).toBe(false);
      });

      it('returns false when all CIRCUITs are healthy (baselineMet=true, no lastPassedAt)', () => {
        const snapshot = createMockSnapshot({
          rulepackResults: [
            createRulepackResult({
              achievementType: 'CIRCUIT',
              baselineMet: true,
              lastPassedAt: undefined,
            }),
          ],
        });
        const rulepacks = [createRulepackConfig(defaultThresholds)];
        
        expect(computeAnyCircuitNeedsProtection(snapshot, rulepacks)).toBe(false);
      });

      it('returns false when no CIRCUITs exist (only CORE)', () => {
        const snapshot = createMockSnapshot({
          rulepackResults: [
            createRulepackResult({
              achievementType: 'CORE',
              baselineMet: false,
              lastPassedAt: hoursAgo(100),
            }),
          ],
        });
        const rulepacks = [createRulepackConfig(defaultThresholds)];
        
        expect(computeAnyCircuitNeedsProtection(snapshot, rulepacks)).toBe(false);
      });

      it('returns true if at least one CIRCUIT needs protection among multiple rulepacks', () => {
        const snapshot = createMockSnapshot({
          rulepackResults: [
            // Healthy CORE -- should be ignored
            {
              rulepackId: 'cloud_native',
              pillarId: 'cloud_native',
              badge: {
                rulepackId: 'cloud_native',
                pillarId: 'cloud_native',
                badgeType: 'GATEKEEPER',
                badgeLevel: 'PASS',
                achievementType: 'CORE',
                baselineMet: true,
                baselineRequired: 'PASS',
              },
              checks: [],
            },
            // DEGRADING CIRCUIT -- triggers protection
            {
              rulepackId: 'ci_stability',
              pillarId: 'delivery_confidence',
              badge: {
                rulepackId: 'ci_stability',
                pillarId: 'delivery_confidence',
                badgeType: 'LADDER',
                badgeLevel: 'BRONZE',
                achievementType: 'CIRCUIT',
                baselineMet: false,
                baselineRequired: 'PASS',
                lastPassedAt: hoursAgo(30), // DEGRADING
              },
              checks: [],
            },
          ],
        });
        const rulepacks: RulepackConfig[] = [
          { ...createRulepackConfig(defaultThresholds), id: 'cloud_native', pillarId: 'cloud_native' },
          { ...createRulepackConfig(defaultThresholds), id: 'ci_stability', pillarId: 'delivery_confidence' },
        ];
        
        expect(computeAnyCircuitNeedsProtection(snapshot, rulepacks)).toBe(true);
      });

      it('respects per-rulepack custom thresholds', () => {
        const snapshot = createMockSnapshot({
          rulepackResults: [
            createRulepackResult({
              achievementType: 'CIRCUIT',
              baselineMet: false,
              lastPassedAt: hoursAgo(7), // 7h -- NOMINAL with defaults (24h), DEGRADING with urgent (6h)
            }),
          ],
        });
        
        const defaultRulepacks = [createRulepackConfig(defaultThresholds)];
        const urgentRulepacks = [createRulepackConfig(urgentThresholds)];
        
        expect(computeAnyCircuitNeedsProtection(snapshot, defaultRulepacks)).toBe(false);
        expect(computeAnyCircuitNeedsProtection(snapshot, urgentRulepacks)).toBe(true);
      });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════
  // SCORING: Leverage Calculation
  // ═══════════════════════════════════════════════════════════════════════════════

  describe('SCORING: Leverage Calculation', () => {
    describe('calculateBaseLeverage', () => {
      it('calculates HIGH impact / SMALL effort correctly', () => {
        const result = calculateBaseLeverage('HIGH', 'SMALL', 1.0);
        expect(result).toBe(3.0);
      });

      it('calculates MEDIUM impact / MODERATE effort correctly', () => {
        const result = calculateBaseLeverage('MEDIUM', 'MODERATE', 1.0);
        expect(result).toBe(1.25);
      });

      it('calculates LOW impact / SIGNIFICANT effort correctly', () => {
        const result = calculateBaseLeverage('LOW', 'SIGNIFICANT', 1.0);
        expect(result).toBeCloseTo(0.417, 2);
      });

      it('applies confidence multiplier', () => {
        const result = calculateBaseLeverage('HIGH', 'SMALL', 0.5);
        expect(result).toBe(1.5);
      });

      it('defaults to MEDIUM impact when undefined', () => {
        const result = calculateBaseLeverage(undefined, 'SMALL', 1.0);
        expect(result).toBe(2.0);
      });

      it('defaults to M effort when undefined', () => {
        const result = calculateBaseLeverage('HIGH', undefined, 1.0);
        expect(result).toBe(1.875);
      });
    });

    describe('calculateConfidenceWeight', () => {
      it('returns 1.0 for 100% coverage', () => {
        const snapshot = createMockSnapshot({
          telemetryCoverage: {
            evaluatedRuleCount: 10,
            totalRuleCount: 10,
            blockedRuleCount: 0,
            notApplicableRuleCount: 0,
          },
        });
        expect(calculateConfidenceWeight(snapshot)).toBe(1.0);
      });

      it('returns 0.5 for 50% coverage', () => {
        const snapshot = createMockSnapshot({
          telemetryCoverage: {
            evaluatedRuleCount: 5,
            totalRuleCount: 10,
            blockedRuleCount: 5,
            notApplicableRuleCount: 0,
          },
        });
        expect(calculateConfidenceWeight(snapshot)).toBe(0.5);
      });

      it('floors at 0.3 for very low coverage', () => {
        const snapshot = createMockSnapshot({
          telemetryCoverage: {
            evaluatedRuleCount: 1,
            totalRuleCount: 10,
            blockedRuleCount: 9,
            notApplicableRuleCount: 0,
          },
        });
        expect(calculateConfidenceWeight(snapshot)).toBe(0.3);
      });

      it('returns 0.3 for zero total rules', () => {
        const snapshot = createMockSnapshot({
          telemetryCoverage: {
            evaluatedRuleCount: 0,
            totalRuleCount: 0,
            blockedRuleCount: 0,
            notApplicableRuleCount: 0,
          },
        });
        expect(calculateConfidenceWeight(snapshot)).toBe(0.3);
      });
    });

    describe('calculateMultipliers with FocusModeConfig', () => {
      /**
       * Helper to create a FocusModeConfig for testing
       */
      function createFocusModeConfig(overrides: Partial<FocusModeConfig> = {}): FocusModeConfig {
        return {
          id: 'BREAK_LESS',
          label: 'Break Less',
          description: 'Prioritize stability',
          categoryMultipliers: {
            unblock_telemetry: 1.0,
            reach_baseline: 1.2,
            protect_vitality: 2.2,
            reduce_friction: 1.0,
            optimize: 1.0,
          },
          tagBoost: ['faster-recovery', 'safer-deploys'],
          tagBoostMultiplier: 1.3,
          ...overrides,
        };
      }

      it('applies category multiplier for REACH_BASELINE', () => {
        const snapshot = createMockSnapshot();
        const candidate = createRawCandidate({ type: 'REACH_BASELINE' });
        const focusModeConfig = createFocusModeConfig({
          categoryMultipliers: {
            unblock_telemetry: 1.0,
            reach_baseline: 2.0, // 2x boost for reach baseline
            protect_vitality: 1.0,
            reduce_friction: 1.0,
            optimize: 1.0,
          },
        });

        const result = calculateMultipliers(candidate, false, snapshot, focusModeConfig);

        expect(result).toBe(2.0); // Base 1.0 * 2.0 category multiplier
      });

      it('applies category multiplier for PROTECT_VITALITY', () => {
        const snapshot = createMockSnapshot();
        const candidate = createRawCandidate({ type: 'PROTECT_VITALITY' });
        const focusModeConfig = createFocusModeConfig({
          categoryMultipliers: {
            unblock_telemetry: 1.0,
            reach_baseline: 1.0,
            protect_vitality: 2.2, // 2.2x boost for protect vitality
            reduce_friction: 1.0,
            optimize: 1.0,
          },
        });

        const result = calculateMultipliers(candidate, false, snapshot, focusModeConfig);

        expect(result).toBe(2.2);
      });

      it('applies tag boost when candidate has matching tag (exact match)', () => {
        const snapshot = createMockSnapshot();
        const candidate = createRawCandidate({
          type: 'REACH_BASELINE',
          tags: ['faster-recovery'], // Matches focusModeConfig tagBoost
        });
        const focusModeConfig = createFocusModeConfig({
          categoryMultipliers: {
            unblock_telemetry: 1.0,
            reach_baseline: 1.0,
            protect_vitality: 1.0,
            reduce_friction: 1.0,
            optimize: 1.0,
          },
          tagBoost: ['faster-recovery'],
          tagBoostMultiplier: 1.5,
        });

        const result = calculateMultipliers(candidate, false, snapshot, focusModeConfig);

        expect(result).toBe(1.5); // Base 1.0 * 1.0 category * 1.5 tag boost
      });

      it('does NOT apply tag boost for partial tag match', () => {
        const snapshot = createMockSnapshot();
        const candidate = createRawCandidate({
          type: 'REACH_BASELINE',
          tags: ['faster-recovery-extended'], // Does NOT match exactly
        });
        const focusModeConfig = createFocusModeConfig({
          categoryMultipliers: {
            unblock_telemetry: 1.0,
            reach_baseline: 1.0,
            protect_vitality: 1.0,
            reduce_friction: 1.0,
            optimize: 1.0,
          },
          tagBoost: ['faster-recovery'],
          tagBoostMultiplier: 1.5,
        });

        const result = calculateMultipliers(candidate, false, snapshot, focusModeConfig);

        // Should NOT get tag boost because matching is exact, not substring
        expect(result).toBe(1.0);
      });

      it('combines category and tag multipliers', () => {
        const snapshot = createMockSnapshot();
        const candidate = createRawCandidate({
          type: 'PROTECT_VITALITY',
          tags: ['faster-recovery'],
        });
        const focusModeConfig = createFocusModeConfig({
          categoryMultipliers: {
            unblock_telemetry: 1.0,
            reach_baseline: 1.0,
            protect_vitality: 2.0, // 2x
            reduce_friction: 1.0,
            optimize: 1.0,
          },
          tagBoost: ['faster-recovery'],
          tagBoostMultiplier: 1.5, // 1.5x
        });

        const result = calculateMultipliers(candidate, false, snapshot, focusModeConfig);

        expect(result).toBe(3.0); // 1.0 base * 2.0 category * 1.5 tag boost
      });

      it('returns base multiplier when no focusModeConfig provided', () => {
        const snapshot = createMockSnapshot();
        const candidate = createRawCandidate({ type: 'REACH_BASELINE' });

        const result = calculateMultipliers(candidate, false, snapshot, undefined);

        expect(result).toBe(1.0); // No focus mode = base multiplier only
      });

      it('does not apply tag boost when candidate has no tags', () => {
        const snapshot = createMockSnapshot();
        const candidate = createRawCandidate({
          type: 'REACH_BASELINE',
          tags: undefined,
        });
        const focusModeConfig = createFocusModeConfig({
          categoryMultipliers: {
            unblock_telemetry: 1.0,
            reach_baseline: 2.0,
            protect_vitality: 1.0,
            reduce_friction: 1.0,
            optimize: 1.0,
          },
          tagBoost: ['faster-recovery'],
          tagBoostMultiplier: 1.5,
        });

        const result = calculateMultipliers(candidate, false, snapshot, focusModeConfig);

        expect(result).toBe(2.0); // Category only, no tag boost
      });

      it('does not apply tag boost when focusModeConfig has empty tagBoost', () => {
        const snapshot = createMockSnapshot();
        const candidate = createRawCandidate({
          type: 'REACH_BASELINE',
          tags: ['faster-recovery'],
        });
        const focusModeConfig = createFocusModeConfig({
          categoryMultipliers: {
            unblock_telemetry: 1.0,
            reach_baseline: 2.0,
            protect_vitality: 1.0,
            reduce_friction: 1.0,
            optimize: 1.0,
          },
          tagBoost: [], // Empty - no tag boost
          tagBoostMultiplier: 1.5,
        });

        const result = calculateMultipliers(candidate, false, snapshot, focusModeConfig);

        expect(result).toBe(2.0); // Category only, no tag boost
      });
    });

    describe('calculateMultipliers vitality hard constraint', () => {
      it('penalizes non-vitality candidates when circuits need protection (hard constraint)', () => {
        const snapshot = createMockSnapshot();
        
        const vitalityCandidate = createRawCandidate({ type: 'PROTECT_VITALITY' });
        const baselineCandidate = createRawCandidate({ 
          type: 'REACH_BASELINE', 
          isClosestWin: true, 
          completesGoNoGo: true,
        });
        
        // anyCircuitNeedsProtection = true (pre-computed by caller)
        const vitalityMult = calculateMultipliers(vitalityCandidate, true, snapshot);
        const baselineMult = calculateMultipliers(baselineCandidate, true, snapshot);
        
        // Vitality must ALWAYS be higher than baseline, even with max baseline boosts
        // This is the "Keep the Baby Alive" hard constraint
        expect(vitalityMult).toBeGreaterThan(baselineMult);
      });

      it('does NOT penalize non-vitality when no circuits need protection', () => {
        const snapshot = createMockSnapshot();
        
        const baselineCandidate = createRawCandidate({ 
          type: 'REACH_BASELINE', 
          isClosestWin: true, 
        });
        
        // anyCircuitNeedsProtection = false (pre-computed by caller)
        const result = calculateMultipliers(baselineCandidate, false, snapshot);
        
        // No penalty when circuits are healthy - should get full isClosestWin boost (2.5x)
        expect(result).toBe(2.5);
      });

      it('applies 0.1x penalty to all non-PROTECT_VITALITY types', () => {
        const snapshot = createMockSnapshot();
        
        // All non-vitality types should get penalized
        const types = ['UNBLOCK_TELEMETRY', 'REACH_BASELINE', 'REDUCE_FRICTION', 'OPTIMIZE'] as const;
        
        for (const type of types) {
          const candidate = createRawCandidate({ type });
          // anyCircuitNeedsProtection = true
          const result = calculateMultipliers(candidate, true, snapshot);
          // Base 1.0 * 0.1 penalty = 0.1 (before any other multipliers)
          expect(result).toBeLessThan(1.0);
        }
      });

      it('does NOT penalize PROTECT_VITALITY candidates', () => {
        const snapshot = createMockSnapshot();
        
        const vitalityCandidate = createRawCandidate({ type: 'PROTECT_VITALITY' });
        // anyCircuitNeedsProtection = true
        const result = calculateMultipliers(vitalityCandidate, true, snapshot);
        
        // PROTECT_VITALITY should get the 2.2x vitality boost, NOT the 0.1x penalty
        expect(result).toBe(2.2);
      });

      it('vitality damper does NOT fire when circuit is within grace period (NOMINAL)', () => {
        // Key scenario: circuit has lastPassedAt set but is NOMINAL (within grace period)
        // computeAnyCircuitNeedsProtection correctly returns false for this case
        // so the damper should NOT fire
        const snapshot = createMockSnapshot();
        
        const baselineCandidate = createRawCandidate({ type: 'REACH_BASELINE' });
        // anyCircuitNeedsProtection = false (correctly computed for NOMINAL circuit)
        const result = calculateMultipliers(baselineCandidate, false, snapshot);
        
        // Should get base multiplier 1.0 -- no penalty applied
        expect(result).toBe(1.0);
      });
    });

    describe('calculateMultipliers telemetry boost', () => {
      it('applies 10x boost to UNBLOCK_TELEMETRY candidates blocking baseline', () => {
        const snapshot = createMockSnapshot({
          pillarReadiness: { production_health: 'TELEMETRY_MISSING' },
        });
        const candidate = createRawCandidate({
          type: 'UNBLOCK_TELEMETRY',
          blocksBaseline: true,
        });
        
        const result = calculateMultipliers(candidate, false, snapshot);
        
        expect(result).toBe(10.0);
      });

      it('does NOT boost non-UNBLOCK_TELEMETRY candidates when telemetry is missing (no 2.0x)', () => {
        // Verifies removal of the undocumented 2.0x general telemetry boost
        const snapshot = createMockSnapshot({
          pillarReadiness: { production_health: 'TELEMETRY_MISSING' },
        });
        const candidate = createRawCandidate({ type: 'REACH_BASELINE' });
        
        const result = calculateMultipliers(candidate, false, snapshot);
        
        // Should be 1.0 -- NO 2.0x boost for non-telemetry candidates
        expect(result).toBe(1.0);
      });

      it('does NOT boost UNBLOCK_TELEMETRY candidates that do not block baseline', () => {
        const snapshot = createMockSnapshot({
          pillarReadiness: { production_health: 'TELEMETRY_MISSING' },
        });
        const candidate = createRawCandidate({
          type: 'UNBLOCK_TELEMETRY',
          blocksBaseline: false,
        });
        
        const result = calculateMultipliers(candidate, false, snapshot);
        
        // No boost because blocksBaseline is false
        expect(result).toBe(1.0);
      });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════
  // SELECTION: Tie-Breaking
  // ═══════════════════════════════════════════════════════════════════════════════

  describe('SELECTION: Tie-Breaking', () => {
    describe('compareCandidates (via sort)', () => {
      it('sorts by score (higher first)', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'low', score: 1.0 }),
          createScoredCandidate({ rulepackId: 'high', score: 3.0 }),
          createScoredCandidate({ rulepackId: 'mid', score: 2.0 }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('high');
        expect(sorted[1].rulepackId).toBe('mid');
        expect(sorted[2].rulepackId).toBe('low');
      });

      it('breaks tie by completesGoNoGo (true first)', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'no-gng', score: 1.0, completesGoNoGo: false }),
          createScoredCandidate({ rulepackId: 'gng', score: 1.0, completesGoNoGo: true }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('gng');
        expect(sorted[1].rulepackId).toBe('no-gng');
      });

      it('breaks tie by isClosestWin (true first)', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'no-win', score: 1.0, isClosestWin: false }),
          createScoredCandidate({ rulepackId: 'win', score: 1.0, isClosestWin: true }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('win');
        expect(sorted[1].rulepackId).toBe('no-win');
      });

      it('breaks tie by impact (HIGH > MEDIUM > LOW)', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'low', score: 1.0, impact: 'LOW' }),
          createScoredCandidate({ rulepackId: 'high', score: 1.0, impact: 'HIGH' }),
          createScoredCandidate({ rulepackId: 'med', score: 1.0, impact: 'MEDIUM' }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('high');
        expect(sorted[1].rulepackId).toBe('med');
        expect(sorted[2].rulepackId).toBe('low');
      });

      it('breaks tie by effort (S < M < L, lower is better)', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'large', score: 1.0, effort: 'SIGNIFICANT' }),
          createScoredCandidate({ rulepackId: 'small', score: 1.0, effort: 'SMALL' }),
          createScoredCandidate({ rulepackId: 'medium', score: 1.0, effort: 'MODERATE' }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('small');
        expect(sorted[1].rulepackId).toBe('medium');
        expect(sorted[2].rulepackId).toBe('large');
      });

      it('breaks tie by confidence (higher first)', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'low-conf', score: 1.0, confidence: 0.5 }),
          createScoredCandidate({ rulepackId: 'high-conf', score: 1.0, confidence: 1.0 }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('high-conf');
        expect(sorted[1].rulepackId).toBe('low-conf');
      });

      it('breaks tie by category priority (sealed model: vitality > telemetry > baseline)', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'opt', score: 1.0, type: 'OPTIMIZE' }),
          createScoredCandidate({ rulepackId: 'tel', score: 1.0, type: 'UNBLOCK_TELEMETRY' }),
          createScoredCandidate({ rulepackId: 'vit', score: 1.0, type: 'PROTECT_VITALITY' }),
          createScoredCandidate({ rulepackId: 'base', score: 1.0, type: 'REACH_BASELINE' }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('vit');
        expect(sorted[1].rulepackId).toBe('tel');
        expect(sorted[2].rulepackId).toBe('base');
        expect(sorted[3].rulepackId).toBe('opt');
      });

      it('breaks tie with PROTECT_VITALITY before UNBLOCK_TELEMETRY (sealed priority)', () => {
        // Sealed model: "Save the baby" > "Connect instruments"
        const candidates = [
          createScoredCandidate({ rulepackId: 'telemetry', score: 1.0, type: 'UNBLOCK_TELEMETRY' }),
          createScoredCandidate({ rulepackId: 'vitality', score: 1.0, type: 'PROTECT_VITALITY' }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].type).toBe('PROTECT_VITALITY');
        expect(sorted[1].type).toBe('UNBLOCK_TELEMETRY');
      });

      it('breaks tie lexicographically by pillarId', () => {
        const candidates = [
          createScoredCandidate({ pillarId: 'z_pillar', rulepackId: 'same', score: 1.0 }),
          createScoredCandidate({ pillarId: 'a_pillar', rulepackId: 'same', score: 1.0 }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].pillarId).toBe('a_pillar');
        expect(sorted[1].pillarId).toBe('z_pillar');
      });

      it('breaks tie lexicographically by rulepackId', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'z_pack', score: 1.0 }),
          createScoredCandidate({ rulepackId: 'a_pack', score: 1.0 }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('a_pack');
        expect(sorted[1].rulepackId).toBe('z_pack');
      });

      it('breaks tie lexicographically by ruleId', () => {
        const candidates = [
          createScoredCandidate({ ruleId: 'z_rule', score: 1.0 }),
          createScoredCandidate({ ruleId: 'a_rule', score: 1.0 }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].ruleId).toBe('a_rule');
        expect(sorted[1].ruleId).toBe('z_rule');
      });

      it('is deterministic (same input = same output)', () => {
        const candidates = [
          createScoredCandidate({ rulepackId: 'b', score: 1.0 }),
          createScoredCandidate({ rulepackId: 'a', score: 1.0 }),
          createScoredCandidate({ rulepackId: 'c', score: 1.0 }),
        ];

        const sorted1 = [...candidates].sort(compareCandidates);
        const sorted2 = [...candidates].sort(compareCandidates);

        expect(sorted1.map(c => c.rulepackId)).toEqual(sorted2.map(c => c.rulepackId));
      });

      it('applies tie-breakers in correct order', () => {
        const candidates = [
          createScoredCandidate({
            rulepackId: 'loses-on-gng',
            score: 1.0,
            completesGoNoGo: false,
            isClosestWin: true,
            impact: 'HIGH',
          }),
          createScoredCandidate({
            rulepackId: 'wins-on-gng',
            score: 1.0,
            completesGoNoGo: true,
            isClosestWin: false,
            impact: 'LOW',
          }),
        ];

        const sorted = [...candidates].sort(compareCandidates);

        expect(sorted[0].rulepackId).toBe('wins-on-gng');
      });
    });

    describe('scoresEffectivelyEqual', () => {
      it('returns true for identical scores', () => {
        expect(scoresEffectivelyEqual(1.0, 1.0)).toBe(true);
      });

      it('returns true for scores within threshold', () => {
        expect(scoresEffectivelyEqual(1.0, 1.005)).toBe(true);
        expect(scoresEffectivelyEqual(1.005, 1.0)).toBe(true);
      });

      it('returns false for scores outside threshold', () => {
        expect(scoresEffectivelyEqual(1.0, 1.02)).toBe(false);
        expect(scoresEffectivelyEqual(1.02, 1.0)).toBe(false);
      });

      it('handles zero', () => {
        expect(scoresEffectivelyEqual(0, 0)).toBe(true);
        expect(scoresEffectivelyEqual(0, 0.005)).toBe(true);
        expect(scoresEffectivelyEqual(0, 0.02)).toBe(false);
      });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════
  // SPOTLIGHT: Matching
  // ═══════════════════════════════════════════════════════════════════════════════

  describe('SPOTLIGHT: Matching', () => {
    describe('matchCandidateToSpotlight', () => {
      describe('when no spotlight is active', () => {
        it('returns no match with multiplier 1.0', () => {
          const candidate = createRawCandidate();
          const result = matchCandidateToSpotlight(candidate, null);

          expect(result.matched).toBe(false);
          expect(result.multiplier).toBe(1.0);
          expect(result.spotlightId).toBeUndefined();
          expect(result.spotlightTitle).toBeUndefined();
        });
      });

      describe('pillarId matching', () => {
        it('matches when candidate pillarId is in matchAny.pillarIds', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { pillarIds: ['production_health', 'delivery_confidence'] },
          });
          const candidate = createRawCandidate({ pillarId: 'production_health' });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(true);
          expect(result.spotlightId).toBe('test-spotlight');
          expect(result.spotlightTitle).toBe('Test Spotlight');
          expect(result.multiplier).toBe(1.5);
        });

        it('does not match when candidate pillarId is not in matchAny.pillarIds', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { pillarIds: ['cloud_native'] },
          });
          const candidate = createRawCandidate({ pillarId: 'production_health' });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(false);
          expect(result.multiplier).toBe(1.0);
        });
      });

      describe('rulepackId matching', () => {
        it('matches when candidate rulepackId is in matchAny.rulepackIds', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { rulepackIds: ['safety_net', 'safe_releases'] },
          });
          const candidate = createRawCandidate({ 
            pillarId: 'other_pillar',
            rulepackId: 'safety_net',
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(true);
          expect(result.multiplier).toBe(1.5);
        });

        it('does not match when candidate rulepackId is not in matchAny.rulepackIds', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { rulepackIds: ['ci_stability'] },
          });
          const candidate = createRawCandidate({ rulepackId: 'safety_net' });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(false);
        });
      });

      describe('ruleId matching', () => {
        it('matches when candidate ruleId is in matchAny.ruleIds', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { ruleIds: ['runtime_stability_24h', 'probes_configured'] },
          });
          const candidate = createRawCandidate({
            pillarId: 'other_pillar',
            rulepackId: 'other_rulepack',
            ruleId: 'runtime_stability_24h',
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(true);
        });

        it('does not match when candidate has no ruleId', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { ruleIds: ['runtime_stability_24h'] },
          });
          const candidate = createRawCandidate({
            pillarId: 'other_pillar',
            rulepackId: 'other_rulepack',
            ruleId: undefined,
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(false);
        });

        it('does not match when candidate ruleId is not in matchAny.ruleIds', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { ruleIds: ['runtime_stability_24h'] },
          });
          const candidate = createRawCandidate({
            pillarId: 'other_pillar',
            rulepackId: 'other_rulepack',
            ruleId: 'other_rule',
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(false);
        });
      });

      describe('tag matching', () => {
        it('matches when any candidate tag is in matchAny.tags', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { tags: ['stability', 'security'] },
          });
          const candidate = createRawCandidate({
            pillarId: 'other_pillar',
            rulepackId: 'other_rulepack',
            tags: ['kubernetes', 'stability', 'probes'],
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(true);
        });

        it('does not match when no candidate tags overlap with matchAny.tags', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { tags: ['security', 'vulnerability'] },
          });
          const candidate = createRawCandidate({
            pillarId: 'other_pillar',
            rulepackId: 'other_rulepack',
            tags: ['kubernetes', 'deployment'],
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(false);
        });

        it('does not match when candidate has no tags', () => {
          const spotlight = createSpotlightConfig({
            matchAny: { tags: ['stability'] },
          });
          const candidate = createRawCandidate({
            pillarId: 'other_pillar',
            rulepackId: 'other_rulepack',
            tags: undefined,
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(false);
        });
      });

      describe('matchAny semantics', () => {
        it('matches when ANY selector matches (pillar OR rulepack)', () => {
          const spotlight = createSpotlightConfig({
            matchAny: {
              pillarIds: ['cloud_native'],
              rulepackIds: ['safety_net'],
            },
          });
          
          const candidate = createRawCandidate({
            pillarId: 'production_health',
            rulepackId: 'safety_net',
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(true);
        });

        it('matches when ANY selector matches (tag)', () => {
          const spotlight = createSpotlightConfig({
            matchAny: {
              pillarIds: ['cloud_native'],
              rulepackIds: ['ci_stability'],
              tags: ['stability'],
            },
          });
          
          const candidate = createRawCandidate({
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            tags: ['stability', 'kubernetes'],
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(true);
        });

        it('does not match when NO selector matches', () => {
          const spotlight = createSpotlightConfig({
            matchAny: {
              pillarIds: ['cloud_native'],
              rulepackIds: ['ci_stability'],
              ruleIds: ['specific_rule'],
              tags: ['security'],
            },
          });
          
          const candidate = createRawCandidate({
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            ruleId: 'other_rule',
            tags: ['stability'],
          });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.matched).toBe(false);
        });
      });

      describe('multiplier values', () => {
        it('returns spotlight multiplier when matched', () => {
          const spotlight = createSpotlightConfig({
            multiplier: 1.8,
            matchAny: { pillarIds: ['production_health'] },
          });
          const candidate = createRawCandidate();

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.multiplier).toBe(1.8);
        });

        it('returns 1.0 multiplier when not matched', () => {
          const spotlight = createSpotlightConfig({
            multiplier: 1.8,
            matchAny: { pillarIds: ['cloud_native'] },
          });
          const candidate = createRawCandidate({ pillarId: 'production_health' });

          const result = matchCandidateToSpotlight(candidate, spotlight);

          expect(result.multiplier).toBe(1.0);
        });
      });
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// ENUMERATION: Telemetry signal dedup (via selectNextBestUpgrade)
// ═══════════════════════════════════════════════════════════════════════════════

describe('ENUMERATION: Telemetry signal dedup', () => {
  // Minimal ConfigResolver mock — returns truth check fields with required view additions
  const mockConfigResolver = {
    hydrateCheck: (truth: Record<string, unknown>) => ({
      ...truth,
      affectsBadge: true,
      name: truth.ruleId,
      impact: 'HIGH',
      effort: 'MODERATE',
      remediation: 'Fix it',
      missingSignalText: `Connect ${truth.missingContextKey}`,
    }),
    getRuleConfigFields: () => undefined,
    hydrateRulepack: (result: Record<string, unknown>) => result,
    hydrateAllRulepacks: (results: unknown[]) => results,
  } as unknown as ConfigResolver;

  const readinessConfig: ReadinessConfig = {
    isRulepackRequiredForPillar: () => true,
  };

  const selectOptions: SelectOptions = {
    configResolver: mockConfigResolver,
    rulepacks: [],
  };

  function makeBlockedCheck(ruleId: string, rulepackId: string, missingContextKey: string) {
    return {
      ruleId,
      checkId: `check_${ruleId}`,
      pillarId: 'delivery_confidence',
      rulepackId,
      status: 'ERROR' as const,
      observedValue: undefined,
      displayValue: '',
      blockingStatus: 'BLOCKED' as const,
      errorKind: 'COLLECTOR_FAILED' as const,
      missingContextKey,
      collector: missingContextKey,
    };
  }

  it('deduplicates telemetry candidates by signal, not rulepack', () => {
    // ci is blocked in both ci_performance AND ci_stability (same signal, 2 rulepacks)
    const snapshot = createMockSnapshot({
      telemetryCoverage: { evaluatedRuleCount: 0, totalRuleCount: 2, blockedRuleCount: 2, notApplicableRuleCount: 0 },
      rulepackResults: [
        {
          rulepackId: 'ci_performance',
          pillarId: 'delivery_confidence',
          badge: { rulepackId: 'ci_performance', pillarId: 'delivery_confidence', badgeType: 'LADDER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CIRCUIT', baselineRequired: 'BRONZE', baselineMet: false },
          checks: [makeBlockedCheck('deployment_speed_p90', 'ci_performance', 'ci')],
        },
        {
          rulepackId: 'ci_stability',
          pillarId: 'delivery_confidence',
          badge: { rulepackId: 'ci_stability', pillarId: 'delivery_confidence', badgeType: 'GATEKEEPER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CIRCUIT', baselineRequired: 'PASS', baselineMet: false },
          checks: [makeBlockedCheck('change_stability_rate', 'ci_stability', 'ci')],
        },
      ],
      contextErrors: { ci: { kind: 'COLLECTOR_FAILED', message: 'fetch failed' } },
    });

    const result = selectNextBestUpgrade(snapshot, readinessConfig, selectOptions);

    // Should produce 1 UNBLOCK_TELEMETRY candidate, not 2
    const allCandidates = [result.primary, ...result.alternatives].filter(Boolean);
    const telemetryCandidates = allCandidates.filter(c => c!.type === 'UNBLOCK_TELEMETRY');
    expect(telemetryCandidates).toHaveLength(1);
    expect(telemetryCandidates[0]!.title).toBe('Connect telemetry: ci');
  });

  it('produces separate candidates for different signals', () => {
    // ci blocked in ci_performance, git blocked in ai_development_readiness
    const snapshot = createMockSnapshot({
      telemetryCoverage: { evaluatedRuleCount: 0, totalRuleCount: 2, blockedRuleCount: 2, notApplicableRuleCount: 0 },
      rulepackResults: [
        {
          rulepackId: 'ci_performance',
          pillarId: 'delivery_confidence',
          badge: { rulepackId: 'ci_performance', pillarId: 'delivery_confidence', badgeType: 'LADDER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CIRCUIT', baselineRequired: 'BRONZE', baselineMet: false },
          checks: [makeBlockedCheck('deployment_speed_p90', 'ci_performance', 'ci')],
        },
        {
          rulepackId: 'ai_development_readiness',
          pillarId: 'ai_development_readiness',
          badge: { rulepackId: 'ai_development_readiness', pillarId: 'ai_development_readiness', badgeType: 'GATEKEEPER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CORE', baselineRequired: 'PASS', baselineMet: false },
          checks: [makeBlockedCheck('readme_exists', 'ai_development_readiness', 'git')],
        },
      ],
      contextErrors: {
        ci: { kind: 'COLLECTOR_FAILED', message: 'fetch failed' },
        git: { kind: 'COLLECTOR_FAILED', message: 'fetch failed' },
      },
    });

    const result = selectNextBestUpgrade(snapshot, readinessConfig, selectOptions);

    // Should produce 2 UNBLOCK_TELEMETRY candidates (one per signal)
    const allCandidates = [result.primary, ...result.alternatives].filter(Boolean);
    const telemetryCandidates = allCandidates.filter(c => c!.type === 'UNBLOCK_TELEMETRY');
    expect(telemetryCandidates).toHaveLength(2);

    const titles = telemetryCandidates.map(c => c!.title).sort();
    expect(titles).toEqual(['Connect telemetry: ci', 'Connect telemetry: git']);
  });

  it('uses telemetry:<signal> recommendationKey format', () => {
    const snapshot = createMockSnapshot({
      telemetryCoverage: { evaluatedRuleCount: 0, totalRuleCount: 1, blockedRuleCount: 1, notApplicableRuleCount: 0 },
      rulepackResults: [
        {
          rulepackId: 'ci_performance',
          pillarId: 'delivery_confidence',
          badge: { rulepackId: 'ci_performance', pillarId: 'delivery_confidence', badgeType: 'LADDER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CIRCUIT', baselineRequired: 'BRONZE', baselineMet: false },
          checks: [makeBlockedCheck('deployment_speed_p90', 'ci_performance', 'ci')],
        },
      ],
      contextErrors: { ci: { kind: 'COLLECTOR_FAILED', message: 'fetch failed' } },
    });

    const result = selectNextBestUpgrade(snapshot, readinessConfig, selectOptions);

    expect(result.primary).not.toBeNull();
    expect(result.primary!.recommendationKey).toBe('telemetry:ci');
  });
});
