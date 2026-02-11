// scripts/lib/state-machine.ts
// Core/Circuit state evolution for service time series
// Realistic distribution model for ~1250 services

import type { ServicePersona, CoreDifficulty } from './personas.js';
import { SeededRandom } from './personas.js';

/**
 * All rulepack IDs in the system
 * 
 * NOTE: Classification is based on check windowType (same as enricher):
 * - STATIC windowType → CORE (once earned, permanent)
 * - ROLLING windowType → CIRCUIT (time-windowed, can fluctuate)
 */
export const CORE_RULEPACKS = [
  'cloud_native',
  'safe_releases',
  'testing_readiness',
  'ai_development_readiness',
  'service_coupling', // CORE - datadog_service_dependencies has STATIC windowType
] as const;

export const CIRCUIT_RULEPACKS = [
  'safety_net',
  'ci_stability',
  'ci_performance',
  'resource_efficiency',
] as const;

export type CoreRulepackId = (typeof CORE_RULEPACKS)[number];
export type CircuitRulepackId = (typeof CIRCUIT_RULEPACKS)[number];
export type RulepackId = CoreRulepackId | CircuitRulepackId;

/**
 * Core difficulty configuration (5 COREs total)
 * 
 * baseOdds: Probability that an average service has this core at day 0
 * difficulty: Affects gain probability via persona multipliers
 * prerequisites: Must have these cores before this one can be earned
 * 
 * Expected distribution across 1250 services at Day 0:
 * - cloud_native: ~75% (938 services) - Most common, basic cloud setup
 * - service_coupling: ~40% (500 services) - Depends on architecture choices
 * - safe_releases: ~30% (375 services) - Requires CI/CD maturity
 * - testing_readiness: ~15% (188 services) - Sonic adoption + proper pipeline config
 * - ai_development_readiness: ~5% (62 services) - Newer initiative, sparse
 */
export interface CoreDifficultyConfig {
  difficulty: CoreDifficulty;
  baseOdds: number;
  prerequisites?: CoreRulepackId[];
}

export const CORE_DIFFICULTY: Record<CoreRulepackId, CoreDifficultyConfig> = {
  cloud_native: {
    difficulty: 'easy',
    baseOdds: 0.75,
  },
  service_coupling: {
    difficulty: 'medium',
    baseOdds: 0.40, // Depends on architecture - not everyone has few deps
  },
  safe_releases: {
    difficulty: 'medium',
    baseOdds: 0.30,
  },
  testing_readiness: {
    difficulty: 'medium',
    baseOdds: 0.15, // Requires Sonic adoption AND proper pipeline config
  },
  ai_development_readiness: {
    difficulty: 'hard',
    baseOdds: 0.05,
  },
};

/**
 * Order for core initialization - respects prerequisites
 */
export const CORE_INIT_ORDER: CoreRulepackId[] = [
  'cloud_native',
  'service_coupling',
  'safe_releases',
  'testing_readiness',
  'ai_development_readiness',
];

/**
 * Core state - monotonic (once earned, never lost)
 */
export interface CoreState {
  earned: boolean;
  earnedOnDay?: number;
}

/**
 * Circuit state - volatile (can flip based on window performance)
 */
export interface CircuitState {
  active: boolean;
  consecutiveDays: number; // For streak-based circuits
  /**
   * V3: Day when circuit was last active (baselineMet=true)
   * Used to calculate lastPassedAt timestamp for time-based vitality.
   * undefined means circuit has been active since initialization.
   */
  lastActiveDay?: number;
}

/**
 * Complete service state for time series generation
 */
export interface ServiceState {
  serviceId: string;
  persona: ServicePersona;
  currentDay: number;

  // Achievement tracking
  cores: Map<CoreRulepackId, CoreState>;
  circuits: Map<CircuitRulepackId, CircuitState>;

  // Score tracking
  currentScore: number;

  // Random generator for this service
  random: SeededRandom;
}

/**
 * Configuration for momentum calculation (computed at view-time)
 * NOTE: These values are only used for test data generation;
 * actual momentum is computed from circuitCount in aggregators
 */
const MOMENTUM_RATES = {
  CORE_BURST: 100, // Momentum per earned Core (one-time)
  CIRCUIT_DAILY: 10, // Momentum per nominal Circuit per day
};

/**
 * Check if all prerequisites are met for a core
 */
function arePrerequisitesMet(
  rulepackId: CoreRulepackId,
  cores: Map<CoreRulepackId, CoreState>,
): boolean {
  const config = CORE_DIFFICULTY[rulepackId];
  if (!config.prerequisites || config.prerequisites.length === 0) {
    return true;
  }
  return config.prerequisites.every((prereq) => cores.get(prereq)?.earned === true);
}

