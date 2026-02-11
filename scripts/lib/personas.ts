// scripts/lib/personas.ts
// Service persona definitions for realistic data generation
// Calibrated for ~1250 services / ~65 teams with realistic core distribution

import type { Service } from '../../apps/api/src/generated/prisma/client.js';

/**
 * Risk level distribution weights
 */
interface RiskWeights {
  NOMINAL: number;
  WATCHLIST: number;
  HOLD: number;
}

/**
 * Core difficulty tiers - affects both initial distribution and gain probability
 */
export type CoreDifficulty = 'easy' | 'medium' | 'hard';

/**
 * Difficulty multipliers per persona - determines which cores are achievable
 * Values are multipliers applied to core gain chance (0 = impossible, 1 = full chance)
 */
export interface DifficultyMultipliers {
  easy: number;
  medium: number;
  hard: number;
}

/**
 * Service persona - statistical profile that determines 30-day behavior
 * 
 * CALIBRATION NOTES (for ~1250 services):
 * - Target: ~3% of services (37 services) gain at least one new core in 30 days
 * - coreGainChancePerDay is per-service daily probability (not per-core)
 * - coreCeiling limits maximum cores achievable by persona type
 */
export interface ServicePersona {
  name: string;
  weight: number; // Percentage of services (0-100)

  // Core behavior (foundation achievements) - REVISED MODEL
  coreCeiling: number; // Maximum cores achievable (natural limit)
  coreGainChancePerDay: number; // Daily probability for service to gain ONE core
  difficultyMultipliers: DifficultyMultipliers; // Per-difficulty chance multipliers

  // Circuit behavior (volatile achievements)
  circuitBaseRange: [min: number, max: number]; // Mean nominal Circuits
  circuitVolatility: number; // Daily flip probability (0-1)

  // Score trajectory
  scoreStartRange: [min: number, max: number];
  scoreTrend: 'up' | 'stable' | 'down' | 'volatile';
  scoreDailyDelta: [min: number, max: number]; // Daily score change range

  // Risk distribution
  riskWeights: RiskWeights;
}

/**
 * All available personas with their statistical profiles
 * 
 * Distribution for 1250 services:
 * - High Performer: 188 services (15%)
 * - Improving: 312 services (25%)
 * - Stable Middle: 438 services (35%)
 * - Struggling: 225 services (18%)
 * - Critical: 87 services (7%)
 * 
 * Expected core gains in 30 days:
 * - High Performer: ~4 services gain 1 core
 * - Improving: ~15 services gain 1 core
 * - Stable Middle: ~13 services gain 1 core
 * - Struggling: ~4 services gain 1 core
 * - Critical: ~1 service gains 1 core
 * Total: ~37 services (3%) gain new cores
 */
export const PERSONAS: Record<string, ServicePersona> = {
  high_performer: {
    name: 'High Performer',
    weight: 15,
    // Already near ceiling, rarely gains (but can reach all 6 cores)
    coreCeiling: 6,
    coreGainChancePerDay: 0.0007, // ~2% chance in 30 days
    difficultyMultipliers: { easy: 1.0, medium: 1.0, hard: 0.7 },
    circuitBaseRange: [4, 5], // High performers maintain most circuits (5 total circuits)
    circuitVolatility: 0.05, // Very stable
    scoreStartRange: [85, 100],
    scoreTrend: 'stable',
    scoreDailyDelta: [-2, 3],
    riskWeights: { NOMINAL: 0.95, WATCHLIST: 0.05, HOLD: 0 },
  },

  improving: {
    name: 'Improving',
    weight: 25,
    // Actively investing, most likely to gain new cores
    coreCeiling: 5,
    coreGainChancePerDay: 0.0016, // ~5% chance in 30 days
    difficultyMultipliers: { easy: 1.0, medium: 0.6, hard: 0.2 },
    circuitBaseRange: [2, 3],
    circuitVolatility: 0.15,
    scoreStartRange: [55, 75],
    scoreTrend: 'up',
    scoreDailyDelta: [0, 5],
    riskWeights: { NOMINAL: 0.7, WATCHLIST: 0.28, HOLD: 0.02 },
  },

  stable_middle: {
    name: 'Stable Middle',
    weight: 35,
    // Steady state, occasional opportunistic gains
    coreCeiling: 4,
    coreGainChancePerDay: 0.001, // ~3% chance in 30 days
    difficultyMultipliers: { easy: 1.0, medium: 0.4, hard: 0.05 },
    circuitBaseRange: [1, 2],
    circuitVolatility: 0.25, // Some fluctuation
    scoreStartRange: [60, 80],
    scoreTrend: 'stable',
    scoreDailyDelta: [-3, 3],
    riskWeights: { NOMINAL: 0.65, WATCHLIST: 0.30, HOLD: 0.05 },
  },

  struggling: {
    name: 'Struggling',
    weight: 18,
    // Limited investment capacity, focus on survival
    coreCeiling: 2,
    coreGainChancePerDay: 0.0006, // ~2% chance in 30 days
    difficultyMultipliers: { easy: 0.6, medium: 0.1, hard: 0.0 },
    circuitBaseRange: [0, 1],
    circuitVolatility: 0.4, // Volatile
    scoreStartRange: [30, 55],
    scoreTrend: 'volatile',
    scoreDailyDelta: [-5, 5],
    riskWeights: { NOMINAL: 0.3, WATCHLIST: 0.55, HOLD: 0.15 },
  },

  critical: {
    name: 'Critical',
    weight: 7,
    // Survival mode - no investment in new cores
    coreCeiling: 1,
    coreGainChancePerDay: 0.0003, // ~1% chance in 30 days
    difficultyMultipliers: { easy: 0.3, medium: 0.0, hard: 0.0 },
    circuitBaseRange: [0, 0],
    circuitVolatility: 0.2,
    scoreStartRange: [10, 35],
    scoreTrend: 'down',
    scoreDailyDelta: [-3, 1],
    riskWeights: { NOMINAL: 0.1, WATCHLIST: 0.4, HOLD: 0.5 },
  },
};

