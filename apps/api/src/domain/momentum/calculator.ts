// apps/api/src/domain/momentum/calculator.ts
// Pure domain logic for momentum calculation (Hybrid Model)

import { MOMENTUM_RATES } from './constants.js';

/**
 * Daily state for momentum calculation
 * Represents a service's badge state on a specific day
 */
export interface DailyBadgeState {
  /** Date of this state */
  date: Date;
  /** Number of nominal Circuits on this day */
  circuitCount: number;
  /** Number of Cores first earned on this day (burst events) */
  newCoresEarned: number;
}

/**
 * Calculate daily momentum from badge state
 *
 * Formula: (newCores x CORE_BURST) + (circuits x CIRCUIT_DAILY)
 */
export function calculateDailyMomentum(state: DailyBadgeState): number {
  return (
    state.newCoresEarned * MOMENTUM_RATES.CORE_BURST +
    state.circuitCount * MOMENTUM_RATES.CIRCUIT_DAILY
  );
}

/**
 * Build daily momentum series from badge states
 *
 * @param dailyStates - Array of daily badge states (oldest to newest)
 * @returns Array of daily momentum values
 */
export function buildDailyMomentumSeries(
  dailyStates: DailyBadgeState[],
): number[] {
  return dailyStates.map(calculateDailyMomentum);
}

/**
 * Detect new Cores earned by comparing consecutive scans
 *
 * @param currentCoreCount - Core count in current scan
 * @param previousCoreCount - Core count in previous scan (0 if first scan)
 * @returns Number of new Cores earned (burst events)
 */
export function detectNewCores(
  currentCoreCount: number,
  previousCoreCount: number,
): number {
  const diff = currentCoreCount - previousCoreCount;
  return Math.max(0, diff);
}

/**
 * Calculate daily rate from latest state (Circuits only, no Core bursts)
 * Used for display: "Earning X /day"
 */
export function calculateDailyRate(circuitCount: number): number {
  return circuitCount * MOMENTUM_RATES.CIRCUIT_DAILY;
}
