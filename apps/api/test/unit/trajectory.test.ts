// apps/api/test/unit/trajectory.test.ts
// Unit tests for Momentum/Trajectory domain module (Hybrid Model)
// Tests pure algorithmic logic for trend calculation, calculator, and tooltip generation

import { describe, it, expect } from 'vitest';
import {
  calculateTrend,
  buildMomentumData,
  buildTeamMomentumData,
  buildOrgMomentumData,
  generateEmptyMomentumData,
  generateEmptyMomentumHistory,
  hasMinimumDataPoints,
  getMinimumDataPoints,
  TRAJECTORY_CONFIG,
  getTrajectoryDays,
  getTrajectoryGranularity,
  getTrajectoryDataPoints,
  calculateDailyMomentum,
  detectNewCores,
  type FleetDeltas,
  calculateDailyRate,
  buildDailyMomentumSeries,
  MOMENTUM_RATES,
  buildHistoryArray,
  aggregateToWeekly,
  directionWord,
} from '../../src/domain/momentum/index.js';

describe('trajectory utilities (Hybrid Model)', () => {
  // ─────────────────────────────────────────────────────────────────
  // TRAJECTORY_CONFIG tests
  // ─────────────────────────────────────────────────────────────────

  describe('TRAJECTORY_CONFIG', () => {
    it('7d returns 7 days with daily granularity and min 3 points', () => {
      expect(getTrajectoryDays('7d')).toBe(7);
      expect(getTrajectoryGranularity('7d')).toBe('daily');
      expect(getTrajectoryDataPoints('7d')).toBe(7);
      expect(getMinimumDataPoints('7d')).toBe(3);
    });

    it('30d returns 30 days with daily granularity and min 10 points', () => {
      expect(getTrajectoryDays('30d')).toBe(30);
      expect(getTrajectoryGranularity('30d')).toBe('daily');
      expect(getTrajectoryDataPoints('30d')).toBe(30);
      expect(getMinimumDataPoints('30d')).toBe(10);
    });

    it('90d returns 90 days with weekly granularity and min 4 points', () => {
      expect(getTrajectoryDays('90d')).toBe(90);
      expect(getTrajectoryGranularity('90d')).toBe('weekly');
      expect(getTrajectoryDataPoints('90d')).toBe(12);
      expect(getMinimumDataPoints('90d')).toBe(4);
    });

    it('has expected structure for all timeframes', () => {
      expect(TRAJECTORY_CONFIG).toHaveProperty('7d');
      expect(TRAJECTORY_CONFIG).toHaveProperty('30d');
      expect(TRAJECTORY_CONFIG).toHaveProperty('90d');
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // calculateTrend tests
  // ─────────────────────────────────────────────────────────────────

  describe('calculateTrend', () => {
    describe('upward trends', () => {
      it('returns up when recent average is > 10% higher than earlier average', () => {
        // Earlier avg: (10 + 10 + 10) / 3 = 10
        // Recent avg: (20 + 20 + 20) / 3 = 20
        // 20 > 10 * 1.1 = 11, so UP
        const series = [10, 10, 10, 15, 20, 20, 20];
        expect(calculateTrend(series)).toBe('up');
      });

      it('returns up for consistently increasing series', () => {
        const series = [10, 20, 30, 40, 50, 60, 70];
        expect(calculateTrend(series)).toBe('up');
      });

      it('returns up when earlier is 0 and recent is positive', () => {
        const series = [0, 0, 0, 10, 20, 30, 40];
        expect(calculateTrend(series)).toBe('up');
      });
    });

    describe('downward trends', () => {
      it('returns down when recent average is < 90% of earlier average', () => {
        // Earlier avg: (100 + 100 + 100) / 3 = 100
        // Recent avg: (50 + 50 + 50) / 3 = 50
        // 50 < 100 * 0.9 = 90, so DOWN
        const series = [100, 100, 100, 80, 50, 50, 50];
        expect(calculateTrend(series)).toBe('down');
      });

      it('returns down for consistently decreasing series', () => {
        const series = [70, 60, 50, 40, 30, 20, 10];
        expect(calculateTrend(series)).toBe('down');
      });
    });

    describe('flat trends', () => {
      it('returns flat for constant series', () => {
        const series = [50, 50, 50, 50, 50, 50, 50];
        expect(calculateTrend(series)).toBe('flat');
      });

      it('returns flat when change is within 10% threshold', () => {
        // Earlier avg: (100 + 100 + 100) / 3 = 100
        // Recent avg: (105 + 105 + 105) / 3 = 105
        // 105 is between 90 and 110, so FLAT
        const series = [100, 100, 100, 102, 105, 105, 105];
        expect(calculateTrend(series)).toBe('flat');
      });

      it('returns flat for short series', () => {
        expect(calculateTrend([50])).toBe('flat');
        expect(calculateTrend([])).toBe('flat');
      });
    });

    describe('edge cases', () => {
      it('handles 2-element series', () => {
        expect(calculateTrend([10, 50])).toBe('up');
        expect(calculateTrend([50, 10])).toBe('down');
        expect(calculateTrend([50, 50])).toBe('flat');
      });

      it('handles all zeros', () => {
        const series = [0, 0, 0, 0, 0, 0, 0];
        expect(calculateTrend(series)).toBe('flat');
      });
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // hasMinimumDataPoints tests
  // ─────────────────────────────────────────────────────────────────

  describe('hasMinimumDataPoints', () => {
    it('requires 3+ points for 7d', () => {
      expect(hasMinimumDataPoints([1, 2], '7d')).toBe(false);
      expect(hasMinimumDataPoints([1, 2, 3], '7d')).toBe(true);
      expect(hasMinimumDataPoints([1, 2, 3, 4, 5, 6, 7], '7d')).toBe(true);
    });

    it('requires 10+ points for 30d', () => {
      expect(hasMinimumDataPoints(Array(9).fill(1), '30d')).toBe(false);
      expect(hasMinimumDataPoints(Array(10).fill(1), '30d')).toBe(true);
      expect(hasMinimumDataPoints(Array(30).fill(1), '30d')).toBe(true);
    });

    it('requires 4+ points for 90d', () => {
      expect(hasMinimumDataPoints([1, 2, 3], '90d')).toBe(false);
      expect(hasMinimumDataPoints([1, 2, 3, 4], '90d')).toBe(true);
      expect(hasMinimumDataPoints(Array(12).fill(1), '90d')).toBe(true);
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // buildMomentumData tests
  // ─────────────────────────────────────────────────────────────────

  describe('buildMomentumData', () => {
    it('returns correct structure with delta, trend, dailyRate, and display labels', () => {
      const series = [10, 20, 30, 40, 50, 60, 70];
      const result = buildMomentumData(series);

      expect(result).toHaveProperty('timeframe', '7d');
      expect(result).toHaveProperty('series', series);
      expect(result).toHaveProperty('delta');
      expect(result).toHaveProperty('trend');
      expect(result).toHaveProperty('dailyRate');
      expect(result).toHaveProperty('headlineLabel');
      expect(result).toHaveProperty('subtextLabel');
      expect(result).toHaveProperty('tooltipText');
    });

    it('headlineLabel shows direction word (P-M4: direction over magnitude)', () => {
      const series = [10, 20, 30, 40, 50, 60, 70];
      const result = buildMomentumData(series);
      expect(result.headlineLabel).toBe('gaining');
    });

    it('subtextLabel shows timeframe + trend arrow', () => {
      const series = [10, 20, 30, 40, 50, 60, 70];
      const result = buildMomentumData(series);
      expect(result.subtextLabel).toBe('7d ↑');
    });

    describe('delta calculation (sum of daily values)', () => {
      it('returns correct delta as sum of series', () => {
        const series = [10, 20, 30, 40, 50, 60, 70];
        const result = buildMomentumData(series);
        
        // Sum: 10+20+30+40+50+60+70 = 280
        expect(result.delta).toBe(280);
      });

      it('returns 0 delta for empty series', () => {
        const series: number[] = [];
        const result = buildMomentumData(series);
        
        expect(result.delta).toBe(0);
      });

      it('returns correct delta for single-value series', () => {
        const series = [100];
        const result = buildMomentumData(series);
        
        expect(result.delta).toBe(100);
      });
    });

    describe('dailyRate', () => {
      it('returns last value in series as dailyRate', () => {
        const series = [10, 20, 30, 40, 50, 60, 70];
        const result = buildMomentumData(series);
        
        expect(result.dailyRate).toBe(70);
      });

      it('returns 0 for empty series', () => {
        const result = buildMomentumData([]);
        
        expect(result.dailyRate).toBe(0);
      });
    });

    describe('trend detection', () => {
      it('detects upward trend for increasing series', () => {
        const series = [10, 20, 30, 40, 50, 60, 70];
        const result = buildMomentumData(series);
        
        expect(result.trend).toBe('up');
      });

      it('detects downward trend for decreasing series', () => {
        const series = [70, 60, 50, 40, 30, 20, 10];
        const result = buildMomentumData(series);
        
        expect(result.trend).toBe('down');
      });

      it('detects flat trend for constant series', () => {
        const series = [30, 30, 30, 30, 30, 30, 30];
        const result = buildMomentumData(series);
        
        expect(result.trend).toBe('flat');
      });
    });

    it('respects custom timeframe', () => {
      const series = Array(30).fill(10);
      const result = buildMomentumData(series, '30d');

      expect(result.timeframe).toBe('30d');
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // generateEmptyMomentumData tests
  // ─────────────────────────────────────────────────────────────────

  describe('generateEmptyMomentumData', () => {
    it('returns correct structure with default timeframe (7d)', () => {
      const result = generateEmptyMomentumData();

      expect(result).toHaveProperty('timeframe', '7d');
      expect(result).toHaveProperty('series');
      expect(result.series).toHaveLength(7);
      expect(result.series.every(v => v === 0)).toBe(true);
      expect(result).toHaveProperty('delta', 0);
      expect(result).toHaveProperty('trend', 'flat');
      expect(result).toHaveProperty('dailyRate', 0);
    });

    it('returns correct series length for 7d timeframe', () => {
      const result = generateEmptyMomentumData('7d');

      expect(result.timeframe).toBe('7d');
      expect(result.series).toHaveLength(7);
    });

    it('returns correct series length for 30d timeframe', () => {
      const result = generateEmptyMomentumData('30d');

      expect(result.timeframe).toBe('30d');
      expect(result.series).toHaveLength(30);
    });

    it('returns correct series length for 90d timeframe', () => {
      const result = generateEmptyMomentumData('90d');

      expect(result.timeframe).toBe('90d');
      expect(result.series).toHaveLength(12); // Weekly aggregation
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // generateEmptyMomentumHistory tests
  // ─────────────────────────────────────────────────────────────────

  describe('generateEmptyMomentumHistory', () => {
    it('returns correct length for 7d timeframe', () => {
      const result = generateEmptyMomentumHistory('7d');

      expect(result).toHaveLength(7);
      expect(result.every(v => v === 0)).toBe(true);
    });

    it('returns correct length for 30d timeframe', () => {
      const result = generateEmptyMomentumHistory('30d');

      expect(result).toHaveLength(30);
      expect(result.every(v => v === 0)).toBe(true);
    });

    it('returns correct length for 90d timeframe (weekly)', () => {
      const result = generateEmptyMomentumHistory('90d');

      expect(result).toHaveLength(12);
      expect(result.every(v => v === 0)).toBe(true);
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // Real-world scenarios
  // ─────────────────────────────────────────────────────────────────

  describe('real-world scenarios (hybrid model)', () => {
    it('team with 3 circuits earning consistently shows flat trend', () => {
      // 3 circuits × 10 FH/day = 30 FH/day
      const series = [30, 30, 30, 30, 30, 30, 30];
      const result = buildMomentumData(series);

      expect(result.delta).toBe(210); // 30 × 7
      expect(result.dailyRate).toBe(30);
      expect(result.trend).toBe('flat'); // Consistent earning
    });

    it('team improving by adding circuits shows upward trend', () => {
      // Started with 2 circuits (20 FH/day), grew to 5 (50 FH/day)
      const series = [20, 20, 30, 30, 40, 50, 50];
      const result = buildMomentumData(series);

      expect(result.dailyRate).toBe(50);
      expect(result.trend).toBe('up');
    });

    it('team losing circuits shows downward trend', () => {
      // Started with 5 circuits (50 FH/day), dropped to 2 (20 FH/day)
      const series = [50, 50, 40, 30, 30, 20, 20];
      const result = buildMomentumData(series);

      expect(result.dailyRate).toBe(20);
      expect(result.trend).toBe('down');
    });

    it('team with no circuits shows zero flight hours', () => {
      // No circuits = no daily FH
      const series = [0, 0, 0, 0, 0, 0, 0];
      const result = buildMomentumData(series);

      expect(result.delta).toBe(0);
      expect(result.dailyRate).toBe(0);
      expect(result.trend).toBe('flat');
    });

    it('daily FH can legitimately fluctuate (not an error)', () => {
      // Circuits come and go - this is normal behavior
      const series = [30, 40, 30, 50, 40, 30, 40];
      const result = buildMomentumData(series);

      // Sum of daily values
      expect(result.delta).toBe(260);
      expect(result.dailyRate).toBe(40);
      // Trend based on comparing recent vs earlier average
      // This fluctuating series should be roughly flat
    });
  });
});

// ============================================================================
// Altitude-Aware Builder Functions (Scoped Momentum Display)
// ============================================================================

describe('buildTeamMomentumData (Team Altitude)', () => {
  it('calculates deltaPerService correctly', () => {
    // Sum of series = 210, serviceCount = 10
    // deltaPerService = 210 / 10 = 21
    const series = [30, 30, 30, 30, 30, 30, 30];
    const result = buildTeamMomentumData(series, 10);

    expect(result.delta).toBe(210);
    expect(result.deltaPerService).toBe(21);
    expect(result.serviceCount).toBe(10);
  });

  it('rounds deltaPerService to nearest integer', () => {
    // Sum = 100, serviceCount = 3 -> 100/3 = 33.33 -> rounds to 33
    const series = [10, 10, 10, 10, 20, 20, 20]; // Sum = 100
    const result = buildTeamMomentumData(series, 3);

    expect(result.deltaPerService).toBe(33);
  });

  it('handles 0 services gracefully (deltaPerService = 0)', () => {
    const series = [10, 20, 30, 40, 50, 60, 70];
    const result = buildTeamMomentumData(series, 0);

    expect(result.deltaPerService).toBe(0);
    expect(result.serviceCount).toBe(0);
    // Base fields still work
    expect(result.delta).toBe(280);
    expect(result.trend).toBe('up');
  });
});

// ── Helper: build FleetDeltas from arrays (test convenience) ─────

function makeFleet(deltas: [string, number][], fleetSize: number): FleetDeltas {
  return { deltas: new Map(deltas), fleetSize };
}

function makeFleetFromValues(values: number[], fleetSize: number): FleetDeltas {
  const deltas = new Map(values.map((v, i) => [`svc-${i}`, v]));
  return { deltas, fleetSize };
}

describe('buildOrgMomentumData (Org Altitude) — FleetDeltas contract', () => {
  it('uses fleetSize as honest denominator (not deltas.size)', () => {
    // 681 services with telemetry (all positive), but 1200 total in org
    const series = [10, 20, 30, 40, 50, 60, 70];
    const fleet = makeFleetFromValues(Array(681).fill(100), 1200);
    const result = buildOrgMomentumData(series, fleet);

    // 681 gaining out of 1200 total = 57%
    expect(result.gainingFleetPct).toBe(57);
    expect(result.gainingServiceCount).toBe(681);
    expect(result.serviceCount).toBe(1200);
  });

  it('calculates gainingFleetPct against fleet size', () => {
    // 3 positive out of 5 with telemetry, but 10 total in org
    const series = [10, 20, 30, 40, 50, 60, 70];
    const fleet = makeFleetFromValues([50, 100, 0, 0, 25], 10); // 3 positive
    const result = buildOrgMomentumData(series, fleet);

    expect(result.gainingFleetPct).toBe(30); // 3 of 10, not 3 of 5
    expect(result.gainingServiceCount).toBe(3);
    expect(result.serviceCount).toBe(10);
  });

  it('handles zero fleet size', () => {
    const series = [0, 0, 0, 0, 0, 0, 0];
    const fleet: FleetDeltas = { deltas: new Map(), fleetSize: 0 };
    const result = buildOrgMomentumData(series, fleet);

    expect(result.gainingFleetPct).toBe(0);
    expect(result.gainingServiceCount).toBe(0);
    expect(result.serviceCount).toBe(0);
  });

  it('handles all-zero deltas with honest fleet size', () => {
    const series = [0, 0, 0, 0, 0, 0, 0];
    const fleet = makeFleetFromValues([0, 0, 0, 0, 0], 8);
    const result = buildOrgMomentumData(series, fleet);

    expect(result.gainingFleetPct).toBe(0);
    expect(result.gainingServiceCount).toBe(0);
    expect(result.serviceCount).toBe(8);
  });

  it('tooltipText explains gaining count and timeframe (momentum-only, no telemetry)', () => {
    const series = [10, 20, 30];
    const fleet = makeFleetFromValues([10, 0, 20], 5); // 2 gaining out of 5 total
    const result = buildOrgMomentumData(series, fleet);

    expect(result.tooltipText).toContain('2 of 5 services');
    expect(result.tooltipText).toContain('positive momentum');
    expect(result.tooltipText).toContain('7d');
    expect(result.tooltipText).not.toContain('telemetry');
  });

  // ── Structural invariant tests ──────────────────────────────────

  it('gainingServiceCount never exceeds fleetSize (structural invariant)', () => {
    // All services in fleet are gaining
    const fleet = makeFleetFromValues([100, 200, 50], 3);
    const result = buildOrgMomentumData([10, 20, 30], fleet);

    expect(result.gainingServiceCount).toBeLessThanOrEqual(fleet.fleetSize);
    expect(result.gainingFleetPct).toBeLessThanOrEqual(100);
  });

  it('fleetSize larger than deltas.size (services without scans counted as non-gaining)', () => {
    // 3 services have scans (all gaining), but fleet has 10 services total
    const fleet = makeFleetFromValues([100, 200, 50], 10);
    const result = buildOrgMomentumData([10, 20, 30], fleet);

    expect(result.gainingServiceCount).toBe(3);
    expect(result.serviceCount).toBe(10);
    expect(result.gainingFleetPct).toBe(30); // 3 of 10
  });

  it('fleet where all services are gaining returns correct percentage', () => {
    const fleet = makeFleetFromValues([100, 200, 50, 75, 125], 5);
    const result = buildOrgMomentumData([10, 20, 30], fleet);

    expect(result.gainingServiceCount).toBe(5);
    expect(result.gainingFleetPct).toBe(100);
  });

  it('preserves serviceId identity through FleetDeltas', () => {
    const fleet = makeFleet([['svc-a', 100], ['svc-b', 0], ['svc-c', 50]], 5);
    const result = buildOrgMomentumData([10, 20, 30], fleet);

    // 2 gaining (svc-a=100, svc-c=50), svc-b=0 not gaining
    expect(result.gainingServiceCount).toBe(2);
    expect(result.serviceCount).toBe(5);
  });
});

// ============================================================================
// Calculator (Hybrid Model) — from domain/momentum/calculator.ts
// ============================================================================

describe('calculateDailyMomentum', () => {
  it('computes circuits x CIRCUIT_DAILY + newCores x CORE_BURST', () => {
    const state = { date: new Date(), circuitCount: 3, newCoresEarned: 1 };
    const result = calculateDailyMomentum(state);
    expect(result).toBe(3 * MOMENTUM_RATES.CIRCUIT_DAILY + 1 * MOMENTUM_RATES.CORE_BURST);
  });

  it('returns 0 for no circuits and no cores', () => {
    const state = { date: new Date(), circuitCount: 0, newCoresEarned: 0 };
    expect(calculateDailyMomentum(state)).toBe(0);
  });

  it('handles circuits-only (no Core burst)', () => {
    const state = { date: new Date(), circuitCount: 5, newCoresEarned: 0 };
    expect(calculateDailyMomentum(state)).toBe(50);
  });
});

describe('detectNewCores', () => {
  it('detects positive difference as new Cores', () => {
    expect(detectNewCores(3, 1)).toBe(2);
  });

  it('returns 0 when no change', () => {
    expect(detectNewCores(5, 5)).toBe(0);
  });

  it('returns 0 when count decreases (graceful handling)', () => {
    expect(detectNewCores(2, 5)).toBe(0);
  });

  it('returns 0 when both zero', () => {
    expect(detectNewCores(0, 0)).toBe(0);
  });
});

describe('calculateDailyRate', () => {
  it('returns circuits x CIRCUIT_DAILY', () => {
    expect(calculateDailyRate(4)).toBe(40);
  });

  it('returns 0 for no circuits', () => {
    expect(calculateDailyRate(0)).toBe(0);
  });
});

describe('buildDailyMomentumSeries', () => {
  it('maps each state to its daily momentum value', () => {
    const states = [
      { date: new Date('2024-01-01'), circuitCount: 2, newCoresEarned: 0 },
      { date: new Date('2024-01-02'), circuitCount: 3, newCoresEarned: 1 },
      { date: new Date('2024-01-03'), circuitCount: 3, newCoresEarned: 0 },
    ];
    const result = buildDailyMomentumSeries(states);
    expect(result).toEqual([20, 130, 30]);
  });
});

// ============================================================================
// Display Labels (backend-computed, altitude-aware)
// ============================================================================

describe('display labels — service altitude (buildMomentumData)', () => {
  it('headlineLabel shows direction word (P-M4)', () => {
    const result = buildMomentumData([20, 20, 20], '7d', 2);
    expect(result.headlineLabel).toBe('steady');
  });

  it('subtextLabel shows timeframe + trend arrow', () => {
    const result = buildMomentumData([10, 20, 30, 40, 50, 60, 70], '7d');
    expect(result.subtextLabel).toBe('7d ↑');
  });

  it('tooltipText with circuitCount includes circuit breakdown and delta', () => {
    const result = buildMomentumData([20, 20, 20], '7d', 2);
    expect(result.tooltipText).toContain('2 nominal circuits');
    expect(result.tooltipText).toContain('10/day');
    expect(result.tooltipText).toContain('+60 over 7d');
  });

  it('tooltipText without circuitCount includes dailyRate and delta', () => {
    const result = buildMomentumData([20, 20, 20], '7d');
    expect(result.tooltipText).toContain('Daily rate:');
    expect(result.tooltipText).toContain('+60 over 7d');
  });
});

describe('display labels — team altitude (buildTeamMomentumData)', () => {
  it('headlineLabel shows direction word (P-M4)', () => {
    const result = buildTeamMomentumData([30, 30, 30, 30, 30, 30, 30], 10, '7d');
    expect(result.headlineLabel).toBe('steady');
  });

  it('subtextLabel contains timeframe and trend (no redundant service count)', () => {
    const result = buildTeamMomentumData([30, 30, 30, 30, 30, 30, 30], 10, '7d');
    expect(result.subtextLabel).toContain('7d');
    // Service count is in tooltipText, not subtextLabel (avoids redundancy with team header)
    expect(result.subtextLabel).not.toContain('services');
  });

  it('tooltipText includes /svc delta, service count, and timeframe', () => {
    const result = buildTeamMomentumData([20, 20, 20], 5, '7d');
    expect(result.tooltipText).toContain('/svc across 5 services');
    expect(result.tooltipText).toContain('over 7d');
    expect(result.tooltipText).toContain('Not a score');
  });

  it('does NOT expose raw aggregate daily rate in headlineLabel', () => {
    // Team with 100 services: raw dailyRate is huge, headlineLabel is direction word
    const series = Array(7).fill(5000); // 5000/day raw aggregate
    const result = buildTeamMomentumData(series, 100, '7d');
    expect(result.headlineLabel).toBe('steady');
    expect(result.headlineLabel).not.toContain('5000');
  });
});

describe('display labels — org altitude (buildOrgMomentumData)', () => {
  it('headlineLabel shows direction word (P-M4), fleet pct moves to tooltip', () => {
    const series = Array(7).fill(21160);
    const fleet = makeFleetFromValues(Array(681).fill(100), 1200); // 681 with telemetry, all positive
    const result = buildOrgMomentumData(series, fleet, '7d');
    // Direction word, not percentage
    expect(result.headlineLabel).toBe('steady');
    expect(result.headlineLabel).not.toContain('21160');
    // Fleet percentage now lives in tooltipText
    expect(result.tooltipText).toContain('57%');
  });

  it('subtextLabel shows timeframe + trend arrow (fleet detail in tooltip)', () => {
    const fleet = makeFleetFromValues([10, 0, 20], 5);
    const result = buildOrgMomentumData([10, 20, 30], fleet, '7d');
    expect(result.subtextLabel).toBe('7d ↑');
    // Service count detail moved to tooltipText
    expect(result.tooltipText).toContain('2 of 5 services');
  });

  it('tooltipText explains momentum-only (no telemetry mention)', () => {
    const fleet = makeFleetFromValues([10, 0, 20], 5);
    const result = buildOrgMomentumData([10, 20, 30], fleet, '7d');
    expect(result.tooltipText).toContain('2 of 5 services');
    expect(result.tooltipText).toContain('positive momentum');
    expect(result.tooltipText).not.toContain('telemetry');
  });
});

describe('display labels — empty momentum', () => {
  it('empty momentum data has empty labels', () => {
    const result = generateEmptyMomentumData('7d');
    expect(result.headlineLabel).toBe('');
    expect(result.subtextLabel).toBe('');
    expect(result.tooltipText).toBe('');
    expect(result.directionLabel).toBe('');
  });
});

// ============================================================================
// directionWord + directionLabel (P-M8: Shape Over Numbers)
// ============================================================================

describe('directionWord (P-M8)', () => {
  it('maps up to gaining', () => {
    expect(directionWord('up')).toBe('gaining');
  });

  it('maps flat to steady', () => {
    expect(directionWord('flat')).toBe('steady');
  });

  it('maps down to easing (P-M6: non-alarming)', () => {
    expect(directionWord('down')).toBe('easing');
  });
});

describe('directionLabel at each altitude', () => {
  it('service altitude: gaining when trend is up', () => {
    const result = buildMomentumData([10, 20, 30, 40, 50, 60, 70], '7d');
    expect(result.trend).toBe('up');
    expect(result.directionLabel).toBe('gaining');
  });

  it('service altitude: steady when trend is flat', () => {
    const result = buildMomentumData([20, 20, 20], '7d');
    expect(result.trend).toBe('flat');
    expect(result.directionLabel).toBe('steady');
  });

  it('team altitude: directionLabel matches trend', () => {
    const result = buildTeamMomentumData([10, 20, 30, 40, 50, 60, 70], 5, '7d');
    expect(result.directionLabel).toBe('gaining');
  });

  it('org altitude: directionLabel matches trend', () => {
    const fleet = makeFleetFromValues([10, 0, 20], 5);
    const result = buildOrgMomentumData([10, 20, 30, 40, 50, 60, 70], fleet, '7d');
    expect(result.directionLabel).toBe('gaining');
  });

  it('org altitude: easing when trend is down', () => {
    const fleet = makeFleetFromValues([10, 0, 20], 5);
    const result = buildOrgMomentumData([70, 60, 50, 40, 30, 20, 10], fleet, '7d');
    expect(result.directionLabel).toBe('easing');
  });
});

// ============================================================================
// History Service — from domain/momentum/history-service.ts
// ============================================================================

describe('buildHistoryArray', () => {
  it('fills missing days with 0', () => {
    // Only 1 row for 3 days ago
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    threeDaysAgo.setHours(0, 0, 0, 0);
    const rows = [{ day: threeDaysAgo, total: BigInt(50) }];
    const result = buildHistoryArray(rows, '7d');

    expect(result).toHaveLength(7);
    expect(result[4]).toBe(50); // 3 days ago is at index 4 in a 7-element array
    // Other days should be 0
    expect(result.filter(v => v === 0)).toHaveLength(6);
  });

  it('returns 7 elements for 7d timeframe', () => {
    const result = buildHistoryArray([], '7d');
    expect(result).toHaveLength(7);
    expect(result.every(v => v === 0)).toBe(true);
  });

  it('returns 30 elements for 30d timeframe', () => {
    const result = buildHistoryArray([], '30d');
    expect(result).toHaveLength(30);
  });

  it('returns 12 weekly buckets for 90d timeframe', () => {
    const result = buildHistoryArray([], '90d');
    expect(result).toHaveLength(12);
  });
});

describe('aggregateToWeekly', () => {
  it('sums 7-day chunks into weekly buckets', () => {
    const daily = Array(14).fill(10); // 14 days of 10 each
    const result = aggregateToWeekly(daily, 2);
    expect(result).toEqual([70, 70]);
  });

  it('handles partial last week', () => {
    const daily = [...Array(7).fill(10), ...Array(3).fill(5)]; // 7+3 = 10 days
    const result = aggregateToWeekly(daily, 2);
    expect(result).toEqual([70, 15]);
  });

  it('returns empty array for 0 target weeks', () => {
    const result = aggregateToWeekly([10, 20, 30], 0);
    expect(result).toEqual([]);
  });
});
