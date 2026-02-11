// scripts/lib/check-generator.ts
// Generate realistic TruthCheckResult for all 11 rulepacks
//
// DESIGN: Minimal Truth Snapshots
// - Only TRUTH fields are generated (what was observed)
// - CONFIG fields (name, implication, remediation, impact, effort, tags, affectsBadge)
//   are looked up at view-time via ConfigResolver

import type { SeededRandom } from './personas.js';

type CheckStatus = 'PASS' | 'NOT_MET' | 'WARN' | 'ERROR';
type BlockingStatus = 'EVALUABLE' | 'BLOCKED' | 'NEUTRAL';
type ErrorKind = 'COLLECTOR_FAILED' | 'NOT_APPLICABLE';

/**
 * Truth check result structure - contains only observed facts
 * 
 * This matches the API domain's TruthCheckResult interface.
 * Config fields (name, implication, remediation, impact, effort, blocking, tags)
 * are NOT included - they are looked up from YAML at view-time.
 */
export interface TruthCheckResult {
  // Identity (required for config lookup)
  ruleId: string;
  checkId: string;
  pillarId: string;
  rulepackId: string;

  // Truth (what was observed)
  status: CheckStatus;
  observedValue: unknown;
  displayValue: string;
  message?: string;
  
  /**
   * Per-rule tier for LADDER badges (Step 3: Meaning in unified model)
   * Only set for LADDER badge rules where threshold produced a tier.
   */
  tier?: 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET';

  // Blocking semantics (derived from truth)
  blockingStatus: BlockingStatus;
  errorKind?: ErrorKind;
  missingContextKey?: string;

  // Collector identification
  collector?: string;
}

/** Alias for check generator functions (no longer needs Omit since affectsBadge is view-derived) */
type RawCheckResult = TruthCheckResult;

/**
 * Check generator context
 */
interface CheckGeneratorContext {
  random: SeededRandom;
  isEarned: boolean;
  rulepackId: string;
  pillarId: string;
}

// ============================================================
// SAFETY_NET (production_health) - LADDER, CIRCUIT
// ============================================================

export function generateSafetyNetChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  // Generate tier based on earned status
  const tier = isEarned
    ? 'GOLD'
    : random.pick(['SILVER', 'BRONZE', 'NOT_MET'] as const);

  const crashesPerPod = tier === 'GOLD' ? 0 : tier === 'SILVER' ? 1 : tier === 'BRONZE' ? 2 : random.nextInt(3, 8);
  const podsAffectedPct = tier === 'GOLD' ? 0 : tier === 'SILVER' ? 0.3 : tier === 'BRONZE' ? 1.5 : random.nextFloat(2, 15);

  return [
    {
      ruleId: 'runtime_stability_24h',
      checkId: 'runtime_stability',
      pillarId,
      rulepackId,
      status: isEarned ? 'PASS' : 'NOT_MET',
      observedValue: {
        tier,
        crashesPerPod,
        podsAffectedPct: Math.round(podsAffectedPct * 100) / 100,
        windowHours: 24,
      },
      displayValue: tier === 'GOLD'
        ? 'No crashes in 24h'
        : `${crashesPerPod} crashes/pod, ${podsAffectedPct.toFixed(1)}% pods affected`,
      blockingStatus: 'EVALUABLE',
      collector: 'datadog',
    },
    {
      ruleId: 'readiness_probe_exists',
      checkId: 'gitops_probes_configured',
      pillarId,
      rulepackId,
      status: isEarned || random.nextBoolean(0.8) ? 'PASS' : 'NOT_MET',
      observedValue: { hasReadiness: isEarned || random.nextBoolean(0.8), hasLiveness: random.nextBoolean(0.7) },
      displayValue: isEarned ? 'Readiness probe configured' : 'Missing readiness probe',
      blockingStatus: 'EVALUABLE',
      collector: 'gitops',
    },
  ];
}

// ============================================================
// CLOUD_NATIVE (cloud_native) - GATEKEEPER, CORE
// ============================================================

