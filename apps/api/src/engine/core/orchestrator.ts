// apps/api/src/engine/core/orchestrator.ts
// The immutable pipeline coordinator
//
// OCP: Orchestrator stays "dumb" - passes measurement + windowType to Enricher.
// No domain logic, no thresholds, no status interpretation.

import type { ServiceIdentity } from '../../domain/entities/service.js';
import type { EvaluationSnapshot, RulepackResult } from '../../domain/interfaces/snapshot.js';
import type { GroundControlConfig } from '../../config/loader.js';
import type { Enricher, RawRuleResult } from '../../enrichment/enricher.js';
import type { ScoringPolicyV1 } from '../../enrichment/scoring-policy.js';
import { CollectorRegistry } from '../registries/collector-registry.js';
import { CheckRegistry } from '../registries/check-registry.js';
import { createLogger } from '../../lib/logger.js';

const logger = createLogger('orchestrator');

/**
 * Orchestrator - The "CPU" of Ground Control
 * 
 * Pipeline: Collection → Evaluation → Enrichment → Persistence
 * 
 * Design:
 * - Keep it "dumb": no domain logic, no thresholds, no narrative
 * - Never hardcode check IDs, collector keys, or scoring rules
 * - Fail-safe: no collector/check failure may crash a scan
 */
export class Orchestrator {
  constructor(
    private readonly collectorRegistry: CollectorRegistry,
    private readonly checkRegistry: CheckRegistry,
    private readonly config: GroundControlConfig,
    private readonly enricher: Enricher,
    private readonly scoringPolicy: ScoringPolicyV1,
  ) {}

  /**
   * Run full evaluation for a service
   */
  async evaluate(service: ServiceIdentity): Promise<EvaluationSnapshot> {
    const startTime = Date.now();
    logger.info({ serviceId: service.id }, 'Starting evaluation');

    // Phase A: Universal Collection
    const ctx = await this.collectorRegistry.buildContext(service);
    logger.debug({ serviceId: service.id, contextKeys: Array.from(Object.keys(ctx._errors)) }, 'Collection complete');

    // Phase B: Evaluation
    const ruleResults = await this.runChecks(ctx);
    
    // Log evaluation summary - count errors vs successful measurements
    const errorCount = ruleResults.filter(r => r.measurement.error).length;
    const measurementCount = ruleResults.length - errorCount;
    
    logger.info({
      serviceId: service.id,
      ruleCount: ruleResults.length,
      measurements: measurementCount,
      errors: errorCount,
    }, 'Evaluation phase complete');

    // Phase C: Enrichment
    // Baseline is declared on each rulepack's badge config (NONE = informational)
    const rulepackResults: RulepackResult[] = [];
    for (const rulepack of this.config.rulepacks) {
      const packResults = ruleResults.filter(r => r.rulepackId === rulepack.id);
      const enrichedPack = this.enricher.enrichRulepack(rulepack, packResults);
      rulepackResults.push(enrichedPack);
    }
    logger.debug({ serviceId: service.id, rulepackCount: rulepackResults.length }, 'Enrichment complete');

    // Phase D: Scoring
    const scoringOutput = this.scoringPolicy.apply(rulepackResults);

    // Merge computed scores back into rulepack results
    // ScoringPolicyV1 owns score computation; we wire the results back here
    for (const pack of rulepackResults) {
      pack.rulepackScore = scoringOutput.rulepackScores[pack.rulepackId];
    }

    // Assemble final snapshot
    const snapshot: EvaluationSnapshot = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: scoringOutput.scoringPolicyVersion,
      telemetryCoverage: scoringOutput.telemetryCoverage,
      pillarScores: scoringOutput.pillarScores,
      pillarReadiness: scoringOutput.pillarReadiness,
      pillarReadinessReasons: scoringOutput.pillarReadinessReasons,
      // Signal coverage
      signalCoveragePct: scoringOutput.signalCoveragePct,
      blockedRulepackIds: scoringOutput.blockedRulepackIds,
      rulepackResults,
      contextErrors: ctx._errors,
      // V2: Achievement metrics (from scoring policy)
      coreCount: scoringOutput.coreCount,
      circuitCount: scoringOutput.circuitCount,
      // V2: Risk assessment
      riskLevel: scoringOutput.riskLevel,
      riskDrivers: scoringOutput.riskDrivers,
      goNoGoPending: scoringOutput.goNoGoPending,
      // V2: Closest win metrics (pre-computed)
      isClosestWin: scoringOutput.isClosestWin,
      failingRequiredCount: scoringOutput.failingRequiredCount,
      // Global score (from scoring policy — single source of truth)
      globalScore: scoringOutput.globalScore,
    };

    const duration = Date.now() - startTime;
    logger.info({ serviceId: service.id, duration }, 'Evaluation complete');

