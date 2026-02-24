// apps/api/test/integration/ci-pipeline.test.ts
// Integration test for CI Pipeline (Operational Excellence) - stability and speed
// Tests: Collector → Check → Enricher → Snapshot with mocked GitLab API

import { describe, it, expect, beforeEach } from 'vitest';
import { CollectorRegistry } from '../../src/engine/registries/collector-registry.js';
import { CheckRegistry } from '../../src/engine/registries/check-registry.js';
import { Orchestrator } from '../../src/engine/core/orchestrator.js';
import { Enricher } from '../../src/enrichment/enricher.js';
import { ScoringPolicyV1 } from '../../src/enrichment/scoring-policy.js';
import { ChangeStabilityCheck } from '../../src/engine/checks/ci/change-stability.js';
import { DeploymentSpeedCheck } from '../../src/engine/checks/ci/deployment-speed.js';
import type { Collector, CollectorResult } from '../../src/domain/interfaces/collector.js';
import type { CiData, MergeEvent } from '../../src/engine/collectors/ci/types.js';
import type { ServiceIdentity } from '../../src/domain/entities/service.js';
import type { GroundControlConfig } from '../../src/config/loader.js';
import type { PillarConfig } from '../../src/domain/interfaces/pillar.js';
import { ConfigResolver } from '../../src/config/config-resolver.js';

// ============================================================
// Mock CI Collector (mocks at collector level, not client)
// ============================================================

interface CiScenario {
  mergeEvents: MergeEvent[];
}

function createMockCiCollector(scenario: CiScenario): Collector<CiData> {
  const mockData: CiData = {
    source: 'gitlab_native',
    defaultBranch: 'main',
    windowSize: 10,
    mergeEvents: scenario.mergeEvents,
    collectedAt: new Date().toISOString(),
  };

  return {
    key: 'ci',
    name: 'Mock CI Collector',
    async collect(service: ServiceIdentity): Promise<CollectorResult<CiData>> {
      if (!service.repoUrl) {
        return {
          success: false,
          kind: 'NOT_APPLICABLE',
          message: 'Service has no repository URL',
        };
      }
      return { success: true, data: mockData };
    },
  };
}

// ============================================================
// Scenario Factories
// ============================================================

function createMergeEvent(
  mrIid: number,
  status: 'success' | 'failed',
  durationSeconds: number,
  isClean: boolean,
  flakyJobs: string[] = []
): MergeEvent {
  return {
    mrId: mrIid * 1000,
    mrIid,
    title: `MR #${mrIid}`,
    mergedAt: new Date(Date.now() - mrIid * 3600000).toISOString(), // Stagger by hours
    author: 'developer',
    pipeline: {
      id: mrIid * 100,
      ref: 'main',
      status,
      durationSeconds,
      webUrl: `https://gitlab.com/pipeline/${mrIid * 100}`,
      isClean,
      flakyJobs,
    },
  };
}

function createStabilityScenario(type: 'all_clean' | 'some_flaky' | 'many_failures'): CiScenario {
  switch (type) {
    case 'all_clean':
      // All 10 merges are clean (success, no retries)
      return {
        mergeEvents: Array.from({ length: 10 }, (_, i) =>
          createMergeEvent(i + 1, 'success', 300, true)
        ),
      };
    case 'some_flaky':
      // 8 clean, 2 flaky (80% clean rate)
      return {
        mergeEvents: [
          ...Array.from({ length: 8 }, (_, i) =>
            createMergeEvent(i + 1, 'success', 300, true)
          ),
          createMergeEvent(9, 'success', 400, false, ['test-job']),
          createMergeEvent(10, 'success', 350, false, ['lint-job', 'test-job']),
        ],
      };
    case 'many_failures':
      // 5 clean, 3 flaky, 2 failed (50% clean rate)
      return {
        mergeEvents: [
          ...Array.from({ length: 5 }, (_, i) =>
            createMergeEvent(i + 1, 'success', 300, true)
          ),
          createMergeEvent(6, 'success', 400, false, ['test-job']),
          createMergeEvent(7, 'success', 350, false, ['build-job']),
          createMergeEvent(8, 'success', 500, false, ['deploy-job']),
          createMergeEvent(9, 'failed', 200, false),
          createMergeEvent(10, 'failed', 150, false),
        ],
      };
  }
}

