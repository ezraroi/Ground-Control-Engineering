// apps/api/src/config/config-resolver.ts
// View-time config lookup for truth → view hydration
//
// DESIGN: Truth vs. Configuration Separation
// - TruthCheckResult contains what was observed (stored in DB)
// - ConfigResolver provides config lookup at view-time
// - This ensures engineers always see current guidance

import type { RulepackConfig, RuleConfig, ImpactLevel, EffortLevel } from '../domain/interfaces/rulepack.js';
import type { TruthCheckResult, RulepackResult } from '../domain/interfaces/snapshot.js';
import type { ViewCheckResult, ViewRulepackResult } from '@ground-control/shared';

/**
 * Config fields extracted from a rule for view-time hydration
 * Note: name, implication, remediation, impact, effort are REQUIRED
 * Config validation at startup guarantees these exist (no runtime fallbacks)
 */
export interface RuleConfigFields {
  name: string; // REQUIRED
  implication: string; // REQUIRED
  remediation: string; // REQUIRED
  impact: ImpactLevel; // REQUIRED
  effort: EffortLevel; // REQUIRED
  tags?: string[];
  missingSignalText?: string;
}

/**
 * ConfigResolver - Provides O(1) lookup of rule/rulepack configuration
 * 
 * Responsibilities:
 * - Build indexed lookup from rulepacks at startup
 * - Provide getRule() for config lookup by identity keys
 * - Provide hydrateCheck() to merge truth with config
 * - Provide hydrateRulepack() for full rulepack hydration
 * 
 * Usage:
 * - Instantiated once at startup with loaded rulepacks
 * - Injected into view layer components (aggregators, recommender)
 * - Used at view-time to hydrate TruthCheckResult → ViewCheckResult
 */
export class ConfigResolver {
  /** Rule index: "rulepackId:ruleId" → RuleConfig */
  private readonly ruleIndex: Map<string, RuleConfig>;
  
  /** Rulepack index: rulepackId → RulepackConfig */
  private readonly rulepackIndex: Map<string, RulepackConfig>;

  constructor(rulepacks: RulepackConfig[]) {
    this.ruleIndex = new Map();
    this.rulepackIndex = new Map();
    
    for (const pack of rulepacks) {
      this.rulepackIndex.set(pack.id, pack);
      for (const rule of pack.rules) {
        const key = this.buildRuleKey(pack.id, rule.ruleId);
        this.ruleIndex.set(key, rule);
      }
    }
  }

  /**
   * Get rule configuration by rulepack and rule ID
   * Returns undefined if rule not found (graceful degradation)
   */
  getRule(rulepackId: string, ruleId: string): RuleConfig | undefined {
    const key = this.buildRuleKey(rulepackId, ruleId);
    return this.ruleIndex.get(key);
  }

  /**
   * Get rulepack configuration by ID
   */
  getRulepack(rulepackId: string): RulepackConfig | undefined {
    return this.rulepackIndex.get(rulepackId);
  }

  /**
   * Extract config fields from a rule for hydration
   * Note: Returns undefined if rule not found (should not happen at runtime
   * since config is validated at startup)
   */
  getRuleConfigFields(rulepackId: string, ruleId: string): RuleConfigFields | undefined {
    const rule = this.getRule(rulepackId, ruleId);
    if (!rule) {
      return undefined;
    }
    // Config validation guarantees these fields exist (no fallbacks needed)
    return {
      name: rule.name!,
      implication: rule.implication!,
      remediation: rule.remediation!,
      impact: rule.impact!,
      effort: rule.effort!,
      tags: rule.tags,
      missingSignalText: rule.missingSignalText,
    };
  }

  /**
   * Hydrate a TruthCheckResult with config fields → ViewCheckResult
   * 
   * Config is validated at startup, so rules should always exist.
   * If config is not found (unexpected), returns truth unchanged with a warning.
   */
  hydrateCheck(truth: TruthCheckResult): ViewCheckResult {
    const config = this.getRuleConfigFields(truth.rulepackId, truth.ruleId);
    if (!config) {
      // Unexpected: rule should exist since config is validated at startup
      // Return truth unchanged - this allows graceful handling in edge cases
      return { ...truth, affectsBadge: true } as ViewCheckResult;
    }
    return {
      ...truth,
      ...config,
      affectsBadge: this.deriveAffectsBadge(truth.rulepackId, truth.ruleId),
    };
  }

  /**
   * Derive whether a rule affects badge outcome from config.
   * - LADDER: all rules contribute via MIN aggregation (always true)
   * - GATEKEEPER: only rules with blocking !== false (default true)
   */
  deriveAffectsBadge(rulepackId: string, ruleId: string): boolean {
    const rulepack = this.getRulepack(rulepackId);
    if (!rulepack) return true;
    if (rulepack.badge.type === 'LADDER') return true;
    const rule = this.getRule(rulepackId, ruleId);
    return rule?.blocking !== false;
  }

  /**
   * Hydrate all checks in a RulepackResult → ViewRulepackResult
   */
  hydrateRulepack(result: RulepackResult): ViewRulepackResult {
    return {
      ...result,
      checks: result.checks.map(check => this.hydrateCheck(check)),
    };
  }

  /**
   * Hydrate all rulepacks in an array
   */
  hydrateRulepacks(results: RulepackResult[]): ViewRulepackResult[] {
    return results.map(r => this.hydrateRulepack(r));
  }

  /**
   * Build lookup key for rule index
   */
  private buildRuleKey(rulepackId: string, ruleId: string): string {
    return `${rulepackId}:${ruleId}`;
  }
}