/**
 * Initialize cores with realistic distribution based on difficulty and persona
 * 
 * Uses weighted selection respecting:
 * 1. Prerequisites (if any)
 * 2. Difficulty multipliers (persona-specific)
 * 3. Base odds (core-specific initial distribution)
 * 4. Persona ceiling (maximum achievable cores)
 */
function initializeCores(
  persona: ServicePersona,
  random: SeededRandom,
): Map<CoreRulepackId, CoreState> {
  const cores = new Map<CoreRulepackId, CoreState>();
  let earnedCount = 0;

  // Process in order that respects prerequisites
  for (const rulepackId of CORE_INIT_ORDER) {
    const config = CORE_DIFFICULTY[rulepackId];

    // Check prerequisites
    if (!arePrerequisitesMet(rulepackId, cores)) {
      cores.set(rulepackId, { earned: false });
      continue;
    }

    // Check ceiling
    if (earnedCount >= persona.coreCeiling) {
      cores.set(rulepackId, { earned: false });
      continue;
    }

    // Calculate effective odds
    const difficultyMult = persona.difficultyMultipliers[config.difficulty];
    const effectiveOdds = config.baseOdds * difficultyMult;

    // Roll for this core
    const earned = random.nextBoolean(effectiveOdds);

    cores.set(rulepackId, {
      earned,
      earnedOnDay: earned ? 0 : undefined,
    });

    if (earned) {
      earnedCount++;
    }
  }

  return cores;
}

/**
 * Initialize service state for day 0
 * 
 * Uses realistic distribution model:
 * - Cores: Based on difficulty, prerequisites, and persona ceiling
 * - Circuits: Based on persona volatility profile
 * - Score: Based on persona score range
 */
export function initializeServiceState(
  serviceId: string,
  persona: ServicePersona,
): ServiceState {
  const random = new SeededRandom(serviceId);

  // Initialize cores with difficulty-based distribution
  const cores = initializeCores(persona, random);

  // Initialize circuits based on persona
  const circuits = new Map<CircuitRulepackId, CircuitState>();
  const startCircuitCount = random.nextInt(
    persona.circuitBaseRange[0],
    persona.circuitBaseRange[1],
  );

  // Shuffle circuits for random selection of which ones are active
  const shuffledCircuits = [...CIRCUIT_RULEPACKS].sort(() => random.next() - 0.5);
  for (let i = 0; i < CIRCUIT_RULEPACKS.length; i++) {
    const rulepackId = shuffledCircuits[i];
    const isActive = i < startCircuitCount;
    
    // V3: For inactive circuits, set lastActiveDay to simulate when they last passed
    // Random 1-5 days ago for variety in initial DEGRADING/DOWN states
    const lastActiveDay = isActive ? undefined : -random.nextInt(1, 5);
    
    circuits.set(rulepackId, {
      active: isActive,
      consecutiveDays: isActive ? random.nextInt(1, 14) : 0,
      lastActiveDay,
    });
  }

  // Initial score
  const currentScore = random.nextInt(
    persona.scoreStartRange[0],
    persona.scoreStartRange[1],
  );

  // Initial flight hours based on starting achievements
  return {
    serviceId,
    persona,
    currentDay: 0,
    cores,
    circuits,
    currentScore,
    random,
  };
}

/**
 * Select a candidate core to attempt gaining
 * 
 * Picks from unearned cores that meet prerequisites, weighted by difficulty
 * Returns null if no valid candidates or ceiling reached
 */
function selectCoreCandidate(
  cores: Map<CoreRulepackId, CoreState>,
  persona: ServicePersona,
  random: SeededRandom,
): CoreRulepackId | null {
  const currentCount = countEarnedCores(cores);

  // Check ceiling
  if (currentCount >= persona.coreCeiling) {
    return null;
  }

  // Build list of valid candidates (unearned with met prerequisites)
  const candidates: { rulepackId: CoreRulepackId; weight: number }[] = [];

  for (const rulepackId of CORE_RULEPACKS) {
    const state = cores.get(rulepackId);
    if (state?.earned) continue;

    if (!arePrerequisitesMet(rulepackId, cores)) continue;

    const config = CORE_DIFFICULTY[rulepackId];
    const difficultyMult = persona.difficultyMultipliers[config.difficulty];

    // Skip if difficulty makes this impossible for persona
    if (difficultyMult <= 0) continue;

    // Weight by difficulty multiplier (easier = more likely to attempt)
    candidates.push({ rulepackId, weight: difficultyMult });
  }

  if (candidates.length === 0) {
    return null;
  }

  // Weighted random selection
  return random.pickWeighted(
    candidates.map((c) => ({ value: c.rulepackId, weight: c.weight })),
  );
}