export function generateCloudNativeChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  // When NOT earned, ensure at least one check fails
  let hasConfigMaps: boolean;
  let hasProbes: boolean;
  let hasCpuRequests: boolean;
  let hasMemoryRequests: boolean;

  if (isEarned) {
    hasConfigMaps = true;
    hasProbes = true;
    hasCpuRequests = true;
    hasMemoryRequests = true;
  } else {
    // Randomly decide which check fails (at least one must fail)
    const failConfig = random.nextBoolean(0.5);
    const failProbes = random.nextBoolean(0.5);
    const failRequests = random.nextBoolean(0.5);
    // Ensure at least one fails
    if (!failConfig && !failProbes && !failRequests) {
      hasConfigMaps = false; // Force config to fail
      hasProbes = random.nextBoolean(0.6);
      hasCpuRequests = random.nextBoolean(0.5);
      hasMemoryRequests = random.nextBoolean(0.5);
    } else {
      hasConfigMaps = !failConfig;
      hasProbes = !failProbes;
      // For requests, at least one of cpu/memory must be missing when failing
      if (failRequests) {
        const missCpu = random.nextBoolean(0.5);
        const missMem = random.nextBoolean(0.5);
        if (!missCpu && !missMem) {
          hasCpuRequests = false;
          hasMemoryRequests = random.nextBoolean(0.5);
        } else {
          hasCpuRequests = !missCpu;
          hasMemoryRequests = !missMem;
        }
      } else {
        hasCpuRequests = true;
        hasMemoryRequests = true;
      }
    }
  }

  const hasHPA = random.nextBoolean(0.5);
  const requestsConfigured = hasCpuRequests && hasMemoryRequests;

  return [
    {
      ruleId: 'externalized_config',
      checkId: 'gitops_configmap_used',
      pillarId,
      rulepackId,
      status: hasConfigMaps ? 'PASS' : 'NOT_MET',
      observedValue: { hasConfigMaps, hasSecrets: random.nextBoolean(0.6) },
      displayValue: hasConfigMaps ? 'ConfigMaps in use' : 'No externalized config found',
      blockingStatus: 'EVALUABLE',
      collector: 'gitops',
    },
    {
      ruleId: 'health_probes',
      checkId: 'gitops_probes_configured',
      pillarId,
      rulepackId,
      status: hasProbes ? 'PASS' : 'NOT_MET',
      observedValue: { hasLiveness: hasProbes, hasReadiness: hasProbes },
      displayValue: hasProbes ? 'Both probes configured' : 'Missing health probes',
      blockingStatus: 'EVALUABLE',
      collector: 'gitops',
    },
    {
      ruleId: 'requests_configured',
      checkId: 'k8s_requests_configured',
      pillarId,
      rulepackId,
      status: requestsConfigured ? 'PASS' : 'NOT_MET',
      observedValue: {
        hasCpuRequests,
        hasMemoryRequests,
        cpuRequest: hasCpuRequests ? `${random.nextInt(50, 500)}m` : null,
        memoryRequest: hasMemoryRequests ? `${random.nextInt(64, 512)}Mi` : null,
      },
      displayValue: requestsConfigured
        ? 'CPU & memory requests configured'
        : `Missing: ${!hasCpuRequests ? 'CPU' : ''}${!hasCpuRequests && !hasMemoryRequests ? ', ' : ''}${!hasMemoryRequests ? 'Memory' : ''} requests`,
      blockingStatus: 'EVALUABLE',
      collector: 'gitops',
    },
    {
      ruleId: 'hpa_configured',
      checkId: 'gitops_hpa_configured',
      pillarId,
      rulepackId,
      status: hasHPA ? 'PASS' : 'WARN',
      observedValue: { hasHPA, hasKEDA: false },
      displayValue: hasHPA ? 'HPA configured' : 'No autoscaling configured',
      blockingStatus: 'EVALUABLE',
      collector: 'gitops',
    },
  ];
}

// ============================================================
// SAFE_RELEASES (delivery_confidence) - GATEKEEPER, CORE
// ============================================================

export function generateSafeReleasesChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  // When NOT earned, ensure at least one check fails
  let hasCanary: boolean;
  let hasSemanticTags: boolean;

  if (isEarned) {
    hasCanary = true;
    hasSemanticTags = true;
  } else {
    // At least one must fail
    const failCanary = random.nextBoolean(0.6);
    const failTags = random.nextBoolean(0.5);
    if (!failCanary && !failTags) {
      hasCanary = false;
      hasSemanticTags = random.nextBoolean(0.5);
    } else {
      hasCanary = !failCanary;
      hasSemanticTags = !failTags;
    }
  }

  return [
    {
      ruleId: 'canary_deployment_enabled',
      checkId: 'gitops_canary_deployment',
      pillarId,
      rulepackId,
      status: hasCanary ? 'PASS' : 'NOT_MET',
      observedValue: { hasCanary, strategy: hasCanary ? 'canary' : 'recreate' },
      displayValue: hasCanary ? 'Canary rollout enabled' : 'No progressive delivery',
      blockingStatus: 'EVALUABLE',
      collector: 'gitops',
    },
    {
      ruleId: 'image_tag_based',
      checkId: 'gitops_image_tag_based',
      pillarId,
      rulepackId,
      status: hasSemanticTags ? 'PASS' : 'NOT_MET',
      observedValue: {
        hasSemanticTags,
        currentTag: hasSemanticTags ? `v1.${random.nextInt(0, 50)}.${random.nextInt(0, 20)}` : random.pick(['latest', 'main', `sha-${random.nextInt(1000000, 9999999)}`]),
      },
      displayValue: hasSemanticTags ? 'Semantic version tags in use' : 'Using non-release tags',
      blockingStatus: 'EVALUABLE',
      collector: 'gitops',
    },
  ];
}

