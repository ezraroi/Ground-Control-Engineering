// apps/api/src/enrichment/badge-evaluators/index.ts
// Badge Evaluator Registry - Strategy pattern for badge evaluation
//
// The Unified Model:
// Both GATEKEEPER and LADDER follow the same 4-step flow:
// 1. Collection - Can we get data? (BLOCKED/NEUTRAL/EVALUABLE) - SHARED
// 2. Truth - What's the raw value? (observedValue) - SHARED
// 3. Meaning - Does it meet threshold? (per rule) - DIFFERS
// 4. Aggregation - Combine results - DIFFERS
//
// GATEKEEPER: Step 3 = PASS/FAIL, Step 4 = AND (all must pass)
// LADDER: Step 3 = GOLD/SILVER/BRONZE/FAIL, Step 4 = MIN (lowest tier wins)

import type { BadgeType } from '../../domain/interfaces/rulepack.js';
import type { BadgeEvaluator } from './badge-evaluator.js';
import { UnifiedGatekeeperEvaluator, UnifiedLadderEvaluator } from './unified-badge-evaluator.js';

// Re-export types and utilities
export type { BadgeEvaluator } from './badge-evaluator.js';
export { createBadgeResult } from './badge-evaluator.js';
export { UnifiedGatekeeperEvaluator, UnifiedLadderEvaluator } from './unified-badge-evaluator.js';

/**
 * BadgeEvaluatorRegistry - Runtime mapping of BadgeType → BadgeEvaluator
 * 
 * This registry implements the Strategy pattern:
 * - Each badge type has its own evaluator implementation
 * - New badge types can be added by registering new evaluators
 * - The Enricher delegates badge evaluation to the registry
 * 
 * Badge Types:
 * - GATEKEEPER: Binary pass/fail (threshold from rule config)
 * - LADDER: Tiered GOLD/SILVER/BRONZE (thresholds from badge config)
 * 
 * Benefits:
 * - Open-Closed Principle: Add new badge types without modifying existing code
 * - Single Responsibility: Each evaluator handles one badge type
 * - Testability: Registry and evaluators are independently testable
 */
export class BadgeEvaluatorRegistry {
  private readonly evaluators = new Map<BadgeType, BadgeEvaluator>();

  constructor() {
    // Register unified evaluators implementing the 4-step model
    this.register(new UnifiedGatekeeperEvaluator());
    this.register(new UnifiedLadderEvaluator());
  }

  /**
   * Register an evaluator for a badge type
   * @throws Error if evaluator for this type already registered
   */
  register(evaluator: BadgeEvaluator): void {
    if (this.evaluators.has(evaluator.badgeType)) {
      throw new Error(`Evaluator for badge type '${evaluator.badgeType}' already registered`);
    }
    this.evaluators.set(evaluator.badgeType, evaluator);
  }

  /**
   * Get evaluator for a badge type
   * @throws Error if no evaluator registered for this type
   */
  get(badgeType: BadgeType): BadgeEvaluator {
    const evaluator = this.evaluators.get(badgeType);
    if (!evaluator) {
      throw new Error(`No evaluator registered for badge type '${badgeType}'`);
    }
    return evaluator;
  }

  /**
   * Check if evaluator exists for a badge type
   */
  has(badgeType: BadgeType): boolean {
    return this.evaluators.has(badgeType);
  }

  /**
   * Get all registered badge types
   */
  getRegisteredTypes(): BadgeType[] {
    return Array.from(this.evaluators.keys());
  }
}

/**
 * Default registry instance with all evaluators registered
 */
export const defaultBadgeEvaluatorRegistry = new BadgeEvaluatorRegistry();
