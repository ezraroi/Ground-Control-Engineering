// apps/api/test/helpers/factories.ts
// Test data factories for creating test entities
//
// DESIGN: Factories provide sensible defaults with easy customization
// - Minimal: const team = createTeam()
// - Custom: const team = createTeam({ name: 'platform' })
// - Composable: createRulepackResult({ checks: [createTruthCheckResult()] })

import { randomUUID } from 'node:crypto';
import { Prisma } from '../../src/db/prisma.js';
import type {
  EvaluationSnapshot,
  TruthCheckResult,
  RulepackResult,
  RulepackBadgeResult,
  ReadinessStatus,
  TelemetryCoverage,
  GoNoGoPending,
} from '../../src/domain/interfaces/snapshot.js';
import type {
  RulepackConfig,
  RuleConfig,
  BadgeConfig,
  BadgeType,
  BadgeLevel,
  AchievementType,
  ImpactLevel,
  EffortLevel,
  RiskLevel,
} from '../../src/domain/interfaces/rulepack.js';
import type { BlockingStatus } from '../../src/domain/interfaces/check.js';
import type { ErrorKind } from '../../src/domain/interfaces/context.js';
import type { SpotlightConfig } from '../../src/config/spotlight-schemas.js';
import type { RulepackApplicability } from '../../src/domain/schemas/enums.js';

/**
 * Generate a unique ID suffix for test entities
 */
function uniqueId(): string {
  return randomUUID().slice(0, 8);
}

// ============================================================
// Group / Team Factories
// ============================================================

export interface TeamFactoryInput {
  id?: string;
  displayName?: string;
  parentId?: string | null;
  isActive?: boolean;
}

/**
 * Create a team (Group with kindType=TEAM)
 * ID is simplified: just "team-name" (no "group:default/" prefix)
 * displayName is the human-readable name (from spec.profile.displayName or metadata.title)
 */
export function createTeam(overrides: TeamFactoryInput = {}): Prisma.GroupUncheckedCreateInput {
  const id = uniqueId();
  return {
    id: overrides.id ?? `team-${id}`,
    kindType: 'TEAM',
    displayName: overrides.displayName ?? `Test Team ${id}`,
    parentId: overrides.parentId ?? null,
    isActive: overrides.isActive ?? true,
  };
}

export interface GroupFactoryInput {
  id?: string;
  displayName?: string;
  parentId?: string | null;
  isActive?: boolean;
}

/**
 * Create a group (Group with kindType=GROUP)
 * ID is simplified: just "group-name" (no "group:default/" prefix)
 * displayName is the human-readable name (from spec.profile.displayName or metadata.title)
 */
export function createGroup(overrides: GroupFactoryInput = {}): Prisma.GroupUncheckedCreateInput {
  const id = uniqueId();
  return {
    id: overrides.id ?? `group-${id}`,
    kindType: 'GROUP',
    displayName: overrides.displayName ?? `Test Group ${id}`,
    parentId: overrides.parentId ?? null,
    isActive: overrides.isActive ?? true,
  };
}

// ============================================================
// Service Factories
// ============================================================

export interface ServiceFactoryInput {
  id?: string;
  displayName?: string;
  namespace?: string;
  description?: string | null;
  ownerTeamId: string; // Required - must reference a team
  ownerGroupId?: string | null;
  systemRef?: string | null;
  repoRef?: string | null;
  lifecycle?: string | null;
  language?: string | null;
  serviceMetadata?: Record<string, unknown>;
  isActive?: boolean;
}

/**
 * Create a service
 * ID is simplified: just "service-name" (no "component:default/" prefix)
 * displayName is the human-readable name (from metadata.title or metadata.name)
 */
export function createService(input: ServiceFactoryInput): Prisma.ServiceUncheckedCreateInput {
  const id = uniqueId();
  const result: Prisma.ServiceUncheckedCreateInput = {
    id: input.id ?? `svc-${id}`,
    displayName: input.displayName ?? `Test Service ${id}`,
    namespace: input.namespace ?? 'default',
    description: input.description ?? null,
    ownerTeamId: input.ownerTeamId,
    ownerGroupId: input.ownerGroupId ?? null,
    systemRef: input.systemRef ?? null,
    repoRef: input.repoRef ?? null,
    lifecycle: input.lifecycle ?? 'production',
    language: input.language ?? 'Node',
    isActive: input.isActive ?? true,
  };
  if (input.serviceMetadata !== undefined) {
    result.serviceMetadata = input.serviceMetadata as Prisma.InputJsonValue;
  }
  return result;
}

