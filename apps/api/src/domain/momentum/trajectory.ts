// apps/api/src/domain/momentum/trajectory.ts
// Trajectory computation — builds MomentumData from series at each altitude

import type { MomentumData, MomentumTimeframe } from '@ground-control/shared';
import { TRAJECTORY_CONFIG } from './constants.js';

export type TrajectoryGranularity = 'daily' | 'weekly';

// ── Config accessors ────────────────────────────────────────────

export function getTrajectoryDays(timeframe: MomentumTimeframe): number {
  return TRAJECTORY_CONFIG[timeframe].days;
}

export function getTrajectoryGranularity(timeframe: MomentumTimeframe): TrajectoryGranularity {
  return TRAJECTORY_CONFIG[timeframe].granularity;
}

export function getTrajectoryDataPoints(timeframe: MomentumTimeframe): number {
  return TRAJECTORY_CONFIG[timeframe].dataPoints;
}

export function getMinimumDataPoints(timeframe: MomentumTimeframe): number {
  return TRAJECTORY_CONFIG[timeframe].minDataPoints;
}

export function hasMinimumDataPoints(series: number[], timeframe: MomentumTimeframe): boolean {
  return series.length >= TRAJECTORY_CONFIG[timeframe].minDataPoints;
}

// ── Trend calculation ───────────────────────────────────────────

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/**
 * Calculate trend direction by comparing recent vs earlier averages
 *
 * Compares the average of the last 3 data points to the first 3:
 * - up: recent > earlier * 1.1 (10% threshold to avoid noise)
 * - down: recent < earlier * 0.9
 * - flat: otherwise
 */
export function calculateTrend(series: number[]): 'up' | 'down' | 'flat' {
  if (series.length < 2) return 'flat';

  const windowSize = Math.min(3, Math.floor(series.length / 2));
  const recentAvg = average(series.slice(-windowSize));
  const earlierAvg = average(series.slice(0, windowSize));

  if (earlierAvg === 0) {
    return recentAvg > 0 ? 'up' : 'flat';
  }

  if (recentAvg > earlierAvg * 1.1) return 'up';
  if (recentAvg < earlierAvg * 0.9) return 'down';
  return 'flat';
}

// ── Trend arrow (shared formatting) ─────────────────────────────

function trendArrow(trend: 'up' | 'down' | 'flat'): string {
  switch (trend) {
    case 'up': return '↑';
    case 'down': return '↓';
    case 'flat': return '→';
  }
}

/** Human-readable one-word direction — non-alarming per P-M6, shape-first per P-M8 */
export function directionWord(trend: 'up' | 'down' | 'flat'): string {
  switch (trend) {
    case 'up': return 'gaining';
    case 'down': return 'easing';
    case 'flat': return 'steady';
  }
}

// ── Shared base computation ─────────────────────────────────────

function computeBase(series: number[], timeframe: MomentumTimeframe) {
  const delta = series.reduce((sum, v) => sum + v, 0);
  const trend = calculateTrend(series);
  const dailyRate = series.length > 0 ? series[series.length - 1] : 0;
  return { delta, trend, dailyRate, timeframe, series };
}

// ── Empty generators ────────────────────────────────────────────

export function generateEmptyMomentumHistory(timeframe: MomentumTimeframe): number[] {
  return Array(getTrajectoryDataPoints(timeframe)).fill(0);
}

export function generateEmptyMomentumData(
  timeframe: MomentumTimeframe = '7d',
): MomentumData {
  return {
    timeframe,
    series: generateEmptyMomentumHistory(timeframe),
    delta: 0,
    trend: 'flat',
    dailyRate: 0,
    headlineLabel: '',
    subtextLabel: '',
    tooltipText: '',
    directionLabel: '',
  };
}

// ── Builders — one per altitude ─────────────────────────────────

/**
 * Build MomentumData for service altitude (Flight Deck)
 *
 * Answers: "Is my work compounding?"
 * Headline: direction word (e.g. "gaining")
 * Subtext: timeframe + trend arrow (e.g. "7d ↑")
 * Tooltip: circuit breakdown + delta for P-M3 inspectability
 */
