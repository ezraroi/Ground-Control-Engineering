// apps/api/test/integration/safety-net-pipeline.test.ts
// Integration test for Safety Net (Production Health) pipeline
// Tests: Collector → Check → Enricher → Snapshot with mocked Datadog API

import { describe, it, expect, beforeEach } from 'vitest';
import { CollectorRegistry } from '../../src/engine/registries/collector-registry.js';
import { CheckRegistry } from '../../src/engine/registries/check-registry.js';
import { Orchestrator } from '../../src/engine/core/orchestrator.js';
import { Enricher } from '../../src/enrichment/enricher.js';
import { ScoringPolicyV1 } from '../../src/enrichment/scoring-policy.js';
import { RuntimeStabilityCheck } from '../../src/engine/checks/safety-net/runtime-stability.js';
import type { Collector, CollectorResult } from '../../src/domain/interfaces/collector.js';
import type { DatadogData } from '../../src/engine/collectors/datadog/types.js';
import type { ServiceIdentity } from '../../src/domain/entities/service.js';
import type { GroundControlConfig } from '../../src/config/loader.js';
import type { PillarConfig } from '../../src/domain/interfaces/pillar.js';
import { ConfigResolver } from '../../src/config/config-resolver.js';

// ============================================================
// Mock Datadog Collector (mocks at collector level, not client)
// ============================================================

function createMockDatadogCollector(scenario: 'gold' | 'silver' | 'bronze' | 'fail'): Collector<DatadogData> {
  const now = new Date();
  const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  // Build mock data based on scenario
  // Score-based thresholds: GOLD(0), SILVER(2), BRONZE(5)
  // Score = totalCrashes (restarts + oomKills + crashLoops)
  const fleetSize = 100;
  
  const scenarioData: Record<string, { totalCrashes: number; restarts: DatadogData['restarts']; oomKills: DatadogData['oomKills']; crashLoops: DatadogData['crashLoops'] }> = {
    gold: {
      totalCrashes: 0, // Score 0 → GOLD
      restarts: { total: 0, podsAffected: 0, maxPerPod: 0, perPodBreakdown: [] },
      oomKills: { total: 0, podsAffected: 0 },
      crashLoops: { total: 0, podsAffected: 0 },
    },
    silver: {
      totalCrashes: 1, // Score 1 → SILVER (0 < 1 ≤ 2)
      restarts: { total: 1, podsAffected: 1, maxPerPod: 1, perPodBreakdown: [{ pod: 'pod-1', count: 1 }] },
      oomKills: { total: 0, podsAffected: 0 },
      crashLoops: { total: 0, podsAffected: 0 },
    },
    bronze: {
      totalCrashes: 4, // Score 4 → BRONZE (2 < 4 ≤ 5)
      restarts: { total: 3, podsAffected: 2, maxPerPod: 2, perPodBreakdown: [{ pod: 'pod-1', count: 2 }] },
      oomKills: { total: 1, podsAffected: 1 },
      crashLoops: { total: 0, podsAffected: 0 },
    },
    fail: {
      totalCrashes: 10, // Score 10 → FAIL (> 5)
      restarts: { total: 8, podsAffected: 4, maxPerPod: 3, perPodBreakdown: [
        { pod: 'pod-1', count: 3 },
        { pod: 'pod-2', count: 2 },
        { pod: 'pod-3', count: 2 },
        { pod: 'pod-4', count: 1 },
      ]},
      oomKills: { total: 2, podsAffected: 2 },
      crashLoops: { total: 0, podsAffected: 0 },
    },
  };

  const mockData: DatadogData = {
    windowStart: windowStart.toISOString(),
    windowEnd: now.toISOString(),
    windowHours: 24,
    restarts: scenarioData[scenario].restarts,
    oomKills: scenarioData[scenario].oomKills,
    crashLoops: scenarioData[scenario].crashLoops,
    fleet: {
      desiredReplicas: fleetSize,
      namespace: 'default',
      cluster: 'prod-cluster',
      workloadName: 'test-service',
    },
    collectedAt: now.toISOString(),
  };

  return {
    key: 'datadog',
    name: 'Mock Datadog Collector',
    async collect(service: ServiceIdentity): Promise<CollectorResult<DatadogData>> {
      if (!service.cluster) {
        return {
          success: false,
          kind: 'NOT_APPLICABLE',
          message: 'Service has no cluster metadata',
        };
      }
      return { success: true, data: mockData };
    },
  };
}

// ============================================================
// Test Configuration Factory
// ============================================================