// ============================================================
// Scan Factories
// ============================================================

export interface ScanFactoryInput {
  id?: string;
  serviceId: string;
  serviceDisplayName?: string;
  teamIdAtScan?: string | null;
  groupIdAtScan?: string | null;
  isActiveAtScan?: boolean;
  globalScore?: number;
  pillarScores?: Record<string, number>;
  /** Per-pillar readiness overrides — when set, takes precedence over uniform readinessStatus derivation */
  pillarReadiness?: Record<string, string>;
  readinessStatus?: 'FLIGHT_READY' | 'PRE_FLIGHT' | 'TELEMETRY_MISSING';
  // V2: Achievement metrics
  coreCount?: number;
  circuitCount?: number;
  riskLevel?: string;
  // V2: Closest win metrics (pre-computed)
  isClosestWin?: boolean;
  failingRequiredCount?: number;
  /** JSON column - accepts any serializable value (EvaluationSnapshot, plain object, etc.) */
  data?: unknown;
  createdAt?: Date;
}

/**
 * Create a scan (evaluation result)
 * serviceDisplayName is the human-readable service name (denormalized for query convenience)
 */
export function createScan(input: ScanFactoryInput): Prisma.ScanUncheckedCreateInput {
  const pillarScores = input.pillarScores ?? { production_health: 80, cloud_native: 70 };
  const readinessStatus = input.readinessStatus ?? 'PRE_FLIGHT';
  
  // Build pillarReadiness from pillarScores keys, using the scan's readinessStatus
  const pillarReadiness: Record<string, string> = {};
  for (const pillarId of Object.keys(pillarScores)) {
    pillarReadiness[pillarId] = readinessStatus;
  }

  // V2: Achievement metrics with defaults
  const coreCount = input.coreCount ?? 0;
  const circuitCount = input.circuitCount ?? 0;
  const riskLevel = input.riskLevel ?? 'NOMINAL';
  // V2: Closest win metrics (pre-computed)
  const isClosestWin = input.isClosestWin ?? false;
  const failingRequiredCount = input.failingRequiredCount ?? 0;
  
  return {
    id: input.id ?? randomUUID(),
    serviceId: input.serviceId,
    serviceDisplayName: input.serviceDisplayName ?? input.serviceId,
    teamIdAtScan: input.teamIdAtScan ?? null,
    groupIdAtScan: input.groupIdAtScan ?? null,
    isActiveAtScan: input.isActiveAtScan ?? true,
    globalScore: input.globalScore ?? 75,
    pillarScores: pillarScores as unknown as Prisma.InputJsonValue,
    readinessStatus,
    // V2: Achievement metrics
    coreCount,
    circuitCount,
    riskLevel,
    // V2: Closest win metrics (pre-computed)
    isClosestWin,
    failingRequiredCount,
    data: (input.data ?? createMockSnapshotData(
      input.serviceId, 
      pillarScores, 
      pillarReadiness,
      { coreCount, circuitCount, riskLevel, isClosestWin, failingRequiredCount }
    )) as Prisma.InputJsonValue,
    createdAt: input.createdAt ?? new Date(),
  };
}

/**
 * Create mock EvaluationSnapshot data
 * V2: Includes achievement metrics, risk assessment, and closest win fields
 */
function createMockSnapshotData(
  serviceId: string,
  pillarScores: Record<string, number>,
  pillarReadiness: Record<string, string>,
  metrics?: {
    coreCount?: number;
    circuitCount?: number;
    riskLevel?: string;
    isClosestWin?: boolean;
    failingRequiredCount?: number;
  },
): Record<string, unknown> {
  return {
    serviceId,
    timestamp: new Date().toISOString(),
    scoringPolicyVersion: 'v1',
    telemetryCoverage: {
      evaluatedRuleCount: 5,
      totalRuleCount: 6,
      blockedRuleCount: 1,
      notApplicableRuleCount: 0,
    },
    pillarScores,
    pillarReadiness,
    rulepackResults: [],
    contextErrors: {},
    
    // V2: Achievement metrics
    coreCount: metrics?.coreCount ?? 0,
    circuitCount: metrics?.circuitCount ?? 0,
    
    // V2: Risk assessment
    riskLevel: metrics?.riskLevel ?? 'NOMINAL',
    riskDrivers: [],
    
    // V2: Closest win metrics (pre-computed)
    isClosestWin: metrics?.isClosestWin ?? false,
    failingRequiredCount: metrics?.failingRequiredCount ?? 0,

    // Global score (average of pillar scores)
    globalScore: Object.values(pillarScores).length > 0
      ? Math.round(Object.values(pillarScores).reduce((a, b) => a + b, 0) / Object.values(pillarScores).length)
      : 0,
  };
}

