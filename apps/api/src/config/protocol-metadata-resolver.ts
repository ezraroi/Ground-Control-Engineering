// apps/api/src/config/protocol-metadata-resolver.ts
// Resolves static protocol metadata for Flight Manual at bootstrap time.
//
// Config-layer component: combines rule params, badge config, and rulepack config
// into a pre-computed ProtocolEvaluation per rulepack.
// O(1) lookup at request time — all resolution happens once at startup.

import type { CheckRegistry } from '../engine/registries/check-registry.js';
import type { RulepackConfig, RuleConfig, BadgeConfig } from '../domain/interfaces/rulepack.js';
import type { PillarConfig } from '../domain/interfaces/pillar.js';
import type { AchievementType } from '../domain/interfaces/rulepack.js';
import {
  getSignalLabel,
  formatGatekeeperProtocolCriteria,
  formatLadderCriteria,
  formatRuleCriteria,
  getEvidenceConclusionVocabulary,
} from '../view-layer/vocabulary-provider.js';
import { getAllRulepackSourceFiles } from './loader.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('protocol-metadata-resolver');

// ─────────────────────────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────────────────────────

export interface SignalSource {
  contextKey: string;
  label: string;
}

export interface ProtocolCheckMeta {
  ruleId: string;
  checkName: string;
  windowType: 'STATIC' | 'ROLLING';
  signalSource: string;
}

export interface BadgeSemantics {
  type: 'GATEKEEPER' | 'LADDER';
  passDescription: string;
  notMetDescription: string;
  blockedDescription: string;
}

export interface ProtocolEvaluation {
  achievementType: AchievementType;
  signalSources: SignalSource[];
  checks: ProtocolCheckMeta[];
  badgeSemantics: BadgeSemantics;
  vitalityThresholds?: { degradingAfterHours: number; downAfterHours: number };
}

export interface ProtocolRuleMeta {
  ruleId: string;
  name: string;
  criteria: string | undefined;
  impact: string;
  effort: string;
  tags?: string[];
  blocking?: boolean;
  links?: Array<{ title: string; url: string; icon?: string; description?: string }>;
}

export interface ProtocolDefinition {
  id: string;
  name: string;
  description: string;
  rationale: string;
  pillarId: string;
  icon?: string;
  badgeType: 'GATEKEEPER' | 'LADDER';
  badge: BadgeConfig;
  evaluation: ProtocolEvaluation;
  editUrl: string;
  links?: Array<{ title: string; url: string; icon?: string; description?: string }>;
  rules: ProtocolRuleMeta[];
}

// ─────────────────────────────────────────────────────────────────
// Git edit URL construction
// ─────────────────────────────────────────────────────────────────

const REPO_BASE_URL = process.env.GC_GITLAB_REPO_URL ?? 'https://gitlab.appsflyer.com/Domain/ground-control';
const DEFAULT_BRANCH = process.env.GC_GITLAB_BRANCH ?? 'master';

function buildEditUrl(relativePath: string): string {
  return `${REPO_BASE_URL}/-/edit/${DEFAULT_BRANCH}/${relativePath}`;
}

// ─────────────────────────────────────────────────────────────────
// Resolver
// ─────────────────────────────────────────────────────────────────

export class ProtocolMetadataResolver {
  private readonly protocols = new Map<string, ProtocolDefinition>();

  constructor(
    private readonly checkRegistry: CheckRegistry,
    rulepacks: RulepackConfig[],
    _pillars: PillarConfig[],
  ) {
    const sourceFiles = getAllRulepackSourceFiles();

    for (const rulepack of rulepacks) {
      const protocol = this.resolveProtocol(rulepack, sourceFiles);
      this.protocols.set(rulepack.id, protocol);
    }

    logger.info({ count: this.protocols.size }, 'Resolved protocol metadata for Flight Manual');
  }

  /** O(1) lookup — pre-computed at bootstrap */
  get(rulepackId: string): ProtocolDefinition | undefined {
    return this.protocols.get(rulepackId);
  }

  /** Get all protocol definitions */
  getAll(): ProtocolDefinition[] {
    return Array.from(this.protocols.values());
  }

  // ─────────────────────────────────────────────────────────────────
  // Private resolution logic
  // ─────────────────────────────────────────────────────────────────