function createSpeedScenario(type: 'gold' | 'silver' | 'bronze' | 'fail'): CiScenario {
  // Thresholds: gold=480s (8m), silver=900s (15m), bronze=1500s (25m)
  // P90 of 10 elements = index 8 (9th element when sorted)
  
  switch (type) {
    case 'gold':
      // P90 = ~400s (under 480s gold threshold)
      return {
        mergeEvents: [
          createMergeEvent(1, 'success', 200, true),
          createMergeEvent(2, 'success', 250, true),
          createMergeEvent(3, 'success', 280, true),
          createMergeEvent(4, 'success', 300, true),
          createMergeEvent(5, 'success', 320, true),
          createMergeEvent(6, 'success', 350, true),
          createMergeEvent(7, 'success', 380, true),
          createMergeEvent(8, 'success', 400, true), // P90 lands here
          createMergeEvent(9, 'success', 420, true),
          createMergeEvent(10, 'success', 450, true),
        ],
      };
    case 'silver':
      // P90 = ~700s (under 900s silver threshold, over 480s gold)
      return {
        mergeEvents: [
          createMergeEvent(1, 'success', 400, true),
          createMergeEvent(2, 'success', 450, true),
          createMergeEvent(3, 'success', 500, true),
          createMergeEvent(4, 'success', 550, true),
          createMergeEvent(5, 'success', 600, true),
          createMergeEvent(6, 'success', 620, true),
          createMergeEvent(7, 'success', 650, true),
          createMergeEvent(8, 'success', 680, true),
          createMergeEvent(9, 'success', 700, true), // P90 lands here
          createMergeEvent(10, 'success', 800, true),
        ],
      };
    case 'bronze':
      // P90 = ~1200s (under 1500s bronze threshold, over 900s silver)
      return {
        mergeEvents: [
          createMergeEvent(1, 'success', 800, true),
          createMergeEvent(2, 'success', 850, true),
          createMergeEvent(3, 'success', 900, true),
          createMergeEvent(4, 'success', 950, true),
          createMergeEvent(5, 'success', 1000, true),
          createMergeEvent(6, 'success', 1050, true),
          createMergeEvent(7, 'success', 1100, true),
          createMergeEvent(8, 'success', 1150, true),
          createMergeEvent(9, 'success', 1200, true), // P90 lands here
          createMergeEvent(10, 'success', 1400, true),
        ],
      };
    case 'fail':
      // P90 = ~2000s (over 1500s bronze threshold)
      return {
        mergeEvents: [
          createMergeEvent(1, 'success', 1600, true),
          createMergeEvent(2, 'success', 1650, true),
          createMergeEvent(3, 'success', 1700, true),
          createMergeEvent(4, 'success', 1750, true),
          createMergeEvent(5, 'success', 1800, true),
          createMergeEvent(6, 'success', 1850, true),
          createMergeEvent(7, 'success', 1900, true),
          createMergeEvent(8, 'success', 1950, true),
          createMergeEvent(9, 'success', 2000, true), // P90 lands here
          createMergeEvent(10, 'success', 2500, true),
        ],
      };
  }
}

// ============================================================
// Test Configuration Factory
// ============================================================