// ============================================================
// ServiceState Factories
// ============================================================

export interface ServiceStateFactoryInput {
  serviceId: string;
  readinessStatus?: 'FLIGHT_READY' | 'PRE_FLIGHT' | 'TELEMETRY_MISSING';
  pillarReadiness?: Record<string, string>;
  pillarScores?: Record<string, number>;
  globalScore?: number;
  signalCoveragePct?: number;
  blockedRulepackIds?: string[];
  coreCount?: number;
  circuitCount?: number;
  riskLevel?: string;
  isClosestWin?: boolean;
  failingRequiredCount?: number;
  lastEvaluatedAt?: Date;
  latestScanId: string;
  teamId: string;
  groupId?: string | null;
}

/**
 * Create a ServiceState record (current truth about a service).
 * Typically created alongside a Scan in integration tests.
 */
export function createServiceState(input: ServiceStateFactoryInput): Prisma.ServiceStateUncheckedCreateInput {
  const readinessStatus = input.readinessStatus ?? 'PRE_FLIGHT';
  const pillarScores = input.pillarScores ?? { production_health: 80, cloud_native: 70 };
  const pillarReadiness = input.pillarReadiness ?? Object.fromEntries(
    Object.keys(pillarScores).map(k => [k, readinessStatus])
  );

  return {
    serviceId: input.serviceId,
    readinessStatus,
    pillarReadiness: pillarReadiness as unknown as Prisma.InputJsonValue,
    pillarScores: pillarScores as unknown as Prisma.InputJsonValue,
    globalScore: input.globalScore ?? 75,
    signalCoveragePct: input.signalCoveragePct ?? 100,
    blockedRulepackIds: (input.blockedRulepackIds ?? []) as unknown as Prisma.InputJsonValue,
    coreCount: input.coreCount ?? 0,
    circuitCount: input.circuitCount ?? 0,
    riskLevel: input.riskLevel ?? 'NOMINAL',
    isClosestWin: input.isClosestWin ?? false,
    failingRequiredCount: input.failingRequiredCount ?? 0,
    lastEvaluatedAt: input.lastEvaluatedAt ?? new Date(),
    latestScanId: input.latestScanId,
    teamId: input.teamId,
    groupId: input.groupId ?? null,
  };
}

// ============================================================
// Snapshot / Evaluation Factories
// ============================================================

export interface TruthCheckResultInput {
  ruleId?: string;
  checkId?: string;
  pillarId?: string;
  rulepackId?: string;
  status?: 'PASS' | 'NOT_MET' | 'WARN' | 'ERROR';
  observedValue?: unknown;
  displayValue?: string;
  message?: string;
  /** Per-rule tier for LADDER badges (Step 3: Meaning in unified model) */
  tier?: 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET';
  blockingStatus?: BlockingStatus;
  errorKind?: ErrorKind;
  missingContextKey?: string;
  collector?: string;
  evidence?: {
    links?: Array<{ title: string; url: string; kind?: string; note?: string }>;
    raw?: Record<string, unknown>;
    version?: string;
  };
}

/**
 * Create a TruthCheckResult for testing
 * Automatically computes blockingStatus from status and errorKind
 */