// ============================================================
// SERVICE_COUPLING (production_health) - LADDER, CIRCUIT
// ============================================================

export function generateServiceCouplingChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  // Dependency count determines tier
  // GOLD: ≤3, SILVER: ≤5, BRONZE: ≤7
  const depCount = isEarned
    ? random.nextInt(1, 5) // SILVER or better
    : random.nextInt(4, 12);

  const tier = depCount <= 3 ? 'GOLD' : depCount <= 5 ? 'SILVER' : depCount <= 7 ? 'BRONZE' : 'NOT_MET';

  return [
    {
      ruleId: 'vulnerability_score',
      checkId: 'datadog_service_dependencies',
      pillarId,
      rulepackId,
      status: isEarned ? 'PASS' : 'NOT_MET',
      observedValue: {
        tier,
        dependencyCount: depCount,
        dependencies: Array.from({ length: depCount }, (_, i) => `service-${i + 1}`),
      },
      displayValue: `${depCount} direct dependencies (${tier})`,
      blockingStatus: 'EVALUABLE',
      collector: 'datadog',
    },
  ];
}

// ============================================================
// CI_STABILITY (delivery_confidence) - GATEKEEPER, CIRCUIT
// ============================================================

export function generateCiStabilityChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  const totalMerges = random.nextInt(5, 30);
  const cleanMerges = isEarned ? totalMerges : random.nextInt(Math.floor(totalMerges * 0.6), totalMerges - 1);
  const cleanRate = cleanMerges / totalMerges;

  return [
    {
      ruleId: 'change_stability_rate',
      checkId: 'ci_change_stability',
      pillarId,
      rulepackId,
      status: isEarned ? 'PASS' : 'NOT_MET',
      observedValue: {
        cleanRate: Math.round(cleanRate * 100) / 100,
        totalMerges,
        cleanMerges,
        failedMerges: totalMerges - cleanMerges,
      },
      displayValue: isEarned
        ? `100% clean merges (${totalMerges} total)`
        : `${Math.round(cleanRate * 100)}% clean (${totalMerges - cleanMerges} retries)`,
      blockingStatus: 'EVALUABLE',
      collector: 'ci',
    },
  ];
}

// ============================================================
// CI_PERFORMANCE (delivery_confidence) - LADDER, CIRCUIT
// ============================================================