function createStabilityTestConfig(): { config: GroundControlConfig; pillars: PillarConfig[] } {
  const pillars: PillarConfig[] = [
    {
      id: 'delivery_confidence',
      name: 'Delivery Confidence',
      description: 'CI/CD practices',
    },
  ];

  const rulepacks = [
      {
        id: 'ci_stability',
        name: 'CI Stability',
        pillarId: 'delivery_confidence',
        // Note: achievementType removed - now derived from check windowType (ROLLING → CIRCUIT)
        applicableWhen: { contextKey: 'ci' },
        badge: {
          // GATEKEEPER badge with threshold-based PASS/FAIL
          type: 'GATEKEEPER' as const,
          baseline: 'PASS' as const,
        },
        rules: [
          {
            ruleId: 'change_stability_rate',
            checkId: 'ci_change_stability',
            // TRUTH vs MEANING: Threshold determines PASS/FAIL, check returns cleanRate
            threshold: {
              field: 'cleanRate',
              operator: 'gte' as const,
              value: 0.9,
            },
            implication: 'Flaky CI erodes trust',
            impact: 'HIGH' as const,
            effort: 'MODERATE' as const,
          },
        ],
      },
    ];

  const config: GroundControlConfig = {
    pillars,
    rulepacks,
    spotlights: [],
    focusModes: [],
    configResolver: new ConfigResolver(rulepacks),
    engineConfig: { vitalityLookbackScans: 10 },
  };

  return { config, pillars };
}

function createSpeedTestConfig(): { config: GroundControlConfig; pillars: PillarConfig[] } {
  const pillars: PillarConfig[] = [
    {
      id: 'delivery_confidence',
      name: 'Delivery Confidence',
      description: 'CI/CD practices',
    },
  ];

  const rulepacks = [
      {
        id: 'ci_performance',
        name: 'Need for Speed',
        pillarId: 'delivery_confidence',
        applicableWhen: { contextKey: 'ci' },
        badge: {
          type: 'LADDER' as const,
          baseline: 'BRONZE' as const,
          // Simple numeric thresholds (score = P90 duration in seconds, lower = better)
          thresholds: {
            gold: 480,    // ≤8 minutes
            silver: 900,  // ≤15 minutes
            bronze: 1500, // ≤25 minutes
          },
        },
        rules: [
          {
            ruleId: 'deployment_speed_p90',
            checkId: 'ci_deployment_speed',
            params: {
              percentile: 0.90,
              minSamples: 5,
              // Note: No thresholds in params - they live at badge level
            },
            implication: 'Slow deployments delay hotfixes',
            impact: 'HIGH' as const,
            effort: 'MODERATE' as const,
          },
        ],
      },
    ];

  const config: GroundControlConfig = {
    pillars,
    rulepacks,
    spotlights: [],
    focusModes: [],
    configResolver: new ConfigResolver(rulepacks),
    engineConfig: { vitalityLookbackScans: 10 },
  };

  return { config, pillars };
}

function createTestService(): ServiceIdentity {
  return {
    id: 'test-service',
    displayName: 'test-service',
    teamId: 'platform',
    repoUrl: 'https://gitlab.com/org/test-service',
  };
}

// ============================================================
// CI Stability Integration Tests
// ============================================================

