// apps/api/src/enrichment/threshold-applicator.ts
// Pure utility for applying thresholds to observed values
//
// TRUTH vs MEANING: This is where MEANING is applied.
// Check returns observedValue (truth), threshold determines pass/fail (meaning).

import type { ThresholdConfig, ThresholdOperator, LadderThresholds, BadgeLevel } from '../domain/interfaces/rulepack.js';
import { CHECK_STATUS, BADGE_LEVEL } from '../domain/schemas/enums.js';

/**
 * Get a nested field value from an object using dot notation
 * 
 * Example:
 *   getField({ files: { count: 5 } }, 'files.count') → 5
 *   getField({ items: [1, 2, 3] }, 'items.length') → 3
 */
export function getField(obj: unknown, path: string): unknown {
  if (obj === null || obj === undefined) {
    return undefined;
  }

  const parts = path.split('.');
  let current: unknown = obj;

  for (const part of parts) {
    if (current === null || current === undefined) {
      return undefined;
    }

    if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }

  return current;
}

/**
 * Compare two values using the specified operator
 */
export function compare(
  value: unknown,
  operator: ThresholdOperator,
  target: unknown
): boolean {
  // Handle null/undefined
  if (value === null || value === undefined) {
    return false;
  }

  // Numeric comparison
  if (typeof value === 'number' && typeof target === 'number') {
    switch (operator) {
      case 'equals':
        return value === target;
      case 'gt':
        return value > target;
      case 'gte':
        return value >= target;
      case 'lt':
        return value < target;
      case 'lte':
        return value <= target;
    }
  }

  // Boolean comparison
  if (typeof value === 'boolean' && typeof target === 'boolean') {
    switch (operator) {
      case 'equals':
        return value === target;
      default:
        // Other operators don't make sense for booleans
        return false;
    }
  }

  // String comparison
  if (typeof value === 'string' && typeof target === 'string') {
    switch (operator) {
      case 'equals':
        return value === target;
      case 'gt':
        return value > target;
      case 'gte':
        return value >= target;
      case 'lt':
        return value < target;
      case 'lte':
        return value <= target;
    }
  }

  // Default: strict equality for equals, false for others
  if (operator === 'equals') {
    return value === target;
  }

  return false;
}

/**
 * Apply a binary threshold to an observed value
 * 
 * TRUTH vs MEANING:
 *   observedValue: { matchedFiles: ['README.md'] }  ← TRUTH from check
 *   threshold: { field: 'matchedFiles.length', operator: 'gt', value: 0 }  ← MEANING from YAML
 *   result: 'PASS' because 1 > 0
 * 
 * @returns 'PASS' if threshold is met, 'NOT_MET' otherwise
 */
export function applyBinaryThreshold(
  observedValue: unknown,
  threshold: ThresholdConfig
): 'PASS' | 'NOT_MET' {
  const value = getField(observedValue, threshold.field);
  const meets = compare(value, threshold.operator, threshold.value);
  return meets ? CHECK_STATUS.PASS : CHECK_STATUS.NOT_MET;
}

/**
 * Apply tiered thresholds to determine badge level
 * 
 * Convention: lower value = better (e.g., fewer crashes = higher tier)
 * 
 * @param value The numeric value to evaluate
 * @param thresholds The tier thresholds { gold, silver, bronze }
 * @returns Badge level: GOLD, SILVER, BRONZE, or FAIL
 */
export function applyTieredThreshold(
  value: number,
  thresholds: LadderThresholds
): Extract<BadgeLevel, 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET'> {
  // Validate thresholds are in correct order (gold < silver < bronze)
  // This is the "lower is better" convention
  if (value <= thresholds.gold) {
    return 'GOLD';
  }
  if (value <= thresholds.silver) {
    return 'SILVER';
  }
  if (value <= thresholds.bronze) {
    return 'BRONZE';
  }
  return BADGE_LEVEL.NOT_MET;
}

/**
 * Extract numeric value from observedValue for LADDER evaluation
 * 
 * LADDER checks store their numeric value in observedValue.value by convention.
 * This function extracts that value, handling edge cases.
 * 
 * @param observedValue The observed value from check
 * @param field Optional field path (defaults to 'value')
 * @returns The numeric value, or undefined if not found/not numeric
 */
export function extractNumericValue(
  observedValue: unknown,
  field: string = 'value'
): number | undefined {
  const value = getField(observedValue, field);
  
  if (typeof value === 'number' && !Number.isNaN(value)) {
    return value;
  }
  
  return undefined;
}

/**
 * Apply LADDER thresholds to an observed value
 * 
 * Combines value extraction and tier determination.
 * 
 * @param observedValue The observed value from check
 * @param thresholds The tier thresholds
 * @param field Optional field path for numeric value (defaults to 'value')
 * @returns Badge level or 'NOT_EVALUATED' if value cannot be extracted
 */
export function applyLadderThresholds(
  observedValue: unknown,
  thresholds: LadderThresholds,
  field: string = 'value'
): Extract<BadgeLevel, 'GOLD' | 'SILVER' | 'BRONZE' | 'NOT_MET' | 'NOT_EVALUATED'> {
  const value = extractNumericValue(observedValue, field);
  
  if (value === undefined) {
    return 'NOT_EVALUATED';
  }
  
  return applyTieredThreshold(value, thresholds);
}