export function createTruthCheckResult(overrides: TruthCheckResultInput = {}): TruthCheckResult {
  const status = overrides.status ?? 'PASS';
  const errorKind = overrides.errorKind;
  
  // Compute blockingStatus from status and errorKind if not explicitly set
  let blockingStatus: BlockingStatus = overrides.blockingStatus ?? 'EVALUABLE';
  if (!overrides.blockingStatus) {
    if (status === 'ERROR') {
      blockingStatus = errorKind === 'NOT_APPLICABLE' ? 'NEUTRAL' : 'BLOCKED';
    }
  }

  return {
    ruleId: overrides.ruleId ?? 'test-rule',
    checkId: overrides.checkId ?? 'test-check',
    pillarId: overrides.pillarId ?? 'test-pillar',
    rulepackId: overrides.rulepackId ?? 'test-rulepack',
    status,
    observedValue: overrides.observedValue ?? (status === 'PASS'),
    displayValue: overrides.displayValue ?? (status === 'PASS' ? 'Passed' : 'Failed'),
    message: overrides.message,
    tier: overrides.tier,
    blockingStatus,
    errorKind,
    missingContextKey: overrides.missingContextKey,
    collector: overrides.collector,
    evidence: overrides.evidence,
  };
}

export interface RulepackBadgeResultInput {
  rulepackId?: string;
  pillarId?: string;
  badgeType?: BadgeType;
  badgeLevel?: BadgeLevel;
  achievementType?: AchievementType;
  baselineRequired?: BadgeLevel;
  baselineMet?: boolean;
  rationale?: string;
  lastPassedAt?: string;
}

/**
 * Create a RulepackBadgeResult for testing
 */
export function createRulepackBadgeResult(overrides: RulepackBadgeResultInput = {}): RulepackBadgeResult {
  return {
    rulepackId: overrides.rulepackId ?? 'test-rulepack',
    pillarId: overrides.pillarId ?? 'test-pillar',
    badgeType: overrides.badgeType ?? 'GATEKEEPER',
    badgeLevel: overrides.badgeLevel ?? 'PASS',
    achievementType: overrides.achievementType ?? 'CORE',
    baselineRequired: overrides.baselineRequired ?? 'PASS',
    baselineMet: overrides.baselineMet ?? true,
    rationale: overrides.rationale ?? 'Test rationale',
    lastPassedAt: overrides.lastPassedAt,
  };
}

export interface RulepackResultInput {
  rulepackId?: string;
  pillarId?: string;
  applicability?: RulepackApplicability;
  badge?: Partial<RulepackBadgeResultInput>;
  checks?: TruthCheckResult[];
}

/**
 * Create a RulepackResult for testing
 * Composes with createRulepackBadgeResult and createTruthCheckResult
 */
export function createRulepackResult(overrides: RulepackResultInput = {}): RulepackResult {
  const rulepackId = overrides.rulepackId ?? 'test-rulepack';
  const pillarId = overrides.pillarId ?? 'test-pillar';
  
  return {
    rulepackId,
    pillarId,
    applicability: overrides.applicability ?? 'APPLICABLE',
    badge: createRulepackBadgeResult({
      rulepackId,
      pillarId,
      ...overrides.badge,
    }),
    checks: overrides.checks ?? [],
  };
}

export interface EvaluationSnapshotInput {
  serviceId?: string;
  timestamp?: string;
  scoringPolicyVersion?: string;
  telemetryCoverage?: Partial<TelemetryCoverage>;
  pillarScores?: Record<string, number>;
  pillarReadiness?: Record<string, ReadinessStatus>;
  pillarReadinessReasons?: Record<string, string>;
  rulepackResults?: RulepackResult[];
  contextErrors?: Record<string, { kind: ErrorKind; message: string }>;
  coreCount?: number;
  circuitCount?: number;
  riskLevel?: RiskLevel;
  riskDrivers?: string[];
  goNoGoPending?: GoNoGoPending[];
  isClosestWin?: boolean;
  failingRequiredCount?: number;
  globalScore?: number;
}

/**
 * Create an EvaluationSnapshot for testing
 * Composes with createRulepackResult for rulepackResults
 */