describe('CI Stability Pipeline Integration', () => {
  let collectorRegistry: CollectorRegistry;
  let checkRegistry: CheckRegistry;
  let enricher: Enricher;
  let scoringPolicy: ScoringPolicyV1;
  let orchestrator: Orchestrator;
  let service: ServiceIdentity;

  function setupPipeline(scenario: CiScenario) {
    const { config, pillars } = createStabilityTestConfig();
    service = createTestService();

    collectorRegistry = new CollectorRegistry();
    checkRegistry = new CheckRegistry();

    const mockCollector = createMockCiCollector(scenario);
    collectorRegistry.register(mockCollector);

    checkRegistry.register(ChangeStabilityCheck);

    enricher = new Enricher();
    scoringPolicy = new ScoringPolicyV1(pillars);

    orchestrator = new Orchestrator(
      collectorRegistry,
      checkRegistry,
      config,
      enricher,
      scoringPolicy,
    );
  }

  describe('Clean CI scenario (all clean merges)', () => {
    beforeEach(() => {
      setupPipeline(createStabilityScenario('all_clean'));
    });

    it('produces PASS badge level with score 100 when cleanRate meets threshold', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciStability = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_stability');
      expect(ciStability).toBeDefined();

      // GATEKEEPER badge with threshold: cleanRate >= 0.9
      expect(ciStability?.badge.badgeType).toBe('GATEKEEPER');
      expect(ciStability?.badge.badgeLevel).toBe('PASS');
      expect(ciStability?.badge.baselineMet).toBe(true);
      expect(ciStability?.rulepackScore).toBe(100);
    });

    it('check returns PASS status with cleanRate in observedValue', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciStability = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_stability');
      const stabilityCheck = ciStability?.checks.find(c => c.checkId === 'ci_change_stability');

      expect(stabilityCheck?.status).toBe('PASS');

      const observed = stabilityCheck?.observedValue as { 
        cleanRate: number;
        cleanMerges: number;
        totalMerges: number;
      };
      // 10/10 clean = 100% clean rate, meets 90% threshold
      expect(observed.cleanRate).toBe(1.0);
      expect(observed.cleanMerges).toBe(10);
      expect(observed.totalMerges).toBe(10);
    });
  });

  describe('Flaky CI scenario (some flaky merges)', () => {
    beforeEach(() => {
      setupPipeline(createStabilityScenario('some_flaky'));
    });

    it('produces FAIL badge level with score 0 when cleanRate below threshold', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciStability = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_stability');

      // 80% clean rate < 90% threshold = FAIL
      expect(ciStability?.badge.badgeLevel).toBe('NOT_MET');
      expect(ciStability?.badge.baselineMet).toBe(false);
      expect(ciStability?.rulepackScore).toBe(0);
    });

    it('check returns FAIL status with flaky events listed', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciStability = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_stability');
      const stabilityCheck = ciStability?.checks.find(c => c.checkId === 'ci_change_stability');

      expect(stabilityCheck?.status).toBe('NOT_MET');

      const observed = stabilityCheck?.observedValue as { 
        cleanRate: number;
        flakyEvents: Array<{ mrIid: number; flakyJobs: string[] }>;
      };
      expect(observed.cleanRate).toBe(0.8); // 8/10 = 80%, below 90% threshold
      expect(observed.flakyEvents).toHaveLength(2);
    });
  });

  describe('Mixed scenario with skipped pipelines excluded at collector level', () => {
    beforeEach(() => {
      // Simulates the real-world case: collector already filtered out skipped pipelines,
      // so only evaluable events (success/failed) reach the check.
      // 9 clean + 1 flaky = 90% clean rate, which meets the 90% threshold.
      setupPipeline({
        mergeEvents: [
          ...Array.from({ length: 9 }, (_, i) =>
            createMergeEvent(i + 1, 'success', 300, true)
          ),
          createMergeEvent(10, 'success', 400, false, ['test-job']),
        ],
      });
    });

    it('produces PASS badge when 9/10 clean (90% meets threshold) - skipped not counted', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciStability = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_stability');
      expect(ciStability).toBeDefined();

      expect(ciStability?.badge.badgeLevel).toBe('PASS');
      expect(ciStability?.badge.baselineMet).toBe(true);
      expect(ciStability?.rulepackScore).toBe(100);

      const stabilityCheck = ciStability?.checks.find(c => c.checkId === 'ci_change_stability');
      const observed = stabilityCheck?.observedValue as {
        cleanRate: number;
        cleanMerges: number;
        totalMerges: number;
        flakyEvents: Array<{ mrIid: number; flakyJobs: string[] }>;
      };

      expect(observed.cleanRate).toBe(0.9);
      expect(observed.cleanMerges).toBe(9);
      expect(observed.totalMerges).toBe(10);
      expect(observed.flakyEvents).toHaveLength(1);
    });
  });
});

// ============================================================
// CI Speed Integration Tests
// ============================================================

