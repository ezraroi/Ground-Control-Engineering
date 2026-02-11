// apps/api/test/integration/resource-tuning-pipeline.test.ts
// Integration test for Resource Tuning (Operational Excellence) pipeline
// Tests: Collector → Check → Enricher with mocked collectors

import { describe, it, expect, beforeEach } from 'vitest';
import { CollectorRegistry } from '../../src/engine/registries/collector-registry.js';
import { CheckRegistry } from '../../src/engine/registries/check-registry.js';
import { Orchestrator } from '../../src/engine/core/orchestrator.js';
import { Enricher } from '../../src/enrichment/enricher.js';
import { ScoringPolicyV1 } from '../../src/enrichment/scoring-policy.js';
import { K8sRequestsConfiguredCheck } from '../../src/engine/checks/gitops/k8s-requests-configured.js';
import { ResourceEfficiencyCheck } from '../../src/engine/checks/datadog/resource-efficiency.js';
import type { Collector, CollectorResult } from '../../src/domain/interfaces/collector.js';
import type { GitOpsData, K8sWorkloadManifest, GitOpsAnalysis, ContainerResources } from '../../src/engine/collectors/gitops/types.js';
import type { DatadogData, ResourceEfficiencyData } from '../../src/engine/collectors/datadog/types.js';
import type { ServiceIdentity } from '../../src/domain/entities/service.js';
import type { GroundControlConfig } from '../../src/config/loader.js';
import type { PillarConfig } from '../../src/domain/interfaces/pillar.js';
import { ConfigResolver } from '../../src/config/config-resolver.js';

// ============================================================
// Mock GitOps Collector
// ============================================================

