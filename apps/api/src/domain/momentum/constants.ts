// apps/api/src/domain/momentum/constants.ts
// Momentum earning rates and trajectory window configuration

/**
 * Momentum earning rates (Hybrid Model)
 * - Core Burst: one-time award when a Core is first earned
 * - Circuit Daily: accrues per nominal Circuit per calendar day
 *
 * Scan-cadence independent: same operational state produces
 * same momentum regardless of scan frequency.
 */
export const MOMENTUM_RATES = {
  /** Momentum awarded when a Core is first earned (one-time burst) */
  CORE_BURST: 100,
  /** Momentum awarded per nominal Circuit per day */
  CIRCUIT_DAILY: 10,
} as const;

/**
 * Trajectory window configuration
 * Controls how far back we look when visualizing momentum trends.
 *
 * - days: Number of complete days to fetch (excludes today)
 * - granularity: How data points are aggregated
 * - dataPoints: Expected number of data points in the series
 * - minDataPoints: Minimum points required for valid trajectory
 */
export const TRAJECTORY_CONFIG = {
  '7d': { days: 7, granularity: 'daily' as const, dataPoints: 7, minDataPoints: 3 },
  '30d': { days: 30, granularity: 'daily' as const, dataPoints: 30, minDataPoints: 10 },
  '90d': { days: 90, granularity: 'weekly' as const, dataPoints: 12, minDataPoints: 4 },
} as const;
