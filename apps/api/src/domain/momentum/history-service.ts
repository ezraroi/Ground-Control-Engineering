// apps/api/src/domain/momentum/history-service.ts
// Shared history-array construction for all aggregators
//
// Owns the transformation from raw DB rows ({day, total})
// into the series array that trajectory builders consume.

import type { MomentumTimeframe } from '@ground-control/shared';
import { getTrajectoryDays, getTrajectoryDataPoints } from './trajectory.js';

/** Shape returned by the raw SQL momentum queries */
export interface HistoricalMomentumRow {
  day: Date;
  total: bigint;
}

/**
 * Build a contiguous daily history array from sparse DB rows.
 * Missing days are filled with 0. For 90d timeframe the daily
 * array is further aggregated into weekly buckets (12 data points).
 */
export function buildHistoryArray(
  rows: HistoricalMomentumRow[],
  timeframe: MomentumTimeframe,
): number[] {
  const days = getTrajectoryDays(timeframe);
  const dataPoints = getTrajectoryDataPoints(timeframe);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const dailyHistory: number[] = [];
  for (let i = days; i >= 1; i--) {
    const targetDate = new Date(today);
    targetDate.setDate(today.getDate() - i);

    const dayData = rows.find(r => {
      const rowDate = new Date(r.day);
      rowDate.setHours(0, 0, 0, 0);
      return rowDate.getTime() === targetDate.getTime();
    });

    dailyHistory.push(dayData ? Number(dayData.total) : 0);
  }

  if (timeframe === '90d') {
    return aggregateToWeekly(dailyHistory, dataPoints);
  }

  return dailyHistory;
}

/**
 * Aggregate daily data into weekly buckets for 90d timeframe.
 * Sums daily values to get weekly total.
 */
export function aggregateToWeekly(dailyData: number[], targetWeeks: number): number[] {
  const daysPerWeek = 7;
  const weeklyData: number[] = [];

  for (let week = 0; week < targetWeeks; week++) {
    const startIdx = week * daysPerWeek;
    const endIdx = Math.min(startIdx + daysPerWeek, dailyData.length);
    const weekSlice = dailyData.slice(startIdx, endIdx);
    const weekSum = weekSlice.reduce((sum, v) => sum + v, 0);
    weeklyData.push(weekSum);
  }

  return weeklyData;
}