/**
 * Assignment of a service to a persona
 */
export interface PersonaAssignment {
  service: Service;
  persona: ServicePersona;
}

/**
 * Assign personas to services based on weighted distribution
 * Uses deterministic seeding based on service ID for reproducibility
 */
export function assignPersonas(services: Service[]): PersonaAssignment[] {
  const personaList = Object.values(PERSONAS);
  const totalWeight = personaList.reduce((sum, p) => sum + p.weight, 0);

  // Build cumulative weights for selection
  const cumulativeWeights: { persona: ServicePersona; threshold: number }[] = [];
  let cumulative = 0;
  for (const persona of personaList) {
    cumulative += persona.weight / totalWeight;
    cumulativeWeights.push({ persona, threshold: cumulative });
  }

  return services.map((service) => {
    // Use service ID hash for deterministic assignment
    const hash = hashString(service.id);
    const normalized = hash / 0x7fffffff; // Normalize to 0-1 (using correct max for signed 32-bit)

    // Find matching persona
    const matched = cumulativeWeights.find((cw) => normalized <= cw.threshold);
    const persona = matched?.persona ?? personaList[0];

    return { service, persona };
  });
}

/**
 * Simple string hash for deterministic randomness
 * Returns unsigned 32-bit integer via modulo operation
 */
function hashString(str: string): number {
  let hash = 5381; // djb2 initial value
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    // djb2 hash: hash * 33 + char
    hash = ((hash << 5) + hash) + char;
  }
  // Convert to positive number in range [0, 0x7fffffff]
  return Math.abs(hash) % 0x7fffffff;
}

/**
 * Seeded random number generator for reproducible randomness
 */
export class SeededRandom {
  private seed: number;

  constructor(seed: number | string) {
    this.seed = typeof seed === 'string' ? hashString(seed) : seed;
  }

  /**
   * Generate next random number [0, 1)
   */
  next(): number {
    // LCG parameters (same as glibc)
    this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff;
    return this.seed / 0x7fffffff;
  }

  /**
   * Random integer in range [min, max] (inclusive)
   */
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /**
   * Random float in range [min, max)
   */
  nextFloat(min: number, max: number): number {
    return this.next() * (max - min) + min;
  }

  /**
   * Random boolean with given probability
   */
  nextBoolean(probability: number): boolean {
    return this.next() < probability;
  }

  /**
   * Pick random element from array
   */
  pick<T>(array: T[]): T {
    return array[this.nextInt(0, array.length - 1)];
  }

  /**
   * Pick weighted random from options
   */
  pickWeighted<T>(options: { value: T; weight: number }[]): T {
    const totalWeight = options.reduce((sum, o) => sum + o.weight, 0);
    let random = this.next() * totalWeight;

    for (const option of options) {
      random -= option.weight;
      if (random <= 0) {
        return option.value;
      }
    }

    return options[options.length - 1].value;
  }
}