export function createEvaluationSnapshot(
  serviceId: string,
  overrides: Omit<EvaluationSnapshotInput, 'serviceId'> = {},
): EvaluationSnapshot {
  const pillarReadiness = overrides.pillarReadiness ?? {
    production_health: 'PRE_FLIGHT',
    delivery_confidence: 'PRE_FLIGHT',
  };

  return {
    serviceId,
    timestamp: overrides.timestamp ?? new Date().toISOString(),
    scoringPolicyVersion: overrides.scoringPolicyVersion ?? 'v1',
    telemetryCoverage: {
      evaluatedRuleCount: overrides.telemetryCoverage?.evaluatedRuleCount ?? 5,
      totalRuleCount: overrides.telemetryCoverage?.totalRuleCount ?? 6,
      blockedRuleCount: overrides.telemetryCoverage?.blockedRuleCount ?? 1,
      notApplicableRuleCount: overrides.telemetryCoverage?.notApplicableRuleCount ?? 0,
    },
    signalCoveragePct: 100,
    blockedRulepackIds: [],
    pillarScores: overrides.pillarScores ?? { production_health: 50, delivery_confidence: 60 },
    pillarReadiness,
    pillarReadinessReasons: overrides.pillarReadinessReasons ?? {},
    rulepackResults: overrides.rulepackResults ?? [],
    contextErrors: overrides.contextErrors ?? {},
    coreCount: overrides.coreCount ?? 0,
    circuitCount: overrides.circuitCount ?? 0,
    riskLevel: overrides.riskLevel ?? 'NOMINAL',
    riskDrivers: overrides.riskDrivers ?? [],
    goNoGoPending: overrides.goNoGoPending,
    isClosestWin: overrides.isClosestWin ?? false,
    failingRequiredCount: overrides.failingRequiredCount ?? 0,
    globalScore: overrides.globalScore ?? 55,
  };
}

// ============================================================
// Config Factories (Rulepack, Spotlight)
// ============================================================

export interface RuleConfigInput {
  ruleId?: string;
  checkId?: string;
  name?: string;
  implication?: string;
  remediation?: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  blocking?: boolean;
  tags?: string[];
  missingSignalText?: string;
  params?: Record<string, unknown>;
}

/**
 * Create a RuleConfig for testing
 */
export function createRuleConfig(overrides: RuleConfigInput = {}): RuleConfig {
  return {
    ruleId: overrides.ruleId ?? 'test-rule',
    checkId: overrides.checkId ?? 'test-check',
    name: overrides.name ?? 'Test Rule',
    implication: overrides.implication ?? 'Test implication',
    remediation: overrides.remediation ?? 'Test remediation',
    impact: overrides.impact ?? 'MEDIUM',
    effort: overrides.effort ?? 'MODERATE',
    blocking: overrides.blocking ?? true,
    tags: overrides.tags ?? ['test-tag'],
    missingSignalText: overrides.missingSignalText,
    params: overrides.params,
  };
}

export interface RulepackConfigInput {
  id?: string;
  name?: string;
  description?: string;
  pillarId?: string;
  weight?: number;
  badgeType?: BadgeType;
  baseline?: string;
  thresholds?: { gold: number; silver: number; bronze: number };
  rules?: RuleConfig[];
  icon?: string;
  rationale?: string;
}

/**
 * Create a RulepackConfig for testing
 * Use createGatekeeperRulepack or createLadderRulepack for specific badge types
 */
export function createRulepackConfig(overrides: RulepackConfigInput = {}): RulepackConfig {
  const badgeType = overrides.badgeType ?? 'GATEKEEPER';
  
  const badge: BadgeConfig = badgeType === 'LADDER'
    ? {
        type: 'LADDER',
        baseline: (overrides.baseline ?? 'BRONZE') as 'NONE' | 'BRONZE' | 'SILVER' | 'GOLD',
        thresholds: overrides.thresholds ?? { gold: 0, silver: 2, bronze: 5 },
      }
    : {
        type: 'GATEKEEPER',
        baseline: (overrides.baseline ?? 'PASS') as 'PASS' | 'NONE',
      };

  return {
    id: overrides.id ?? 'test-rulepack',
    name: overrides.name ?? 'Test Rulepack',
    description: overrides.description ?? 'Test description',
    pillarId: overrides.pillarId ?? 'test-pillar',
    weight: overrides.weight ?? 100,
    badge,
    rules: overrides.rules ?? [createRuleConfig()],
    icon: overrides.icon,
    rationale: overrides.rationale,
  };
}

/**
 * Create a GATEKEEPER rulepack config
 * Binary pass/fail badge type
 * 
 * Default rules include common test ruleIds used by createGatekeeperCheck helpers.
 * Override `rules` to customize.
 */