function createTestConfig(): { config: GroundControlConfig; pillars: PillarConfig[] } {
  const pillars: PillarConfig[] = [
    {
      id: 'production_health',
      name: 'Production Health',
      description: 'Runtime stability',
    },
  ];

  const rulepacks = [
      {
        id: 'safety_net',
        name: 'The Safety Net',
        pillarId: 'production_health',
        applicableWhen: { contextKey: 'datadog' },
        badge: {
          type: 'LADDER' as const,
          baseline: 'GOLD' as const,
          // Simple numeric thresholds (score-based: lower = better)
          thresholds: {
            gold: 0,     // Zero crashes = GOLD
            silver: 2,   // ≤2 crashes = SILVER
            bronze: 5,   // ≤5 crashes = BRONZE
          },
        },
        rules: [
          {
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            params: {
              windowHours: 24,
              containerFilter: 'main',
              // Note: No thresholds in params - they live at badge level
            },
            implication: 'Crashes destabilize the service',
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
    cluster: 'prod-cluster',
  };
}

// ============================================================
// Integration Tests
// ============================================================

describe('Safety Net Pipeline Integration', () => {
  let collectorRegistry: CollectorRegistry;
  let checkRegistry: CheckRegistry;
  let enricher: Enricher;
  let scoringPolicy: ScoringPolicyV1;
  let orchestrator: Orchestrator;
  let service: ServiceIdentity;

  function setupPipeline(scenario: 'gold' | 'silver' | 'bronze' | 'fail') {
    const { config, pillars } = createTestConfig();
    service = createTestService();

    // Create registries
    collectorRegistry = new CollectorRegistry();
    checkRegistry = new CheckRegistry();

    // Register mock collector (mocks at collector level, not client)
    const mockCollector = createMockDatadogCollector(scenario);
    collectorRegistry.register(mockCollector);

    // Register check
    checkRegistry.register(RuntimeStabilityCheck);

    // Create enricher and scoring
    enricher = new Enricher();
    scoringPolicy = new ScoringPolicyV1(pillars);

    // Create orchestrator
    orchestrator = new Orchestrator(
      collectorRegistry,
      checkRegistry,
      config,
      enricher,
      scoringPolicy,
    );
  }

  describe('GOLD tier scenario (no crashes)', () => {
    beforeEach(() => {
      setupPipeline('gold');
    });

    it('produces GOLD badge level with score 100', async () => {
      const snapshot = await orchestrator.evaluate(service);

      // Find safety_net rulepack result
      const safetyNet = snapshot.rulepackResults.find(r => r.rulepackId === 'safety_net');
      expect(safetyNet).toBeDefined();

      // Badge assertions
      expect(safetyNet?.badge.badgeType).toBe('LADDER');
      expect(safetyNet?.badge.badgeLevel).toBe('GOLD');
      expect(safetyNet?.badge.baselineMet).toBe(true);

      // Score assertion
      expect(safetyNet?.rulepackScore).toBe(100);

      // Pillar mastery
      expect(snapshot.pillarReadiness['production_health']).toBe('FLIGHT_READY');
    });

    it('check returns PASS status with score in observedValue', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const safetyNet = snapshot.rulepackResults.find(r => r.rulepackId === 'safety_net');
      const runtimeCheck = safetyNet?.checks.find(c => c.checkId === 'runtime_stability');

      expect(runtimeCheck?.status).toBe('PASS');
      
      const observed = runtimeCheck?.observedValue as { value: number; totalCrashes: number };
      expect(observed.value).toBe(0);
      expect(observed.totalCrashes).toBe(0);
    });
  });

  describe('SILVER tier scenario (minor crashes)', () => {
    beforeEach(() => {
      setupPipeline('silver');
    });

    it('produces SILVER badge level with rulepackScore 80', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const safetyNet = snapshot.rulepackResults.find(r => r.rulepackId === 'safety_net');
      const runtimeCheck = safetyNet?.checks.find(c => c.checkId === 'runtime_stability');
      const observed = runtimeCheck?.observedValue as { value: number };

      expect(safetyNet?.badge.badgeLevel).toBe('SILVER');
      expect(safetyNet?.rulepackScore).toBe(80);
      expect(observed.value).toBe(1); // 1 crash
    });
  });

  describe('FAIL tier scenario (significant crashes)', () => {
    beforeEach(() => {
      setupPipeline('fail');
    });

    it('produces FAIL badge level when below all tier thresholds', async () => {
      const snapshot = await orchestrator.evaluate(service);

      const safetyNet = snapshot.rulepackResults.find(r => r.rulepackId === 'safety_net');
      const runtimeCheck = safetyNet?.checks.find(c => c.checkId === 'runtime_stability');
      const observed = runtimeCheck?.observedValue as { value: number };

      expect(observed.value).toBe(10); // 10 crashes (> bronze threshold of 5)
      // FAIL is now a distinct badge level (unified model)
      expect(safetyNet?.badge.badgeLevel).toBe('NOT_MET');
      expect(safetyNet?.badge.baselineMet).toBe(false);
      // FAIL badge level = 0 points (per scoring policy)
      expect(safetyNet?.rulepackScore).toBe(0);
    });
  });
});