/**
 * Evolve state for next day
 * Returns new state (immutable update)
 * 
 * Core evolution model:
 * 1. Check if service "invests" today (coreGainChancePerDay)
 * 2. If yes, select a candidate core based on difficulty weights
 * 3. Attempt to earn it (automatic success if selected)
 * 4. Max one core per day (realistic improvement pace)
 */
export function evolveState(state: ServiceState): ServiceState {
  const { persona, random } = state;
  const nextDay = state.currentDay + 1;

  // Clone maps for immutability
  const cores = new Map(state.cores);
  const circuits = new Map(state.circuits);

  // Evolve Cores - per-service daily chance model
  // This creates realistic ~3% of services gaining cores in 30 days
  const shouldAttemptCore = random.nextBoolean(persona.coreGainChancePerDay);

  if (shouldAttemptCore) {
    const candidate = selectCoreCandidate(cores, persona, random);
    if (candidate) {
      cores.set(candidate, {
        earned: true,
        earnedOnDay: nextDay,
      });
    }
  }

  // Evolve Circuits (volatile - can flip based on volatility)
  for (const [rulepackId, circuitState] of circuits) {
    const shouldFlip = random.nextBoolean(persona.circuitVolatility);

    if (shouldFlip) {
      // Flip the circuit state
      const wasActive = circuitState.active;
      const nowActive = !wasActive;
      
      circuits.set(rulepackId, {
        active: nowActive,
        consecutiveDays: wasActive ? 0 : 1,
        // V3: Track lastActiveDay for time-based vitality
        // If becoming inactive: record current day as last active
        // If becoming active: clear lastActiveDay (currently passing)
        lastActiveDay: nowActive ? undefined : nextDay,
      });
    } else if (circuitState.active) {
      // Maintain active streak - keep lastActiveDay undefined (currently passing)
      circuits.set(rulepackId, {
        active: true,
        consecutiveDays: circuitState.consecutiveDays + 1,
        lastActiveDay: undefined,
      });
    } else {
      // Maintain inactive state - preserve lastActiveDay from when it became inactive
      circuits.set(rulepackId, {
        active: false,
        consecutiveDays: 0,
        lastActiveDay: circuitState.lastActiveDay,
      });
    }
  }

  // Evolve score based on trend
  let scoreDelta = random.nextInt(
    persona.scoreDailyDelta[0],
    persona.scoreDailyDelta[1],
  );

  // Apply trend bias
  switch (persona.scoreTrend) {
    case 'up':
      scoreDelta = Math.max(0, scoreDelta); // Bias positive
      break;
    case 'down':
      scoreDelta = Math.min(0, scoreDelta); // Bias negative
      break;
    case 'volatile':
      // Double the magnitude for volatility
      scoreDelta = scoreDelta * 2;
      break;
    case 'stable':
      // Reduce magnitude for stability
      scoreDelta = Math.round(scoreDelta * 0.5);
      break;
  }

  const currentScore = Math.max(0, Math.min(100, state.currentScore + scoreDelta));

  return {
    ...state,
    currentDay: nextDay,
    cores,
    circuits,
    currentScore,
  };
}

/**
 * Count earned cores
 */
export function countEarnedCores(cores: Map<CoreRulepackId, CoreState>): number {
  let count = 0;
  for (const state of cores.values()) {
    if (state.earned) count++;
  }
  return count;
}

/**
 * Count active circuits
 */
export function countActiveCircuits(circuits: Map<CircuitRulepackId, CircuitState>): number {
  let count = 0;
  for (const state of circuits.values()) {
    if (state.active) count++;
  }
  return count;
}

/**
 * Calculate flight hours earned for current state
 */
export function calculateDailyMomentum(state: ServiceState): number {
  // Daily momentum = circuits × 10 (Cores no longer contribute per-scan)
  const circuitCount = countActiveCircuits(state.circuits);
  return circuitCount * MOMENTUM_RATES.CIRCUIT_DAILY;
}

/**
 * Pick risk level based on persona weights
 */
export function pickRiskLevel(state: ServiceState): 'NOMINAL' | 'WATCHLIST' | 'HOLD' {
  const { random, persona } = state;
  const options = [
    { value: 'NOMINAL' as const, weight: persona.riskWeights.NOMINAL },
    { value: 'WATCHLIST' as const, weight: persona.riskWeights.WATCHLIST },
    { value: 'HOLD' as const, weight: persona.riskWeights.HOLD },
  ];
  return random.pickWeighted(options);
}