export function createGatekeeperRulepack(overrides: Omit<RulepackConfigInput, 'badgeType' | 'thresholds'> = {}): RulepackConfig {
  const defaultRules = [
    createRuleConfig({ ruleId: 'test_gatekeeper_rule' }),
    createRuleConfig({ ruleId: 'rule_1' }),
    createRuleConfig({ ruleId: 'rule_2' }),
    createRuleConfig({ ruleId: 'rule_3' }),
    createRuleConfig({ ruleId: 'test-rule' }),
  ];
  return createRulepackConfig({
    id: overrides.id ?? 'cloud_native',
    name: overrides.name ?? 'Cloud Native',
    pillarId: overrides.pillarId ?? 'cloud_native',
    badgeType: 'GATEKEEPER',
    rules: defaultRules,
    ...overrides,
  });
}

/**
 * Create a LADDER rulepack config
 * Tiered achievement (GOLD/SILVER/BRONZE) with thresholds
 * 
 * Default rules include common test ruleIds used by createLadderCheck helpers.
 * Override `rules` to customize.
 */
export function createLadderRulepack(
  overrides: Omit<RulepackConfigInput, 'badgeType'> & { thresholds?: { gold: number; silver: number; bronze: number } } = {},
): RulepackConfig {
  const defaultRules = [
    createRuleConfig({ ruleId: 'test_ladder_rule' }),
    createRuleConfig({ ruleId: 'rule_1' }),
    createRuleConfig({ ruleId: 'rule_2' }),
    createRuleConfig({ ruleId: 'rule_3' }),
    createRuleConfig({ ruleId: 'test-rule' }),
  ];
  return createRulepackConfig({
    id: overrides.id ?? 'safety_net',
    name: overrides.name ?? 'The Safety Net',
    pillarId: overrides.pillarId ?? 'production_health',
    badgeType: 'LADDER',
    thresholds: overrides.thresholds ?? { gold: 0, silver: 2, bronze: 5 },
    rules: defaultRules,
    ...overrides,
  });
}

export interface SpotlightConfigInput {
  id?: string;
  title?: string;
  description?: string;
  enabled?: boolean;
  multiplier?: number;
  matchAny?: {
    pillarIds?: string[];
    rulepackIds?: string[];
    ruleIds?: string[];
    tags?: string[];
  };
  ui?: {
    badgeText?: string;
    badgeIcon?: string;
  };
}

/**
 * Create a SpotlightConfig for testing
 */
export function createSpotlightConfig(overrides: SpotlightConfigInput = {}): SpotlightConfig {
  return {
    id: overrides.id ?? 'test-spotlight',
    title: overrides.title ?? 'Test Spotlight',
    description: overrides.description ?? 'Test spotlight description',
    enabled: overrides.enabled ?? true,
    multiplier: overrides.multiplier ?? 1.5,
    matchAny: overrides.matchAny ?? { rulepackIds: ['safety_net'] },
    ui: overrides.ui,
  };
}

// ============================================================
// Context / Collector Data Factories
// ============================================================

import type { ServiceIdentity, ServiceMetadata } from '../../src/domain/entities/service.js';
import type { EvaluationContext, ContextError } from '../../src/domain/interfaces/context.js';
import type {
  GitOpsData,
  GitOpsAnalysis,
  K8sWorkloadManifest,
  ContainerResources,
  ContainerImageInfo,
} from '../../src/engine/collectors/gitops/types.js';

export interface ServiceIdentityInput {
  id?: string;
  displayName?: string;
  teamId?: string;
  groupId?: string;
  repoUrl?: string;
  tier?: string;
  lifecycle?: string;
  cluster?: string;
  serviceMetadata?: ServiceMetadata;
}

/**
 * Create a ServiceIdentity for testing
 * Simpler than createService - just the identity without DB fields
 * displayName is the human-readable name (from metadata.title or metadata.name)
 */
export function createServiceIdentity(overrides: ServiceIdentityInput = {}): ServiceIdentity {
  const id = uniqueId();
  return {
    id: overrides.id ?? `svc-${id}`,
    displayName: overrides.displayName ?? `Test Service ${id}`,
    teamId: overrides.teamId ?? 'test-team',
    groupId: overrides.groupId,
    repoUrl: overrides.repoUrl,
    tier: overrides.tier,
    lifecycle: overrides.lifecycle ?? 'production',
    cluster: overrides.cluster,
    serviceMetadata: overrides.serviceMetadata,
  };
}

/**
 * Create an EvaluationContext for testing
 * Provides the get() and has() methods for context data lookup
 */