function createMockGitOpsCollector(scenario: 'configured' | 'missing_cpu' | 'missing_memory' | 'missing_both'): Collector<GitOpsData> {
  const now = new Date();

  // Build container resources based on scenario
  const mainContainerResources: ContainerResources = {
    containerName: 'main',
    requests: scenario === 'configured' ? { cpu: '100m', memory: '128Mi' } :
              scenario === 'missing_cpu' ? { memory: '128Mi' } :
              scenario === 'missing_memory' ? { cpu: '100m' } :
              undefined,
  };

  const workload: K8sWorkloadManifest = {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    name: 'test-deployment',
    namespace: 'default',
    configMapRefs: [],
    secretRefs: [],
    containerNames: ['main'],
    containerImages: [
      {
        containerName: 'main',
        image: 'test-image:v1.0.0',
        isTagBased: true,
        isCommitSha: false,
      },
    ],
    containerResources: [mainContainerResources],
    hasReadinessProbe: true,
    hasLivenessProbe: true,
  };

  const analysis: GitOpsAnalysis = {
    workloadType: 'Deployment',
    workloadName: 'test-deployment',
    configMapsDefined: [],
    configMapsReferenced: [],
    configMapsOrphaned: [],
    configMapsExternal: [],
    secretsDefined: [],
    secretsReferenced: [],
    hasExternalizedConfig: false,
    hasReadinessProbe: true,
    hasLivenessProbe: true,
    hasAutoscaler: false,
    autoscalerType: 'none',
    autoscalerName: null,
    hasMainContainer: true,
    mainContainerImage: null,
    containerImages: workload.containerImages,
    mainContainerResources,
    hasMainCpuRequest: !!mainContainerResources.requests?.cpu,
    hasMainMemoryRequest: !!mainContainerResources.requests?.memory,
  };

  const mockData: GitOpsData = {
    basePath: '.af/deployments/test-service/environments/production/euw1',
    environment: 'production',
    region: 'euw1',
    collectedAt: now.toISOString(),
    resources: [],
    workloads: [workload],
    configMaps: [],
    secrets: [],
    services: [],
    analysis,
    manifestFiles: ['deployment.yaml'],
    parseErrors: [],
  };

  return {
    key: 'gitops',
    name: 'Mock GitOps Collector',
    async collect(service: ServiceIdentity): Promise<CollectorResult<GitOpsData>> {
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
// Mock Datadog Collector with Resource Efficiency
// ============================================================

function createMockDatadogCollector(scenario: 'gold' | 'silver' | 'bronze' | 'fail'): Collector<DatadogData> {
  const now = new Date();
  const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  // Score-based efficiency scenarios:
  // Gold: 0 deviations (both metrics in optimal range)
  // Silver: 1-2 deviations 
  // Bronze: 3-4 deviations
  // Fail: >4 deviations
  //
  // Optimal ranges: CPU(50-85%), Memory(60-90%)
  const scenarioEfficiency: Record<string, ResourceEfficiencyData> = {
    gold: {
      // Both metrics in optimal range - score 0
      cpu: { requestAvg: 1.0, usageP90: 0.7, efficiencyPct: 70 }, // 70% in 50-85
      memory: { requestAvg: 1073741824, usageP90: 805306368, efficiencyPct: 75 }, // 75% in 60-90
      cpuThrottling: { throttledSeconds24h: 0, throttledPeriods24h: 0, periods24h: 1000, throttledPeriodsPct: 0 },
      scope: { usedDeploymentScope: true, usedRolloutScope: false, tags: [] },
    },
    silver: {
      // 1 deviation: CPU below optimal min - score 2
      cpu: { requestAvg: 1.0, usageP90: 0.3, efficiencyPct: 30 }, // 30% < 50 min (20pt below)
      memory: { requestAvg: 1073741824, usageP90: 805306368, efficiencyPct: 75 }, // 75% in range
      cpuThrottling: { throttledSeconds24h: 10, throttledPeriods24h: 100, periods24h: 1000, throttledPeriodsPct: 10 },
      scope: { usedDeploymentScope: true, usedRolloutScope: false, tags: [] },
    },
    bronze: {
      // Both metrics out of range - score 4
      cpu: { requestAvg: 1.0, usageP90: 0.15, efficiencyPct: 15 }, // 15% < 50 min (35pt below)
      memory: { requestAvg: 1073741824, usageP90: 536870912, efficiencyPct: 50 }, // 50% < 60 min (10pt below)
      cpuThrottling: { throttledSeconds24h: 50, throttledPeriods24h: 500, periods24h: 1000, throttledPeriodsPct: 50 },
      scope: { usedDeploymentScope: true, usedRolloutScope: false, tags: [] },
    },
    fail: {
      // Significant deviations - score > 4
      // deviationScore for each metric: 0=optimal, 1=slightly off, 2=far off
      // CPU at 2% (very far from 50-85 optimal) → score 2
      // Memory at 5% (very far from 60-90 optimal) → score 2 + penalty
      // Total should exceed bronze threshold of 4
      cpu: { requestAvg: 1.0, usageP90: 0.02, efficiencyPct: 2 }, // 2% << 50 min
      memory: { requestAvg: 1073741824, usageP90: 53687091, efficiencyPct: 5 }, // 5% << 60 min
      cpuThrottling: { throttledSeconds24h: 100, throttledPeriods24h: 800, periods24h: 1000, throttledPeriodsPct: 80 },
      scope: { usedDeploymentScope: true, usedRolloutScope: false, tags: [] },
    },
  };

  const mockData: DatadogData = {
    windowStart: windowStart.toISOString(),
    windowEnd: now.toISOString(),
    windowHours: 24,
    restarts: { total: 0, podsAffected: 0, maxPerPod: 0, perPodBreakdown: [] },
    oomKills: { total: 0, podsAffected: 0 },
    crashLoops: { total: 0, podsAffected: 0 },
    fleet: {
      desiredReplicas: 10,
      namespace: 'default',
      cluster: 'prod-cluster',
      workloadName: 'test-service',
    },
    resources: scenarioEfficiency[scenario],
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
      id: 'cloud_native',
      name: 'Cloud Native',
      description: 'Deployment safety, CI/CD practices, and resource management',
    },
  ];

  const rulepacks = [
      {
        id: 'cloud_native',
        name: 'Cloud Native',
        pillarId: 'cloud_native',
        applicableWhen: { contextKey: 'gitops' },
        badge: { type: 'GATEKEEPER' as const, baseline: 'PASS' as const },
        rules: [
          {
            ruleId: 'requests_configured',
            checkId: 'k8s_requests_configured',
            params: {
              contextKey: 'gitops',
              requireCpu: true,
              requireMemory: true,
              containerSelector: 'main',
              workloadKinds: ['Deployment', 'Rollout'],
            },
            // Threshold: PASS when no resources are missing
            threshold: {
              field: 'missingResources.length',
              operator: 'equals' as const,
              value: 0,
            },
            implication: 'Missing resource requests lead to unpredictable scheduling',
            impact: 'HIGH' as const,
            effort: 'SMALL' as const,
          },
        ],
      },
      {
        id: 'resource_efficiency',
        name: 'Right-Sizing',
        pillarId: 'cloud_native',
        applicableWhen: { contextKey: 'datadog' },
        badge: {
          type: 'LADDER' as const,
          baseline: 'BRONZE' as const,
          // Simple numeric thresholds (score = composite deviation, lower = better)
          thresholds: {
            gold: 0,     // Perfect - no deviation from optimal ranges
            silver: 2,   // Minor deviation
            bronze: 4,   // Moderate deviation
          },
        },
        rules: [
          {
            ruleId: 'resource_efficiency_composite',
            checkId: 'resource_efficiency',
            params: {
              // Optimal ranges for both CPU and memory
              cpuOptimalRange: { min: 50, max: 85 },
              memoryOptimalRange: { min: 60, max: 90 },
            },
            implication: 'Inefficient resource allocation wastes resources or causes throttling/OOMKills',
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
    repoUrl: 'https://gitlab.com/test/repo',
    cluster: 'prod-cluster',
  };
}

// ============================================================
// Integration Tests
// ============================================================

describe('Resource Tuning Pipeline Integration', () => {
  let collectorRegistry: CollectorRegistry;
  let checkRegistry: CheckRegistry;
  let enricher: Enricher;
  let scoringPolicy: ScoringPolicyV1;
  let orchestrator: Orchestrator;
  let service: ServiceIdentity;

  function setupPipeline(
    gitOpsScenario: 'configured' | 'missing_cpu' | 'missing_memory' | 'missing_both',
    datadogScenario?: 'gold' | 'silver' | 'bronze' | 'fail'
  ) {
    const { config, pillars } = createTestConfig();
    service = createTestService();

    // Create registries
    collectorRegistry = new CollectorRegistry();
    checkRegistry = new CheckRegistry();

    // Register mock collectors
    collectorRegistry.register(createMockGitOpsCollector(gitOpsScenario));
    if (datadogScenario) {
      collectorRegistry.register(createMockDatadogCollector(datadogScenario));
    }

    // Register checks
    checkRegistry.register(K8sRequestsConfiguredCheck);
    checkRegistry.register(ResourceEfficiencyCheck);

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

  describe('Resource Hygiene (GitOps-based, GATEKEEPER)', () => {
    describe('PASS scenario (all resources configured)', () => {
      beforeEach(() => {
        setupPipeline('configured');
      });

      it('produces PASS badge level when all resources are configured', async () => {
        const snapshot = await orchestrator.evaluate(service);

        const cloudNativeResult = snapshot.rulepackResults.find(r => r.rulepackId === 'cloud_native');
        expect(cloudNativeResult).toBeDefined();
        expect(cloudNativeResult?.badge.badgeType).toBe('GATEKEEPER');
        expect(cloudNativeResult?.badge.badgeLevel).toBe('PASS');
        expect(cloudNativeResult?.badge.baselineMet).toBe(true);
        expect(cloudNativeResult?.rulepackScore).toBe(100);
      });

      it('check returns PASS status with resource details', async () => {
        const snapshot = await orchestrator.evaluate(service);

        const cloudNativeResult = snapshot.rulepackResults.find(r => r.rulepackId === 'cloud_native');
        const requestsCheck = cloudNativeResult?.checks.find(c => c.checkId === 'k8s_requests_configured');

        expect(requestsCheck?.status).toBe('PASS');
        
        const observed = requestsCheck?.observedValue as { hasCpuRequest: boolean; hasMemoryRequest: boolean };
        expect(observed.hasCpuRequest).toBe(true);
        expect(observed.hasMemoryRequest).toBe(true);
      });
    });

    describe('FAIL scenario (missing CPU request)', () => {
      beforeEach(() => {
        setupPipeline('missing_cpu');
      });

      it('produces FAIL badge level when CPU request is missing', async () => {
        const snapshot = await orchestrator.evaluate(service);

        const cloudNativeResult = snapshot.rulepackResults.find(r => r.rulepackId === 'cloud_native');
        const requestsCheck = cloudNativeResult?.checks.find(c => c.checkId === 'k8s_requests_configured');
        const observed = requestsCheck?.observedValue as { missingResources: string[] };

        expect(requestsCheck?.status).toBe('NOT_MET');
        expect(observed.missingResources).toContain('cpu');
        expect(cloudNativeResult?.badge.badgeLevel).toBe('NOT_MET');
        expect(cloudNativeResult?.badge.baselineMet).toBe(false);
      });
    });
  });

  describe('Resource Efficiency (Datadog-based, LADDER)', () => {
    describe('GOLD tier scenario (optimal efficiency)', () => {
      beforeEach(() => {
        setupPipeline('configured', 'gold');
      });

      it('produces GOLD badge level when both CPU and memory efficiency are optimal', async () => {
        const snapshot = await orchestrator.evaluate(service);

        const efficiencyResult = snapshot.rulepackResults.find(r => r.rulepackId === 'resource_efficiency');
        expect(efficiencyResult).toBeDefined();
        expect(efficiencyResult?.badge.badgeType).toBe('LADDER');
        expect(efficiencyResult?.badge.badgeLevel).toBe('GOLD');
        expect(efficiencyResult?.badge.baselineMet).toBe(true);
        expect(efficiencyResult?.rulepackScore).toBe(100);
      });

      it('composite check returns score 0 (no deviation)', async () => {
        const snapshot = await orchestrator.evaluate(service);

        const efficiencyResult = snapshot.rulepackResults.find(r => r.rulepackId === 'resource_efficiency');
        const compositeCheck = efficiencyResult?.checks.find(c => c.ruleId === 'resource_efficiency_composite');

        expect(compositeCheck?.status).toBe('PASS');
        
        const observed = compositeCheck?.observedValue as { value: number };
        expect(observed.value).toBe(0); // No deviation from optimal ranges
      });
    });

    describe('SILVER tier scenario (minor deviation)', () => {
      beforeEach(() => {
        setupPipeline('configured', 'silver');
      });

      it('produces SILVER badge level (value 1-2)', async () => {
        const snapshot = await orchestrator.evaluate(service);

        const efficiencyResult = snapshot.rulepackResults.find(r => r.rulepackId === 'resource_efficiency');
        const compositeCheck = efficiencyResult?.checks.find(c => c.ruleId === 'resource_efficiency_composite');
        const observed = compositeCheck?.observedValue as { value: number };

        expect(observed.value).toBeGreaterThanOrEqual(0);
        expect(observed.value).toBeLessThanOrEqual(2);
        expect(efficiencyResult?.badge.badgeLevel).toBe('SILVER');
        expect(efficiencyResult?.rulepackScore).toBe(80);
      });
    });

    describe('BRONZE tier scenario (moderate deviation)', () => {
      beforeEach(() => {
        setupPipeline('configured', 'bronze');
      });

      it('produces BRONZE badge level (value 3-4)', async () => {
        const snapshot = await orchestrator.evaluate(service);

        const efficiencyResult = snapshot.rulepackResults.find(r => r.rulepackId === 'resource_efficiency');
        const compositeCheck = efficiencyResult?.checks.find(c => c.ruleId === 'resource_efficiency_composite');
        const observed = compositeCheck?.observedValue as { value: number };

        expect(observed.value).toBeGreaterThan(2);
        expect(observed.value).toBeLessThanOrEqual(4);
        expect(efficiencyResult?.badge.badgeLevel).toBe('BRONZE');
        expect(efficiencyResult?.rulepackScore).toBe(60);
      });
    });

    describe('Worst case scenario (max deviation)', () => {
      beforeEach(() => {
        setupPipeline('configured', 'fail');
      });

      it('produces BRONZE badge level (max value = 4, matches bronze threshold)', async () => {
        const snapshot = await orchestrator.evaluate(service);

        const efficiencyResult = snapshot.rulepackResults.find(r => r.rulepackId === 'resource_efficiency');
        const compositeCheck = efficiencyResult?.checks.find(c => c.ruleId === 'resource_efficiency_composite');
        const observed = compositeCheck?.observedValue as { value: number };

        // Max value from check is 4 (2 per metric × 2 metrics)
        // Value 4 = bronze threshold, so we get BRONZE
        expect(observed.value).toBe(4);
        expect(efficiencyResult?.badge.badgeLevel).toBe('BRONZE');
        // BRONZE meets the BRONZE baseline requirement
        expect(efficiencyResult?.badge.baselineMet).toBe(true);
        expect(efficiencyResult?.rulepackScore).toBe(60);
      });
    });
  });
});