    return snapshot;
  }

  /**
   * Check if a rulepack should be skipped due to applicableWhen gate
   * Returns the reason if skipped, or null if should run
   */
  private shouldSkipRulepack(
    rulepack: import('../../domain/interfaces/rulepack.js').RulepackConfig,
    ctx: import('../../domain/interfaces/context.js').EvaluationContext
  ): string | null {
    if (!rulepack.applicableWhen) {
      return null; // No gate - always run
    }

    const { contextKey } = rulepack.applicableWhen;
    const contextError = ctx._errors[contextKey];

    if (contextError?.kind === 'NOT_APPLICABLE') {
      return `Rulepack not applicable: required context "${contextKey}" is NOT_APPLICABLE (${contextError.message})`;
    }

    return null; // Context is available or has different error - run the checks
  }

  /**
   * Run all checks for all rulepacks
   * Returns raw rule results with measurement + windowType for Enricher
   */
  private async runChecks(ctx: import('../../domain/interfaces/context.js').EvaluationContext): Promise<RawRuleResult[]> {
    const phaseStart = Date.now();
    const results: RawRuleResult[] = [];
    let errorCount = 0;

    for (const rulepack of this.config.rulepacks) {
      // Check applicableWhen gate
      const skipReason = this.shouldSkipRulepack(rulepack, ctx);
      if (skipReason) {
        logger.debug(
          { rulepackId: rulepack.id },
          'EVAL: rulepack skipped (not applicable)'
        );
        // Create NOT_APPLICABLE results for all rules in this rulepack
        for (const rule of rulepack.rules) {
          results.push({
            ruleId: rule.ruleId,
            checkId: rule.checkId,
            rulepackId: rulepack.id,
            pillarId: rulepack.pillarId,
            measurement: {
              observedValue: null,
              displayValue: 'N/A',
              error: {
                kind: 'NOT_APPLICABLE',
                message: skipReason,
                missingContextKey: rulepack.applicableWhen?.contextKey,
              },
            },
            windowType: 'STATIC', // Default for skipped checks
            ruleConfig: rule,
          });
        }
        continue;
      }

      for (const rule of rulepack.rules) {
        const check = this.checkRegistry.get(rule.checkId);
        
        if (!check) {
          logger.warn({ checkId: rule.checkId, ruleId: rule.ruleId }, 'Check not found');
          errorCount++;
          results.push({
            ruleId: rule.ruleId,
            checkId: rule.checkId,
            rulepackId: rulepack.id,
            pillarId: rulepack.pillarId,
            measurement: {
              observedValue: null,
              displayValue: 'N/A',
              error: {
                kind: 'COLLECTOR_FAILED',
                message: `Check "${rule.checkId}" not found in registry`,
              },
            },
            windowType: 'STATIC', // Default for missing checks
            ruleConfig: rule,
          });
          continue;
        }

        try {
          // Validate params against schema
          const params = check.schema.parse(rule.params ?? {});
          
          const checkStart = Date.now();
          const measurement = await check.run(ctx, params);
          const checkDuration = Date.now() - checkStart;
          
          // Per-check detail at DEBUG level
          logger.debug({
            ruleId: rule.ruleId,
            observed: this.truncateObservedValue(measurement.observedValue),
            hasError: !!measurement.error,
            durationMs: checkDuration,
          }, 'EVAL: check');
          
          if (measurement.error) {
            errorCount++;
          }
          
          results.push({
            ruleId: rule.ruleId,
            checkId: rule.checkId,
            rulepackId: rulepack.id,
            pillarId: rulepack.pillarId,
            measurement,
            windowType: check.windowType,
            ruleConfig: rule,
          });
        } catch (error) {
          logger.error({ error, ruleId: rule.ruleId }, 'Check execution failed');
          errorCount++;
          results.push({
            ruleId: rule.ruleId,
            checkId: rule.checkId,
            rulepackId: rulepack.id,
            pillarId: rulepack.pillarId,
            measurement: {
              observedValue: null,
              displayValue: 'N/A',
              error: {
                kind: 'COLLECTOR_FAILED',
                message: error instanceof Error ? error.message : 'Unknown error',
              },
            },
            windowType: 'STATIC', // Default for failed checks
            ruleConfig: rule,
          });
        }
      }
    }

    const durationMs = Date.now() - phaseStart;
    logger.info({ 
      serviceId: ctx.service.id, 
      total: results.length, 
      errors: errorCount, 
      durationMs,
    }, 'EVAL: checks done');

    return results;
  }

  /**
   * Truncate observed value for logging (avoid huge log entries)
   */
  private truncateObservedValue(value: unknown): unknown {
    if (value === null || value === undefined) return value;
    
    // For primitives, return as-is
    if (typeof value !== 'object') return value;
    
    // For arrays, limit length
    if (Array.isArray(value)) {
      if (value.length <= 5) return value;
      return [...value.slice(0, 5), `... and ${value.length - 5} more`];
    }
    
    // For objects, stringify and truncate
    const str = JSON.stringify(value);
    if (str.length <= 500) return value;
    return `${str.slice(0, 500)}... (truncated)`;
  }
}
