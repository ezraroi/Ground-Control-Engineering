// apps/api/src/db/queries/momentum-query-service.ts
// Historical momentum/circuit aggregation queries.
// Centralizes 6 momentum query variations into parameterized methods.
// All queries enforce isActiveAtScan: true as domain invariant.

import type { PrismaClient } from '../prisma.js';
import type { MomentumTimeframe } from '@ground-control/shared';
import {
  getTrajectoryDays,
  buildHistoryArray,
} from '../../domain/momentum/index.js';
import type { HistoricalMomentumRow } from '../../domain/momentum/history-service.js';
import type { ServiceDeltaRow } from './types.js';

/**
 * MomentumQueryService — Historical momentum aggregation queries.
 *
 * All queries filter isActiveAtScan = true (domain invariant).
 */
export class MomentumQueryService {
  constructor(private readonly db: PrismaClient) {}

  /**
   * Org-wide momentum history — daily circuit totals across all services.
   */
  async getOrgHistory(timeframe: MomentumTimeframe = '7d'): Promise<number[]> {
    const days = getTrajectoryDays(timeframe);
    const startDate = this.computeStartDate(days);

    const result = await this.db.$queryRaw<HistoricalMomentumRow[]>`
      WITH daily_circuits AS (
        SELECT 
          DATE_TRUNC('day', "createdAt") as day,
          "serviceId",
          MAX(COALESCE("circuitCount", 0)) as circuit_count
        FROM "Scan"
        WHERE "createdAt" >= ${startDate}
          AND "isActiveAtScan" = true
          AND DATE_TRUNC('day', "createdAt") < DATE_TRUNC('day', NOW())
        GROUP BY DATE_TRUNC('day', "createdAt"), "serviceId"
      )
      SELECT 
        day,
        SUM(circuit_count * 10) as total
      FROM daily_circuits
      GROUP BY day
      ORDER BY day ASC
    `;

    return buildHistoryArray(result, timeframe);
  }

  /**
   * Single-team momentum history.
   */
  async getTeamHistory(
    teamId: string,
    timeframe: MomentumTimeframe = '7d',
  ): Promise<number[]> {
    const days = getTrajectoryDays(timeframe);
    const startDate = this.computeStartDate(days);

    const result = await this.db.$queryRaw<HistoricalMomentumRow[]>`
      WITH daily_circuits AS (
        SELECT 
          DATE_TRUNC('day', "createdAt") as day,
          "serviceId",
          MAX(COALESCE("circuitCount", 0)) as circuit_count
        FROM "Scan"
        WHERE "teamIdAtScan" = ${teamId}
          AND "isActiveAtScan" = true
          AND "createdAt" >= ${startDate}
          AND DATE_TRUNC('day', "createdAt") < DATE_TRUNC('day', NOW())
        GROUP BY DATE_TRUNC('day', "createdAt"), "serviceId"
      )
      SELECT 
        day,
        SUM(circuit_count * 10) as total
      FROM daily_circuits
      GROUP BY day
      ORDER BY day ASC
    `;

    return buildHistoryArray(result, timeframe);
  }

  /**
   * Momentum history grouped by team — for org-level sparklines.
   */
  async getHistoryByTeam(
    teamIds: string[],
    timeframe: MomentumTimeframe,
  ): Promise<Record<string, number[]>> {
    if (teamIds.length === 0) {
      return {};
    }

    const days = getTrajectoryDays(timeframe);
    const startDate = this.computeStartDate(days);

    const result = await this.db.$queryRaw<(HistoricalMomentumRow & { teamIdAtScan: string })[]>`
      WITH daily_circuits AS (
        SELECT 
          "teamIdAtScan",
          DATE_TRUNC('day', "createdAt") as day,
          "serviceId",
          MAX(COALESCE("circuitCount", 0)) as circuit_count
        FROM "Scan"
        WHERE "createdAt" >= ${startDate}
          AND "isActiveAtScan" = true
          AND DATE_TRUNC('day', "createdAt") < DATE_TRUNC('day', NOW())
          AND "teamIdAtScan" = ANY(${teamIds}::text[])
        GROUP BY "teamIdAtScan", DATE_TRUNC('day', "createdAt"), "serviceId"
      )
      SELECT 
        "teamIdAtScan",
        day,
        SUM(circuit_count * 10) as total
      FROM daily_circuits
      GROUP BY "teamIdAtScan", day
      ORDER BY "teamIdAtScan", day ASC
    `;

    const historyByTeam: Record<string, number[]> = {};
    for (const teamId of teamIds) {
      const teamData = result.filter(r => r.teamIdAtScan === teamId);
      historyByTeam[teamId] = buildHistoryArray(teamData, timeframe);
    }

    return historyByTeam;
  }