  private resolveProtocol(
    rulepack: RulepackConfig,
    sourceFiles: ReadonlyMap<string, string>,
  ): ProtocolDefinition {
    const checkMetas: ProtocolCheckMeta[] = [];
    const signalKeySet = new Set<string>();

    for (const rule of rulepack.rules) {
      const check = this.checkRegistry.get(rule.checkId);
      if (!check) {
        logger.warn({ rulepackId: rulepack.id, checkId: rule.checkId }, 'Check not found in registry');
        continue;
      }

      const signalSource = this.resolveSignalSource(rule, rulepack);
      signalKeySet.add(signalSource);

      checkMetas.push({
        ruleId: rule.ruleId,
        checkName: check.name,
        windowType: check.windowType,
        signalSource,
      });
    }

    const achievementType = this.deriveAchievementType(checkMetas);
    const signalSources = Array.from(signalKeySet).map(key => ({
      contextKey: key,
      label: getSignalLabel(key),
    }));

    const badgeSemantics = this.resolveBadgeSemantics(rulepack);

    const sourceFile = sourceFiles.get(rulepack.id);
    const editUrl = sourceFile ? buildEditUrl(sourceFile) : buildEditUrl(`apps/api/src/config/rulepacks/${rulepack.id}.yaml`);

    const rules = rulepack.rules.map(rule => this.resolveRuleMeta(rule, rulepack));

    return {
      id: rulepack.id,
      name: rulepack.name,
      description: rulepack.description,
      rationale: rulepack.rationale,
      pillarId: rulepack.pillarId,
      icon: rulepack.icon,
      badgeType: rulepack.badge.type,
      badge: rulepack.badge,
      evaluation: {
        achievementType,
        signalSources,
        checks: checkMetas,
        badgeSemantics,
        ...(achievementType === 'CIRCUIT' && rulepack.vitalityThresholds
          ? { vitalityThresholds: rulepack.vitalityThresholds }
          : {}),
      },
      editUrl,
      links: rulepack.links,
      rules,
    };
  }

  /**
   * Signal source resolution chain (deterministic, config-time):
   * 1. rule.params.contextKey (per-rule, explicit in YAML)
   * 2. rulepack.applicableWhen.contextKey (per-rulepack, always present)
   * 3. 'unknown' (should never happen with proper config)
   */
  private resolveSignalSource(
    rule: RuleConfig,
    rulepack: RulepackConfig,
  ): string {
    const params = rule.params as Record<string, unknown> | undefined;
    if (params?.contextKey && typeof params.contextKey === 'string') {
      return params.contextKey;
    }

    if (rulepack.applicableWhen?.contextKey) {
      return rulepack.applicableWhen.contextKey;
    }

    return 'unknown';
  }

  /**
   * Derive achievement type from check window types:
   * - All STATIC → CORE
   * - Any ROLLING → CIRCUIT
   */
  private deriveAchievementType(checks: ProtocolCheckMeta[]): AchievementType {
    const hasRolling = checks.some(c => c.windowType === 'ROLLING');
    return hasRolling ? 'CIRCUIT' : 'CORE';
  }

  private resolveBadgeSemantics(rulepack: RulepackConfig): BadgeSemantics {
    const { badge } = rulepack;
    const blockedVocab = getEvidenceConclusionVocabulary('blocked');
    const notMetVocab = getEvidenceConclusionVocabulary('not_met');

    if (badge.type === 'GATEKEEPER') {
      const blockingCount = rulepack.rules.filter(r => r.blocking !== false).length;
      return {
        type: 'GATEKEEPER',
        passDescription: formatGatekeeperProtocolCriteria(blockingCount),
        notMetDescription: `${notMetVocab.label} — one or more of ${blockingCount} blocking rules did not meet threshold`,
        blockedDescription: blockedVocab.description,
      };
    }

    // LADDER
    const thresholds = badge.thresholds;
    return {
      type: 'LADDER',
      passDescription: formatLadderCriteria(thresholds),
      notMetDescription: `${notMetVocab.label} — score exceeds Bronze threshold (${thresholds.bronze})`,
      blockedDescription: blockedVocab.description,
    };
  }

  private resolveRuleMeta(rule: RuleConfig, rulepack: RulepackConfig): ProtocolRuleMeta {
    const criteria = rulepack.badge.type === 'LADDER'
      ? formatLadderCriteria(rulepack.badge.thresholds)
      : formatRuleCriteria(rule.criteriaText, rule.threshold);

    return {
      ruleId: rule.ruleId,
      name: rule.name ?? rule.ruleId,
      criteria,
      impact: rule.impact ?? 'MEDIUM',
      effort: rule.effort ?? 'MODERATE',
      tags: rule.tags,
      blocking: rule.blocking,
      links: rule.links,
    };
  }
}