describe('CI Speed Pipeline Integration', () => {
  let collectorRegistry: CollectorRegistry;
  let checkRegistry: CheckRegistry;
  let enricher: Enricher;
  let scoringPolicy: ScoringPolicyV1;
  let orchestrator: Orchestrator;
  let service: ServiceIdentity;

  function setupPipeline(scenario: CiScenario) {
    const { config, pillars } = createSpeedTestConfig();
    service = createTestService();

    collectorRegistry = new CollectorRegistry();
    checkRegistry = new CheckRegistry();

    const mockCollector = createMockCiCollector(scenario);
    collectorRegistry.register(mockCollector);

    checkRegistry.register(DeploymentSpeedCheck);

    enricher = new Enricher();
    scoringPolicy = new ScoringPolicyV1(pillars);

    orchestrator = new Orchestrator(
      collectorRegistry,
      checkRegistry,
      config,
      enricher,
      scoringPolicy,
    );
  }

  describe('GOLD tier scenario (fast pipelines)', () => {
    beforeEach(() => {
      setupPipeline(createSpeedScenario('gold'));
    });

    it('produces GOLD badge level with score 100', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciPerformance = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_performance');
      expect(ciPerformance).toBeDefined();

      expect(ciPerformance?.badge.badgeType).toBe('LADDER');
      expect(ciPerformance?.badge.badgeLevel).toBe('GOLD');
      expect(ciPerformance?.badge.baselineMet).toBe(true);
      expect(ciPerformance?.rulepackScore).toBe(100);
    });

    it('check returns PASS status and GOLD tier with score in observedValue', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciPerformance = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_performance');
      const speedCheck = ciPerformance?.checks.find(c => c.checkId === 'ci_deployment_speed');

      expect(speedCheck?.status).toBe('PASS');
      expect(speedCheck?.tier).toBe('GOLD');

      const observed = speedCheck?.observedValue as { 
        value: number;
        p90DurationSeconds: number;
        sampleCount: number;
      };
      expect(observed.value).toBeLessThanOrEqual(480); // P90 duration (value)
      expect(observed.p90DurationSeconds).toBeLessThanOrEqual(480);
      expect(observed.sampleCount).toBe(10);
    });
  });

  describe('SILVER tier scenario (moderate pipelines)', () => {
    beforeEach(() => {
      setupPipeline(createSpeedScenario('silver'));
    });

    it('produces SILVER badge level with rulepackScore 80', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciPerformance = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_performance');

      expect(ciPerformance?.badge.badgeLevel).toBe('SILVER');
      expect(ciPerformance?.rulepackScore).toBe(80);
    });
  });

  describe('BRONZE tier scenario (slow pipelines)', () => {
    beforeEach(() => {
      setupPipeline(createSpeedScenario('bronze'));
    });

    it('produces BRONZE badge level with rulepackScore 60', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciPerformance = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_performance');

      expect(ciPerformance?.badge.badgeLevel).toBe('BRONZE');
      expect(ciPerformance?.rulepackScore).toBe(60);
      // BRONZE meets the baseline requirement
      expect(ciPerformance?.badge.baselineMet).toBe(true);
    });
  });

  describe('FAIL tier scenario (very slow pipelines)', () => {
    beforeEach(() => {
      setupPipeline(createSpeedScenario('fail'));
    });

    it('produces FAIL badge level when below all tier thresholds', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const ciPerformance = snapshot.rulepackResults.find(r => r.rulepackId === 'ci_performance');
      const speedCheck = ciPerformance?.checks.find(c => c.checkId === 'ci_deployment_speed');
      const observed = speedCheck?.observedValue as { value: number; p90DurationSeconds: number };

      expect(observed.value).toBeGreaterThan(1500); // P90 > bronze threshold
      expect(observed.p90DurationSeconds).toBeGreaterThan(1500);

      // Rule-level: enricher applies tier thresholds — below BRONZE = FAIL
      expect(speedCheck?.status).toBe('NOT_MET');
      expect(speedCheck?.tier).toBe('NOT_MET');

      // Badge-level: FAIL is a distinct badge level (unified model)
      expect(ciPerformance?.badge.badgeLevel).toBe('NOT_MET');
      expect(ciPerformance?.badge.baselineMet).toBe(false);
      // FAIL badge level = 0 points (per scoring policy)
      expect(ciPerformance?.rulepackScore).toBe(0);
    });
  });
});