  /**
   * Single-service momentum history.
   */
  async getServiceHistory(
    serviceId: string,
    timeframe: MomentumTimeframe,
  ): Promise<number[]> {
    const days = getTrajectoryDays(timeframe);
    const startDate = this.computeStartDate(days);

    const result = await this.db.$queryRaw<HistoricalMomentumRow[]>`
      SELECT 
        DATE_TRUNC('day', "createdAt") as day,
        MAX(COALESCE("circuitCount", 0)) * 10 as total
      FROM "Scan"
      WHERE "serviceId" = ${serviceId}
        AND "isActiveAtScan" = true
        AND "createdAt" >= ${startDate}
        AND DATE_TRUNC('day', "createdAt") < DATE_TRUNC('day', NOW())
      GROUP BY DATE_TRUNC('day', "createdAt")
      ORDER BY day ASC
    `;

    return buildHistoryArray(result, timeframe);
  }

  /**
   * Multi-service momentum history — per-service breakdown.
   */
  async getMultiServiceHistory(
    serviceIds: string[],
    timeframe: MomentumTimeframe = '7d',
  ): Promise<Record<string, number[]>> {
    if (serviceIds.length === 0) {
      return {};
    }

    const days = getTrajectoryDays(timeframe);
    const startDate = this.computeStartDate(days);

    const result = await this.db.$queryRaw<(HistoricalMomentumRow & { serviceId: string })[]>`
      SELECT 
        "serviceId",
        DATE_TRUNC('day', "createdAt") as day,
        MAX(COALESCE("circuitCount", 0)) * 10 as total
      FROM "Scan"
      WHERE "serviceId" = ANY(${serviceIds}::text[])
        AND "isActiveAtScan" = true
        AND "createdAt" >= ${startDate}
        AND DATE_TRUNC('day', "createdAt") < DATE_TRUNC('day', NOW())
      GROUP BY "serviceId", DATE_TRUNC('day', "createdAt")
      ORDER BY "serviceId", day ASC
    `;

    const historyByService: Record<string, number[]> = {};
    for (const serviceId of serviceIds) {
      const serviceData = result.filter(r => r.serviceId === serviceId);
      historyByService[serviceId] = buildHistoryArray(serviceData, timeframe);
    }

    return historyByService;
  }

  /**
   * Per-service momentum totals for computing active fleet percentage.
   */
  async getServiceDeltas(timeframe: MomentumTimeframe = '7d'): Promise<number[]> {
    const days = getTrajectoryDays(timeframe);
    const startDate = this.computeStartDate(days);

    const result = await this.db.$queryRaw<ServiceDeltaRow[]>`
      WITH daily_circuits AS (
        SELECT 
          "serviceId",
          DATE_TRUNC('day', "createdAt") as day,
          MAX(COALESCE("circuitCount", 0)) as circuit_count
        FROM "Scan"
        WHERE "createdAt" >= ${startDate}
          AND "isActiveAtScan" = true
          AND DATE_TRUNC('day', "createdAt") < DATE_TRUNC('day', NOW())
        GROUP BY "serviceId", DATE_TRUNC('day', "createdAt")
      )
      SELECT 
        "serviceId",
        SUM(circuit_count * 10) as total
      FROM daily_circuits
      GROUP BY "serviceId"
    `;

    return result.map(r => Number(r.total));
  }

  private computeStartDate(days: number): Date {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);
    return startDate;
  }
}
