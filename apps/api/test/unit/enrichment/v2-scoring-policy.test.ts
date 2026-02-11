// apps/api/test/unit/enrichment/v2-scoring-policy.test.ts
// Unit tests for V2 scoring policy additions (Flight Hours, Risk Level, etc.)

import { describe, it, expect } from 'vitest';
import { ScoringPolicyV1 } from '../../../src/enrichment/scoring-policy.js';
import type { RulepackResult, TruthCheckResult } from '../../../src/domain/interfaces/snapshot.js';
import type { PillarConfig } from '../../../src/domain/interfaces/pillar.js';

describe('V2 ScoringPolicyV1', () => {
  const pillars: PillarConfig[] = [
    {
      id: 'reliability',
      name: 'Reliability',
    },
    {
      id: 'security',
      name: 'Security',
    },
  ];

  const policy = new ScoringPolicyV1(pillars);

  /**
   * Helper to create a minimal enriched check
   * Automatically computes blockingStatus from status and errorKind
   */
  function createCheck(overrides: Partial<TruthCheckResult>): TruthCheckResult {
    const status = overrides.status ?? 'PASS';
    const errorKind = overrides.errorKind;
    
    // Compute blockingStatus (mirrors computeBlockingStatus logic)
    let blockingStatus: 'EVALUABLE' | 'BLOCKED' | 'NEUTRAL' = 'EVALUABLE';
    if (status === 'ERROR') {
      if (errorKind === 'NOT_APPLICABLE') {
        blockingStatus = 'NEUTRAL';
      } else {
        blockingStatus = 'BLOCKED';
      }
    }
    
    return {
      ruleId: 'test-rule',
      checkId: 'test-check',
      pillarId: 'test-pillar',
      rulepackId: 'test-rulepack',
      status,
      observedValue: null,
      displayValue: 'test value',
      blockingStatus,
      ...overrides,
    };
  }

  /**
   * Helper to create a minimal rulepack result
   */
  function createRulepackResult(overrides: Partial<RulepackResult>): RulepackResult {
    return {
      rulepackId: 'test-rulepack',
      pillarId: 'reliability',
      applicability: 'APPLICABLE',
      rulepackScore: 100,
      checks: [createCheck({})],
      badge: {
        rulepackId: 'test-rulepack',
        pillarId: 'reliability',
        badgeType: 'GATEKEEPER',
        badgeLevel: 'PASS',
        achievementType: 'CORE',
        baselineRequired: 'PASS',
        baselineMet: true,
      },
      ...overrides,
    };
  }

  describe('Achievement Metrics', () => {
    describe('coreCount and circuitCount', () => {
      it('should count earned Cores correctly', () => {
        const results: RulepackResult[] = [
          createRulepackResult({
            rulepackId: 'core-1',
            badge: {
              rulepackId: 'core-1',
              pillarId: 'reliability',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'PASS',
              achievementType: 'CORE',
              baselineRequired: 'PASS',
              baselineMet: true,
            },
          }),
          createRulepackResult({
            rulepackId: 'core-2',
            badge: {
              rulepackId: 'core-2',
              pillarId: 'reliability',
              badgeType: 'LADDER',
              badgeLevel: 'GOLD',
              achievementType: 'CORE',
              baselineRequired: 'PASS',
              baselineMet: true,
            },
          }),
        ];

        const output = policy.apply(results);

        expect(output.coreCount).toBe(2);
        expect(output.circuitCount).toBe(0);
      });

      it('should count nominal Circuits correctly', () => {
        const results: RulepackResult[] = [
          createRulepackResult({
            rulepackId: 'circuit-1',
            badge: {
              rulepackId: 'circuit-1',
              pillarId: 'reliability',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'PASS',
              achievementType: 'CIRCUIT',
              baselineRequired: 'PASS',
              baselineMet: true,
            },
          }),
        ];

        const output = policy.apply(results);

        expect(output.coreCount).toBe(0);
        expect(output.circuitCount).toBe(1);
      });

      it('should not count NOT_EVALUATED badges', () => {
        const results: RulepackResult[] = [
          createRulepackResult({
            rulepackId: 'blocked',
            badge: {
              rulepackId: 'blocked',
              pillarId: 'reliability',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_EVALUATED',
              achievementType: 'CORE',
              baselineRequired: 'PASS',
              baselineMet: false,
            },
          }),
        ];

        const output = policy.apply(results);

        expect(output.coreCount).toBe(0);
        expect(output.circuitCount).toBe(0);
      });

      it('should not count down Circuits', () => {
        const results: RulepackResult[] = [
          createRulepackResult({
            rulepackId: 'broken-circuit',
            badge: {
              rulepackId: 'broken-circuit',
              pillarId: 'reliability',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_MET',
              achievementType: 'CIRCUIT',
              baselineRequired: 'PASS',
              baselineMet: false,
            },
          }),
        ];

        const output = policy.apply(results);

        expect(output.circuitCount).toBe(0);
      });

      it('should not count CORE with FAIL badgeLevel (even though status was previously misleading)', () => {
        // This test verifies the fix for the bug where GATEKEEPER badges with
        // failing checks were incorrectly counted as earned because badgeLevel
        // was 'PASS' even when baselineMet was false.
        // Now badgeLevel is 'NOT_MET' for failed checks, and we use ONLY baselineMet
        // as the source of truth for earned status.
        const results: RulepackResult[] = [
          createRulepackResult({
            rulepackId: 'failed-core',
            badge: {
              rulepackId: 'failed-core',
              pillarId: 'reliability',
              badgeType: 'GATEKEEPER',
              badgeLevel: 'NOT_MET',  // Correct: FAIL when checks fail
              achievementType: 'CORE',
              baselineRequired: 'PASS',
              baselineMet: false,  // Not earned - this is the source of truth
            },
          }),
        ];

        const output = policy.apply(results);

        expect(output.coreCount).toBe(0);  // Should NOT be counted
      });

      it('should use baselineMet as only source of truth (not badgeLevel)', () => {
        // Edge case: even if badgeLevel looks "positive" (like BRONZE),
        // we only count as earned if baselineMet is true
        const results: RulepackResult[] = [
          createRulepackResult({
            rulepackId: 'below-baseline',
            badge: {
              rulepackId: 'below-baseline',
              pillarId: 'reliability',
              badgeType: 'LADDER',
              badgeLevel: 'BRONZE',  // Has a tier, but...
              achievementType: 'CORE',
              baselineRequired: 'GOLD',
              baselineMet: false,     // ...below required baseline
            },
          }),
        ];

        const output = policy.apply(results);

        // Should NOT count because baselineMet is false
        expect(output.coreCount).toBe(0);
      });
    });

    // NOTE: flightHoursEarned tests removed (Flight Hours Hybrid Model refactor)
    // Flight Hours are now computed at VIEW-TIME in aggregators (scan-cadence independent)
    // See trajectory.test.ts for Flight Hours calculation tests
  });

  describe('Risk Level', () => {
    it('should return NOMINAL for healthy state', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'healthy',
          badge: {
            rulepackId: 'healthy',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.riskLevel).toBe('NOMINAL');
      expect(output.riskDrivers).toHaveLength(0);
    });

    it('should return HOLD for critical telemetry missing', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'critical-blocked',
          badge: {
            rulepackId: 'critical-blocked',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.riskLevel).toBe('HOLD');
      expect(output.riskDrivers.length).toBeGreaterThan(0);
      expect(output.riskDrivers[0]).toContain('Telemetry missing');
    });

    it('should return WATCHLIST for down Circuits', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'broken-circuit',
          badge: {
            rulepackId: 'broken-circuit',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CIRCUIT',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.riskLevel).toBe('WATCHLIST');
      expect(output.riskDrivers.length).toBeGreaterThan(0);
      expect(output.riskDrivers[0]).toContain('Circuits down');
    });

    it('should include evidence in riskDrivers', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'critical-blocked',
          badge: {
            rulepackId: 'critical-blocked',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.riskDrivers[0]).toContain('critical-blocked');
    });
  });

  describe('Pillar Mastery States - NOT_APPLICABLE Neutrality', () => {
    it('should NOT mark pillar as TELEMETRY_MISSING when all checks are NOT_APPLICABLE', () => {
      // BUG: NOT_APPLICABLE should be neutral (pillar doesn't apply to this service)
      // Currently incorrectly marks as TELEMETRY_MISSING
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'cloud-native',
          pillarId: 'reliability',
          checks: [
            createCheck({
              status: 'ERROR',
              errorKind: 'NOT_APPLICABLE',
              missingContextKey: 'gitops',
            }),
          ],
          badge: {
            rulepackId: 'cloud-native',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      // NOT_APPLICABLE should NOT cause TELEMETRY_MISSING
      // It means the pillar doesn't apply to this service (neutral)
      expect(output.pillarReadiness['reliability']).not.toBe('TELEMETRY_MISSING');
    });

    it('should mark pillar as TELEMETRY_MISSING when checks have COLLECTOR_FAILED', () => {
      // COLLECTOR_FAILED = actual telemetry failure, should block
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'ci-stability',
          pillarId: 'reliability',
          checks: [
            createCheck({
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              missingContextKey: 'ci',
            }),
          ],
          badge: {
            rulepackId: 'ci-stability',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      // COLLECTOR_FAILED SHOULD cause TELEMETRY_MISSING
      expect(output.pillarReadiness['reliability']).toBe('TELEMETRY_MISSING');
    });

    it('should mark pillar as TELEMETRY_MISSING when mix of NOT_APPLICABLE and COLLECTOR_FAILED', () => {
      // If ANY check has COLLECTOR_FAILED, it should block
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'rulepack-1',
          pillarId: 'reliability',
          checks: [
            createCheck({
              status: 'ERROR',
              errorKind: 'NOT_APPLICABLE',
              missingContextKey: 'gitops',
            }),
          ],
          badge: {
            rulepackId: 'rulepack-1',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
        createRulepackResult({
          rulepackId: 'rulepack-2',
          pillarId: 'reliability',
          checks: [
            createCheck({
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              missingContextKey: 'ci',
            }),
          ],
          badge: {
            rulepackId: 'rulepack-2',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      // Mixed case with COLLECTOR_FAILED should still be TELEMETRY_MISSING
      expect(output.pillarReadiness['reliability']).toBe('TELEMETRY_MISSING');
    });
  });

  describe('Go/No-Go Pending', () => {
    it('should detect pillar close to mastery', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'runtime-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'runtime-stability',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
        createRulepackResult({
          rulepackId: 'ci-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'ci-stability',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.goNoGoPending).toContainEqual({
        pillarId: 'reliability',
        remainingItems: 1,
      });
    });

    it('should not include FLIGHT_READY pillars', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'runtime-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'runtime-stability',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
        createRulepackResult({
          rulepackId: 'ci-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'ci-stability',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.goNoGoPending.find(g => g.pillarId === 'reliability')).toBeUndefined();
    });

    it('should not include TELEMETRY_MISSING pillars', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'runtime-stability',
          pillarId: 'reliability',
          checks: [createCheck({ status: 'ERROR', errorKind: 'COLLECTOR_FAILED' })],
          badge: {
            rulepackId: 'runtime-stability',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.goNoGoPending.find(g => g.pillarId === 'reliability')).toBeUndefined();
    });
  });

  describe('Closest Win Metrics', () => {
    it('should return isClosestWin=true when exactly 1 required rulepack fails baseline', () => {
      // PRE_FLIGHT + 1 failing required = closest win
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'runtime-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'runtime-stability',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
        createRulepackResult({
          rulepackId: 'ci-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'ci-stability',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,  // Only this one fails
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.isClosestWin).toBe(true);
      expect(output.failingRequiredCount).toBe(1);
    });

    it('should return isClosestWin=false when 2+ required rulepacks fail baseline', () => {
      // PRE_FLIGHT + 2 failing = not closest win
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'runtime-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'runtime-stability',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'BRONZE',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,  // Fails
          },
        }),
        createRulepackResult({
          rulepackId: 'ci-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'ci-stability',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,  // Also fails
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.isClosestWin).toBe(false);
      expect(output.failingRequiredCount).toBe(2);
    });

    it('should return isClosestWin=false when FLIGHT_READY (all baselines met)', () => {
      // Already mastered = not a closest win
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'runtime-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'runtime-stability',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
        createRulepackResult({
          rulepackId: 'ci-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'ci-stability',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.pillarReadiness['reliability']).toBe('FLIGHT_READY');
      expect(output.isClosestWin).toBe(false);
      expect(output.failingRequiredCount).toBe(0);
    });

    it('should return isClosestWin=false when TELEMETRY_MISSING', () => {
      // Blocked = not actionable = not closest win
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'runtime-stability',
          pillarId: 'reliability',
          checks: [createCheck({ status: 'ERROR', errorKind: 'COLLECTOR_FAILED' })],
          badge: {
            rulepackId: 'runtime-stability',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.pillarReadiness['reliability']).toBe('TELEMETRY_MISSING');
      expect(output.isClosestWin).toBe(false);
    });

    it('should exclude optional rulepacks from failingRequiredCount', () => {
      // Only count rulepacks with baselineRequired set
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'runtime-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'runtime-stability',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
        createRulepackResult({
          rulepackId: 'ci-stability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'ci-stability',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,  // Required, failing
          },
        }),
        createRulepackResult({
          rulepackId: 'optional-rulepack',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'optional-rulepack',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CORE',
            // Optional - should not count (no baselineRequired)
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      // Only 1 required rulepack failing (ci-stability), optional doesn't count
      expect(output.failingRequiredCount).toBe(1);
      expect(output.isClosestWin).toBe(true);
    });

    it('should return correct failingRequiredCount for UI display', () => {
      // 3 failing = { isClosestWin: false, failingRequiredCount: 3 }
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'rulepack-1',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'rulepack-1',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
        createRulepackResult({
          rulepackId: 'rulepack-2',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'rulepack-2',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
        createRulepackResult({
          rulepackId: 'rulepack-3',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'rulepack-3',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'BRONZE',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      expect(output.isClosestWin).toBe(false);
      expect(output.failingRequiredCount).toBe(3);
    });

    it('should exclude NOT_EVALUATED badges from failingRequiredCount', () => {
      // NOT_EVALUATED = blocked, not counted in failing required
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'evaluated-passing',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'evaluated-passing',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
        createRulepackResult({
          rulepackId: 'not-evaluated',
          pillarId: 'reliability',
          checks: [createCheck({ status: 'ERROR', errorKind: 'COLLECTOR_FAILED' })],
          badge: {
            rulepackId: 'not-evaluated',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',  // Should not count
            achievementType: 'CIRCUIT',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      // NOT_EVALUATED should not count towards failingRequiredCount
      expect(output.failingRequiredCount).toBe(0);
    });
  });

  describe('LADDER Scoring — reads check.tier', () => {
    it('should use check.tier for scoring (not observedValue)', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'ladder-rulepack',
          pillarId: 'reliability',
          checks: [
            createCheck({
              ruleId: 'ladder-rule',
              observedValue: { text: 'non-numeric' }, // No numeric structure
              tier: 'SILVER', // Set by enricher
              status: 'PASS',
            }),
          ],
          badge: {
            rulepackId: 'ladder-rulepack',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'SILVER',
            achievementType: 'CORE',
            baselineRequired: 'BRONZE',
            baselineMet: true,
          },
        }),
      ];

      const output = policy.apply(results);

      // SILVER = 80 points
      expect(output.rulepackScores['ladder-rulepack']).toBe(80);
    });

    it('should use lowest tier when multiple checks have tiers', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'multi-check-ladder',
          pillarId: 'reliability',
          checks: [
            createCheck({ ruleId: 'rule-1', tier: 'GOLD', status: 'PASS' }),
            createCheck({ ruleId: 'rule-2', tier: 'BRONZE', status: 'PASS' }),
          ],
          badge: {
            rulepackId: 'multi-check-ladder',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'BRONZE',
            achievementType: 'CORE',
            baselineRequired: 'BRONZE',
            baselineMet: true,
          },
        }),
      ];

      const output = policy.apply(results);

      // BRONZE (lowest of GOLD, BRONZE) = 60 points
      expect(output.rulepackScores['multi-check-ladder']).toBe(60);
    });

    it('should fall back to badgeLevel when no checks have tier', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'no-tier-ladder',
          pillarId: 'reliability',
          checks: [
            createCheck({ ruleId: 'rule-1', status: 'PASS' }), // No tier
          ],
          badge: {
            rulepackId: 'no-tier-ladder',
            pillarId: 'reliability',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CORE',
            baselineRequired: 'BRONZE',
            baselineMet: true,
          },
        }),
      ];

      const output = policy.apply(results);

      // Fallback: GOLD badgeLevel = 100 points
      expect(output.rulepackScores['no-tier-ladder']).toBe(100);
    });
  });

  describe('globalScore (centralized in ScoringOutput)', () => {
    it('should compute globalScore as average of pillar scores', () => {
      const results: RulepackResult[] = [
        createRulepackResult({
          rulepackId: 'rp-reliability',
          pillarId: 'reliability',
          badge: {
            rulepackId: 'rp-reliability',
            pillarId: 'reliability',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: true,
          },
        }),
        createRulepackResult({
          rulepackId: 'rp-security',
          pillarId: 'security',
          badge: {
            rulepackId: 'rp-security',
            pillarId: 'security',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
        }),
      ];

      const output = policy.apply(results);

      // reliability = 100, security = 0 → average = 50
      expect(output.pillarScores['reliability']).toBe(100);
      expect(output.pillarScores['security']).toBe(0);
      expect(output.globalScore).toBe(50);
    });

    it('should return 0 when no pillar scores exist', () => {
      // No rulepacks = no pillar scores
      const output = policy.apply([]);

      expect(output.globalScore).toBe(0);
    });
  });
});