export function createEvaluationContext(
  data: Record<string, unknown> = {},
  errors: Record<string, ContextError> = {},
  service?: ServiceIdentity,
): EvaluationContext {
  return {
    service: service ?? createServiceIdentity(),
    timestamp: new Date(),
    get<T>(key: string): T | undefined {
      return data[key] as T | undefined;
    },
    has(key: string): boolean {
      return key in data;
    },
    _errors: errors,
  };
}

export interface GitOpsAnalysisInput {
  workloadType?: 'Deployment' | 'Rollout' | 'none';
  workloadName?: string | null;
  configMapsDefined?: string[];
  configMapsReferenced?: string[];
  configMapsOrphaned?: string[];
  configMapsExternal?: string[];
  secretsDefined?: string[];
  secretsReferenced?: string[];
  hasExternalizedConfig?: boolean;
  hasReadinessProbe?: boolean;
  hasLivenessProbe?: boolean;
  hasAutoscaler?: boolean;
  autoscalerType?: 'HorizontalPodAutoscaler' | 'ScaledObject' | 'none';
  autoscalerName?: string | null;
  hasMainContainer?: boolean;
  mainContainerImage?: ContainerImageInfo | null;
  containerImages?: ContainerImageInfo[];
  mainContainerResources?: ContainerResources | null;
  hasMainCpuRequest?: boolean;
  hasMainMemoryRequest?: boolean;
}

/**
 * Create a GitOpsAnalysis for testing
 */
export function createGitOpsAnalysis(overrides: GitOpsAnalysisInput = {}): GitOpsAnalysis {
  return {
    workloadType: overrides.workloadType ?? 'Deployment',
    workloadName: overrides.workloadName ?? 'test-deployment',
    configMapsDefined: overrides.configMapsDefined ?? [],
    configMapsReferenced: overrides.configMapsReferenced ?? [],
    configMapsOrphaned: overrides.configMapsOrphaned ?? [],
    configMapsExternal: overrides.configMapsExternal ?? [],
    secretsDefined: overrides.secretsDefined ?? [],
    secretsReferenced: overrides.secretsReferenced ?? [],
    hasExternalizedConfig: overrides.hasExternalizedConfig ?? false,
    hasReadinessProbe: overrides.hasReadinessProbe ?? true,
    hasLivenessProbe: overrides.hasLivenessProbe ?? true,
    hasAutoscaler: overrides.hasAutoscaler ?? false,
    autoscalerType: overrides.autoscalerType ?? 'none',
    autoscalerName: overrides.autoscalerName ?? null,
    hasMainContainer: overrides.hasMainContainer ?? true,
    mainContainerImage: overrides.mainContainerImage ?? null,
    containerImages: overrides.containerImages ?? [],
    mainContainerResources: overrides.mainContainerResources ?? null,
    hasMainCpuRequest: overrides.hasMainCpuRequest ?? false,
    hasMainMemoryRequest: overrides.hasMainMemoryRequest ?? false,
  };
}

export interface GitOpsDataInput {
  basePath?: string;
  environment?: string;
  region?: string;
  collectedAt?: string;
  resources?: unknown[];
  workloads?: K8sWorkloadManifest[];
  configMaps?: unknown[];
  secrets?: unknown[];
  services?: unknown[];
  analysis?: Partial<GitOpsAnalysisInput>;
  manifestFiles?: string[];
  parseErrors?: Array<{ file: string; error: string }>;
}

/**
 * Create GitOpsData for testing
 * Composes with createGitOpsAnalysis for analysis field
 */
export function createGitOpsData(overrides: GitOpsDataInput = {}): GitOpsData {
  return {
    basePath: overrides.basePath ?? '.af/deployments/test-service/environments/production/euw1',
    environment: overrides.environment ?? 'production',
    region: overrides.region ?? 'euw1',
    collectedAt: overrides.collectedAt ?? new Date().toISOString(),
    resources: overrides.resources ?? [],
    workloads: overrides.workloads ?? [],
    configMaps: overrides.configMaps ?? [],
    secrets: overrides.secrets ?? [],
    services: overrides.services ?? [],
    analysis: createGitOpsAnalysis(overrides.analysis ?? {}),
    manifestFiles: overrides.manifestFiles ?? [],
    parseErrors: overrides.parseErrors ?? [],
  } as GitOpsData;
}