export function generateCiPerformanceChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  // Duration thresholds: GOLD ≤480s, SILVER ≤900s, BRONZE ≤1500s
  const durationSeconds = isEarned
    ? random.nextInt(180, 900) // BRONZE or better
    : random.nextInt(300, 2400);

  const tier = durationSeconds <= 480 ? 'GOLD' : durationSeconds <= 900 ? 'SILVER' : durationSeconds <= 1500 ? 'BRONZE' : 'NOT_MET';

  const formatDuration = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}m ${secs}s`;
  };

  return [
    {
      ruleId: 'deployment_speed_p90',
      checkId: 'ci_deployment_speed',
      pillarId,
      rulepackId,
      status: isEarned ? 'PASS' : 'NOT_MET',
      observedValue: {
        tier,
        p90DurationSeconds: durationSeconds,
        sampleCount: random.nextInt(10, 50),
      },
      displayValue: `P90: ${formatDuration(durationSeconds)} (${tier})`,
      blockingStatus: 'EVALUABLE',
      collector: 'ci',
    },
  ];
}

// ============================================================
// RESOURCE_EFFICIENCY (cloud_native) - LADDER, CIRCUIT
// ============================================================

export function generateResourceEfficiencyChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  // CPU efficiency: GOLD 50-85%, SILVER 20-50% or 85-95%, BRONZE 10-20% or 95-100%
  const cpuEfficiency = isEarned
    ? random.nextFloat(20, 95) // BRONZE or better
    : random.nextFloat(5, 100);

  const cpuTier = cpuEfficiency >= 50 && cpuEfficiency <= 85 ? 'GOLD'
    : (cpuEfficiency >= 20 && cpuEfficiency < 50) || (cpuEfficiency > 85 && cpuEfficiency <= 95) ? 'SILVER'
    : (cpuEfficiency >= 10 && cpuEfficiency < 20) || (cpuEfficiency > 95 && cpuEfficiency <= 100) ? 'BRONZE'
    : 'NOT_MET';

  // Memory efficiency: GOLD 60-90%, SILVER 30-60% or 90-95%, BRONZE 20-30% or 95-100%
  const memEfficiency = isEarned
    ? random.nextFloat(30, 95)
    : random.nextFloat(10, 100);

  const memTier = memEfficiency >= 60 && memEfficiency <= 90 ? 'GOLD'
    : (memEfficiency >= 30 && memEfficiency < 60) || (memEfficiency > 90 && memEfficiency <= 95) ? 'SILVER'
    : (memEfficiency >= 20 && memEfficiency < 30) || (memEfficiency > 95 && memEfficiency <= 100) ? 'BRONZE'
    : 'NOT_MET';

  return [
    {
      ruleId: 'cpu_right_sizing',
      checkId: 'resource_efficiency',
      pillarId,
      rulepackId,
      status: cpuTier !== 'NOT_MET' && isEarned ? 'PASS' : 'NOT_MET',
      observedValue: {
        tier: cpuTier,
        efficiencyPct: Math.round(cpuEfficiency * 10) / 10,
        p90UsageCores: random.nextFloat(0.05, 0.8),
        requestCores: random.nextFloat(0.1, 1.0),
      },
      displayValue: `${Math.round(cpuEfficiency)}% CPU efficiency (${cpuTier})`,
      blockingStatus: 'EVALUABLE',
      collector: 'datadog',
    },
    {
      ruleId: 'memory_right_sizing',
      checkId: 'resource_efficiency',
      pillarId,
      rulepackId,
      status: memTier !== 'NOT_MET' && isEarned ? 'PASS' : 'NOT_MET',
      observedValue: {
        tier: memTier,
        efficiencyPct: Math.round(memEfficiency * 10) / 10,
        p90UsageMiB: random.nextInt(50, 400),
        requestMiB: random.nextInt(64, 512),
      },
      displayValue: `${Math.round(memEfficiency)}% memory efficiency (${memTier})`,
      blockingStatus: 'EVALUABLE',
      collector: 'datadog',
    },
  ];
}

// ============================================================
// TESTING_READINESS (delivery_confidence) - GATEKEEPER, CORE
// Consolidated from sonic_adoption + sonic_pipelines
// ============================================================

export function generateTestingReadinessChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  // When NOT earned, ensure at least one check fails
  let hasSonic: boolean;
  let hasSonicPipeline: boolean;
  let hasSanityPipeline: boolean;

  if (isEarned) {
    hasSonic = true;
    hasSonicPipeline = true;
    hasSanityPipeline = true;
  } else {
    // At least one check fails - could be adoption or pipelines
    const failAdoption = random.nextBoolean(0.4);
    const failSonicPipeline = random.nextBoolean(0.4);
    const failSanity = random.nextBoolean(0.3);
    
    if (!failAdoption && !failSonicPipeline && !failSanity) {
      // Force at least one failure
      hasSonic = false;
      hasSonicPipeline = true;
      hasSanityPipeline = true;
    } else {
      hasSonic = !failAdoption;
      hasSonicPipeline = !failSonicPipeline;
      hasSanityPipeline = !failSanity;
    }
  }

  const hasRegressionPipeline = random.nextBoolean(0.4);

  return [
    {
      ruleId: 'sonic_service_mode',
      checkId: 'file_existence',
      pillarId,
      rulepackId,
      status: hasSonic ? 'PASS' : 'NOT_MET',
      observedValue: {
        exists: hasSonic,
        path: '.af/namespaces/default.json',
      },
      displayValue: hasSonic ? 'Sonic Service Mode enabled' : 'Sonic not configured',
      blockingStatus: 'EVALUABLE',
      collector: 'git',
    },
    {
      ruleId: 'sonic_pipeline_enabled',
      checkId: 'file_content_match',
      pillarId,
      rulepackId,
      status: hasSonicPipeline ? 'PASS' : 'NOT_MET',
      observedValue: {
        found: hasSonicPipeline,
        pattern: 'ci-templates/service/sonic/.gitlab-ci.yml',
      },
      displayValue: hasSonicPipeline ? 'Sonic pipeline configured' : 'Missing Sonic pipeline include',
      blockingStatus: 'EVALUABLE',
      collector: 'git',
    },
    {
      ruleId: 'sanity_pipeline_enabled',
      checkId: 'file_content_match',
      pillarId,
      rulepackId,
      status: hasSanityPipeline ? 'PASS' : 'NOT_MET',
      observedValue: {
        found: hasSanityPipeline,
        pattern: 'ci-templates/service/sanity/.gitlab-ci.yml',
      },
      displayValue: hasSanityPipeline ? 'Sanity pipeline configured' : 'Missing sanity pipeline include',
      blockingStatus: 'EVALUABLE',
      collector: 'git',
    },
    {
      ruleId: 'regression_pipeline_enabled',
      checkId: 'file_content_match',
      pillarId,
      rulepackId,
      status: hasRegressionPipeline ? 'PASS' : 'WARN',
      observedValue: {
        found: hasRegressionPipeline,
        pattern: 'ci-templates/service/regression/jenkins.gitlab-ci.yml',
      },
      displayValue: hasRegressionPipeline ? 'Regression pipeline configured' : 'No regression pipeline',
      blockingStatus: 'EVALUABLE',
      collector: 'git',
    },
  ];
}

// ============================================================
// AI_DEVELOPMENT_READINESS (ai_development_readiness) - GATEKEEPER, CORE
// ============================================================

export function generateAiDevelopmentReadinessChecks(ctx: CheckGeneratorContext): RawCheckResult[] {
  const { random, isEarned, rulepackId, pillarId } = ctx;

  // When NOT earned, ensure at least one check fails
  let hasReadme: boolean;
  let hasStructure: boolean;

  if (isEarned) {
    hasReadme = true;
    hasStructure = true;
  } else {
    // At least one check fails
    const failReadme = random.nextBoolean(0.3); // README is common, so lower fail rate
    const failStructure = random.nextBoolean(0.6); // Structure is less common
    if (!failReadme && !failStructure) {
      hasReadme = true;
      hasStructure = false; // Force structure to fail
    } else {
      hasReadme = !failReadme;
      hasStructure = !failStructure;
    }
  }

  const hasAiConfig = random.nextBoolean(0.4);

  return [
    {
      ruleId: 'readme_exists',
      checkId: 'file_existence',
      pillarId,
      rulepackId,
      status: hasReadme ? 'PASS' : 'NOT_MET',
      observedValue: {
        exists: hasReadme,
        path: 'README.md',
      },
      displayValue: hasReadme ? 'README.md present' : 'Missing README.md',
      blockingStatus: 'EVALUABLE',
      collector: 'git',
    },
    {
      ruleId: 'readme_has_structure',
      checkId: 'file_content_match',
      pillarId,
      rulepackId,
      status: hasStructure ? 'PASS' : 'NOT_MET',
      observedValue: {
        found: hasStructure,
        matchedSection: hasStructure ? random.pick(['## Overview', '## Description', '## Purpose']) : null,
      },
      displayValue: hasStructure ? 'README has structured sections' : 'README missing structure',
      blockingStatus: 'EVALUABLE',
      collector: 'git',
    },
    {
      ruleId: 'ai_ide_config_exists',
      checkId: 'any_file_exists',
      pillarId,
      rulepackId,
      status: hasAiConfig ? 'PASS' : 'WARN',
      observedValue: {
        exists: hasAiConfig,
        matchedPath: hasAiConfig ? random.pick(['.cursor', '.cursorrules', 'AGENTS.md']) : null,
      },
      displayValue: hasAiConfig ? 'AI guidance configured' : 'No AI guidance files',
      blockingStatus: 'EVALUABLE',
      collector: 'git',
    },
  ];
}

// ============================================================
// Unified Check Generator
// ============================================================

export type RulepackCheckGenerator = (ctx: CheckGeneratorContext) => RawCheckResult[];

export const CHECK_GENERATORS: Record<string, RulepackCheckGenerator> = {
  safety_net: generateSafetyNetChecks,
  cloud_native: generateCloudNativeChecks,
  safe_releases: generateSafeReleasesChecks,
  service_coupling: generateServiceCouplingChecks,
  ci_stability: generateCiStabilityChecks,
  ci_performance: generateCiPerformanceChecks,
  resource_efficiency: generateResourceEfficiencyChecks,
  testing_readiness: generateTestingReadinessChecks,
  ai_development_readiness: generateAiDevelopmentReadinessChecks,
};

/**
 * Generate checks for a rulepack
 */
export function generateChecksForRulepack(
  rulepackId: string,
  pillarId: string,
  isEarned: boolean,
  random: SeededRandom,
): TruthCheckResult[] {
  const generator = CHECK_GENERATORS[rulepackId];
  if (!generator) {
    throw new Error(`Unknown rulepack: ${rulepackId}`);
  }

  return generator({
    random,
    isEarned,
    rulepackId,
    pillarId,
  });
}