export function buildMomentumData(
  series: number[],
  timeframe: MomentumTimeframe = '7d',
  circuitCount?: number,
): MomentumData {
  const { delta, trend, dailyRate } = computeBase(series, timeframe);

  const tooltipText = circuitCount !== undefined
    ? `${circuitCount} nominal circuit${circuitCount !== 1 ? 's' : ''} × 10/day = ${dailyRate}/day. +${delta} over ${timeframe}.`
    : `Daily rate: ${dailyRate}/day. +${delta} over ${timeframe}.`;

  return {
    timeframe,
    series,
    delta,
    trend,
    dailyRate,
    headlineLabel: directionWord(trend),
    subtextLabel: `${timeframe} ${trendArrow(trend)}`,
    tooltipText,
    directionLabel: directionWord(trend),
  };
}

/**
 * Build MomentumData for team altitude (Squad Console)
 *
 * Answers: "Is the team improving?"
 * Headline: direction word (e.g. "gaining")
 * Subtext: timeframe + trend arrow (e.g. "7d ↑")
 * Tooltip: normalized /svc delta + service count for P-M3 inspectability
 */
export function buildTeamMomentumData(
  series: number[],
  serviceCount: number,
  timeframe: MomentumTimeframe = '7d',
): MomentumData {
  const { delta, trend, dailyRate } = computeBase(series, timeframe);

  const deltaPerService = serviceCount > 0
    ? Math.round(delta / serviceCount)
    : 0;

  return {
    timeframe,
    series,
    delta,
    trend,
    dailyRate,
    deltaPerService,
    serviceCount,
    headlineLabel: directionWord(trend),
    subtextLabel: `${timeframe} ${trendArrow(trend)}`,
    tooltipText: `+${deltaPerService} /svc across ${serviceCount} service${serviceCount !== 1 ? 's' : ''} over ${timeframe}. Not a score.`,
    directionLabel: directionWord(trend),
  };
}

// ── Fleet scope ─────────────────────────────────────────────────

/** Pre-scoped fleet momentum deltas — numerator and denominator from the same universe */
export interface FleetDeltas {
  /** Per-service deltas, scoped to active fleet by ServiceDirectory */
  readonly deltas: ReadonlyMap<string, number>;
  /** Total active fleet count from ServiceDirectory — the honest denominator */
  readonly fleetSize: number;
}

/**
 * Build MomentumData for org altitude (Mission Map)
 *
 * Answers: "Is the culture spreading?"
 * Headline: direction word (e.g. "gaining")
 * Subtext: timeframe + trend arrow (e.g. "7d ↑")
 * Tooltip: fleet percentage + service counts for P-M3 inspectability
 *
 * Fleet scope contract: both numerator (gainingServiceCount) and denominator
 * (fleetSize) derive from the same FleetDeltas input — universe mismatch
 * is structurally unrepresentable.
 */
export function buildOrgMomentumData(
  series: number[],
  fleet: FleetDeltas,
  timeframe: MomentumTimeframe = '7d',
): MomentumData {
  const { delta, trend, dailyRate } = computeBase(series, timeframe);

  const gainingServiceCount = [...fleet.deltas.values()].filter(d => d > 0).length;
  const gainingFleetPct = fleet.fleetSize > 0
    ? Math.round((gainingServiceCount / fleet.fleetSize) * 100)
    : 0;
  return {
    timeframe,
    series,
    delta,
    trend,
    dailyRate,
    gainingFleetPct,
    gainingServiceCount,
    serviceCount: fleet.fleetSize,
    headlineLabel: directionWord(trend),
    subtextLabel: `${timeframe} ${trendArrow(trend)}`,
    tooltipText: `${gainingFleetPct}% of fleet gaining — ${gainingServiceCount} of ${fleet.fleetSize} services with positive momentum over ${timeframe}.`,
    directionLabel: directionWord(trend),
  };
}
