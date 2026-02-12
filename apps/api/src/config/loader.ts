// apps/api/src/config/loader.ts
// YAML configuration loader with Zod validation

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { PillarsFileSchema, RulepackFileSchema } from './schemas.js';
import { SpotlightsFileSchema, type SpotlightConfig } from './spotlight-schemas.js';
import { FocusModesFileSchema, type FocusModeConfig } from './focus-mode-schemas.js';
import { ConfigResolver } from './config-resolver.js';
import type { PillarConfig } from '../domain/interfaces/pillar.js';
import type { RulepackConfig, VitalityThresholds } from '../domain/interfaces/rulepack.js';
import { createLogger } from '../lib/logger.js';

/**
 * V3: Default VitalityThresholds - MEANING config for CircuitState derivation
 * 
 * SCAN-CADENCE INDEPENDENCE:
 * These are HOUR-based thresholds. The same real-world situation produces
 * the same CircuitState regardless of how often we scan.
 * 
 * THE CORE TRUTH:
 * DEGRADING/DOWN answers "how long has this problem existed?" (not how many scans failed).
 * This is fair: same problem duration = same state, regardless of activity level.
 * 
 * TWO DIMENSIONS:
 * - Check's window (e.g., 24h crashes, 20 MRs) = measurement scope (truth)
 * - VitalityThresholds (hours) = coaching urgency (meaning)
 * 
 * If thresholds change, ALL historical views update immediately.
 */
export const DEFAULT_VITALITY_THRESHOLDS: VitalityThresholds = {
  degradingAfterHours: 24,  // 1 day warning (medium urgency default)
  downAfterHours: 72,       // 3 days critical
};

/**
 * Get global VitalityThresholds for view-time CircuitState derivation
 * 
 * @deprecated Use getVitalityThresholdsForRulepack() for per-rulepack resolution
 */
export function getVitalityThresholds(): VitalityThresholds {
  return DEFAULT_VITALITY_THRESHOLDS;
}

/**
 * Get VitalityThresholds for a specific rulepack
 * 
 * Returns per-rulepack thresholds if configured in YAML, otherwise global defaults.
 * This allows different urgency profiles per Circuit type:
 * - Runtime stability (crashes): more urgent → shorter thresholds
 * - CI stability (flaky tests): less urgent → longer thresholds
 * 
 * @param rulepackConfig - The rulepack configuration (may have vitalityThresholds)
 * @returns VitalityThresholds to use for this rulepack
 */
export function getVitalityThresholdsForRulepack(
  rulepackConfig?: RulepackConfig
): VitalityThresholds {
  return rulepackConfig?.vitalityThresholds ?? DEFAULT_VITALITY_THRESHOLDS;
}

const logger = createLogger('config-loader');

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Engine-level configuration
 * 
 * These are operational settings that control engine behavior,
 * loaded from environment variables or defaults.
 * 
 * Distinction from YAML config:
 * - YAML config (pillars, rulepacks): defines WHAT to evaluate and thresholds
 * - Engine config: defines HOW the engine operates (observation scope, performance)
 */
export interface EngineConfig {
  /**
   * V3: Max historical scans to query for lastPassedAt lookup
   * 
   * This is ENGINE config (observation scope), NOT meaning config.
   * It controls HOW MUCH history we search when finding the last passing scan.
   * Similar to how check params like windowHours control observation scope.
   * 
   * Note: The MEANING config (degradingAfterHours, downAfterHours) is in VitalityThresholds
   * and is applied at view-time to interpret (now - lastPassedAt) into CircuitState.
   * 
   * Default: 10 scans
   * Env var: VITALITY_LOOKBACK_SCANS
   */
  vitalityLookbackScans: number;
}

export interface GroundControlConfig {
  pillars: PillarConfig[];
  rulepacks: RulepackConfig[];
  spotlights: SpotlightConfig[];
  focusModes: FocusModeConfig[];
  /** ConfigResolver for view-time config lookup (truth → view hydration) */
  configResolver: ConfigResolver;
  /** V3: Engine-level operational config */
  engineConfig: EngineConfig;
}

/**
 * Load and validate pillars.yaml
 */
function loadPillars(configDir: string): PillarConfig[] {
  const pillarsPath = join(configDir, 'pillars.yaml');
  
  try {
    const content = readFileSync(pillarsPath, 'utf-8');
    const raw = yaml.load(content);
    const validated = PillarsFileSchema.parse(raw);
    
    logger.info({ count: validated.pillars.length }, 'Loaded pillars');
    return validated.pillars;
  } catch (error) {
    // Use 'err' key for pino's error serializer to work properly
    logger.error({ err: error, path: pillarsPath }, 'Failed to load pillars.yaml');
    throw new Error(`Invalid pillars.yaml: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Load and validate all rulepacks from rulepacks/ directory
 */
/**
 * Map of rulepackId -> relative source file path (for Flight Manual editUrl generation)
 * Populated during loadRulepacks, consumed by ProtocolMetadataResolver
 */
const rulepackSourceFiles = new Map<string, string>();

/** Get the source file path for a rulepack (relative to repo root) */
export function getRulepackSourceFile(rulepackId: string): string | undefined {
  return rulepackSourceFiles.get(rulepackId);
}

/** Get all rulepack source file mappings */
export function getAllRulepackSourceFiles(): ReadonlyMap<string, string> {
  return rulepackSourceFiles;
}

function loadRulepacks(configDir: string): RulepackConfig[] {
  const rulepacksDir = join(configDir, 'rulepacks');
  const rulepacks: RulepackConfig[] = [];
  
  try {
    const files = readdirSync(rulepacksDir).filter(f => f.endsWith('.yaml') || f.endsWith('.yml'));
    
    for (const file of files) {
      const filePath = join(rulepacksDir, file);
      const content = readFileSync(filePath, 'utf-8');
      const raw = yaml.load(content);
      const validated = RulepackFileSchema.parse(raw);
      rulepacks.push(validated);
      // Record source file path for Flight Manual editUrl generation
      rulepackSourceFiles.set(validated.id, `apps/api/src/config/rulepacks/${file}`);
      logger.debug({ id: validated.id, file }, 'Loaded rulepack');
    }
    
    logger.info({ count: rulepacks.length }, 'Loaded rulepacks');
    return rulepacks;
  } catch (error) {
    // Use 'err' key for pino's error serializer to work properly
    logger.error({ err: error }, 'Failed to load rulepacks');
    throw new Error(`Invalid rulepack config: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Build lookup indexes from loaded config for semantic validation
 * Exported for unit testing
 */
export interface ConfigIndexes {
  pillarIds: Set<string>;
  rulepackIds: Set<string>;
  globalRuleIds: Set<string>;
  allTags: Set<string>;
}

export function buildConfigIndexes(pillars: PillarConfig[], rulepacks: RulepackConfig[]): ConfigIndexes {
  const pillarIds = new Set(pillars.map(p => p.id));
  const rulepackIds = new Set(rulepacks.map(r => r.id));
  const globalRuleIds = new Set<string>();
  const allTags = new Set<string>();
  
  for (const rulepack of rulepacks) {
    for (const rule of rulepack.rules) {
      globalRuleIds.add(rule.ruleId);
      if (rule.tags) {
        rule.tags.forEach(tag => allTags.add(tag));
      }
    }
  }
  
  return { pillarIds, rulepackIds, globalRuleIds, allTags };
}

/**
 * Validate spotlight semantic references against config indexes
 * Pure function - exported for unit testing
 * 
 * Validates:
 * - Only 0 or 1 spotlight is enabled
 * - pillarIds reference existing pillars
 * - rulepackIds reference existing rulepacks
 * - ruleIds reference existing rules
 * 
 * @throws Error if validation fails
 */
export function validateSpotlightSemantics(
  spotlights: SpotlightConfig[],
  indexes: ConfigIndexes
): void {
  const enabledSpotlights: string[] = [];
  
  for (const spotlight of spotlights) {
    // Track enabled spotlights (must be 0 or 1)
    if (spotlight.enabled) {
      enabledSpotlights.push(spotlight.id);
    }
    
    // Validate pillarIds references
    if (spotlight.matchAny.pillarIds) {
      for (const pillarId of spotlight.matchAny.pillarIds) {
        if (!indexes.pillarIds.has(pillarId)) {
          throw new Error(
            `Spotlight "${spotlight.id}" references unknown pillarId "${pillarId}"`
          );
        }
      }
    }
    
    // Validate rulepackIds references
    if (spotlight.matchAny.rulepackIds) {
      for (const rulepackId of spotlight.matchAny.rulepackIds) {
        if (!indexes.rulepackIds.has(rulepackId)) {
          throw new Error(
            `Spotlight "${spotlight.id}" references unknown rulepackId "${rulepackId}"`
          );
        }
      }
    }
    
    // Validate ruleIds references
    if (spotlight.matchAny.ruleIds) {
      for (const ruleId of spotlight.matchAny.ruleIds) {
        if (!indexes.globalRuleIds.has(ruleId)) {
          throw new Error(
            `Spotlight "${spotlight.id}" references unknown ruleId "${ruleId}"`
          );
        }
      }
    }
    
    // Optional: warn on unknown tags (not an error, just informational)
    if (spotlight.matchAny.tags) {
      for (const tag of spotlight.matchAny.tags) {
        if (!indexes.allTags.has(tag)) {
          logger.warn(
            { spotlightId: spotlight.id, tag },
            'Spotlight references tag not found in any rule (may be intentional for future rules)'
          );
        }
      }
    }
  }
  
  // Validate only 0 or 1 spotlight is enabled
  if (enabledSpotlights.length > 1) {
    throw new Error(
      `Multiple spotlights enabled: [${enabledSpotlights.map(s => `"${s}"`).join(', ')}]. ` +
      `Only one spotlight may be enabled at a time.`
    );
  }
}

// Note: validateAchievementTypes() removed - achievementType is now derived from check windowType
// STATIC → CORE, ROLLING → CIRCUIT. Derivation happens in Enricher.

/**
 * Validate LADDER rulepack semantic constraints
 * Pure function - exported for unit testing
 * 
 * Schema-enforced constraints (BadgeConfigSchema discriminated union):
 * - badge.thresholds exists and is { gold: number, silver: number, bronze: number }
 * - baseline is NONE | BRONZE | SILVER | GOLD (not PASS)
 * 
 * Remaining semantic constraint (cannot be expressed in schema):
 * - LADDER rules must NOT have params.thresholds (thresholds live at badge level only)
 * 
 * @throws Error if validation fails
 */
export function validateLadderRulepacks(rulepacks: RulepackConfig[]): void {
  for (const rulepack of rulepacks) {
    if (rulepack.badge.type !== 'LADDER') {
      continue;
    }

    // LADDER rules must NOT have params.thresholds (thresholds belong at badge level)
    for (const rule of rulepack.rules) {
      const params = rule.params as Record<string, unknown> | undefined;
      if (params && 'thresholds' in params) {
        throw new Error(
          `LADDER rulepack "${rulepack.id}" rule "${rule.ruleId}" has params.thresholds. ` +
          `Thresholds must be defined at badge level only (badge.thresholds), not in rule params. ` +
          `Remove params.thresholds and ensure badge.thresholds is configured.`
        );
      }
    }
  }

  logger.info('LADDER rulepack validation passed');
}

/**
 * Validate GATEKEEPER-specific constraints
 * Pure function - exported for unit testing
 * 
 * Validates:
 * 1. `blocking` property is only used on GATEKEEPER badge types
 * 2. Blocking GATEKEEPER rules must have a `threshold` defined
 * 
 * Unified Badge Evaluation Model - Step 3 (Meaning):
 * - GATEKEEPER rules need thresholds to determine PASS/FAIL from observedValue
 * - Non-blocking rules are displayed but don't affect badge outcome
 * 
 * The `blocking` property controls whether a rule's failure affects badge outcome:
 * - blocking: true (default) → rule must pass for GATEKEEPER badge to PASS
 * - blocking: false → rule is evaluated/shown but doesn't affect badge
 * 
 * This concept only applies to GATEKEEPER (checklist model), not LADDER (tiered, MIN aggregation).
 * 
 * @throws Error if validation fails
 */
export function validateGatekeeperRulepacks(rulepacks: RulepackConfig[]): void {
  for (const rulepack of rulepacks) {
    const isGatekeeper = rulepack.badge.type === 'GATEKEEPER';
    
    for (const rule of rulepack.rules) {
      // blocking property only allowed on GATEKEEPER
      if (rule.blocking !== undefined && !isGatekeeper) {
        throw new Error(
          `Rule "${rule.ruleId}" in rulepack "${rulepack.id}" has blocking=${rule.blocking}, ` +
          `but blocking is only valid for GATEKEEPER badge type. ` +
          `Rulepack has badge.type="${rulepack.badge.type}".`
        );
      }
      
      // ALL GATEKEEPER rules must have threshold (blocking only affects aggregation, not status computation)
      if (isGatekeeper && !rule.threshold) {
        throw new Error(
          `GATEKEEPER rule "${rule.ruleId}" in rulepack "${rulepack.id}" missing threshold. ` +
          `All GATEKEEPER rules must define a threshold to compute PASS/FAIL status.`
        );
      }
    }
  }

  logger.info('GATEKEEPER rulepack validation passed');
}

/**
 * Validate baseline-to-badge-type semantic compatibility
 * Pure function - exported for unit testing
 * 
 * Schema-enforced constraints (BadgeConfigSchema discriminated union):
 * - GATEKEEPER baseline: PASS | NONE
 * - LADDER baseline: NONE | BRONZE | SILVER | GOLD
 * 
 * Remaining semantic constraint (cross-field, cannot be expressed in schema):
 * - GATEKEEPER with baseline != NONE must have at least one blocking rule (empty gate prevention)
 * 
 * @throws Error if validation fails
 */
export function validateBaselineCompatibility(rulepacks: RulepackConfig[]): void {
  for (const rulepack of rulepacks) {
    const { type, baseline } = rulepack.badge;

    // GATEKEEPER with baseline != NONE must have at least one blocking rule
    if (type === 'GATEKEEPER' && baseline !== 'NONE') {
      const hasBlockingRule = rulepack.rules.some(r => r.blocking !== false);
      if (!hasBlockingRule) {
        throw new Error(
          `GATEKEEPER rulepack "${rulepack.id}" has baseline="${baseline}" but no blocking rules. ` +
          `A readiness-gating rulepack must have at least one rule that can fail the gate.`
        );
      }
    }
  }

  logger.info('Baseline compatibility validation passed');
}

/**
 * Load and validate spotlights.yaml with semantic cross-validation
 * Returns empty array if file doesn't exist (spotlights are optional)
 */
function loadSpotlights(
  configDir: string,
  pillars: PillarConfig[],
  rulepacks: RulepackConfig[],
): SpotlightConfig[] {
  const spotlightsPath = join(configDir, 'spotlights.yaml');
  
  // Spotlights are optional - return empty array if file doesn't exist
  if (!existsSync(spotlightsPath)) {
    logger.info('No spotlights.yaml found, skipping spotlight loading');
    return [];
  }
  
  try {
    const content = readFileSync(spotlightsPath, 'utf-8');
    const raw = yaml.load(content);
    const validated = SpotlightsFileSchema.parse(raw);
    
    // Build lookup indexes and run semantic validation
    const indexes = buildConfigIndexes(pillars, rulepacks);
    validateSpotlightSemantics(validated.spotlights, indexes);
    
    const activeSpotlight = validated.spotlights.find(s => s.enabled)?.id ?? 'none';
    logger.info(
      { count: validated.spotlights.length, activeSpotlight },
      'Loaded spotlights'
    );
    
    return validated.spotlights;
  } catch (error) {
    // Use 'err' key for pino's error serializer to work properly
    logger.error({ err: error, path: spotlightsPath }, 'Failed to load spotlights.yaml');
    throw new Error(`Invalid spotlights.yaml: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Validate config integrity
 */
function validateConfig(config: Pick<GroundControlConfig, 'pillars' | 'rulepacks' | 'spotlights'>): void {
  // Validate badge-type-specific constraints (fail-fast)
  validateLadderRulepacks(config.rulepacks);
  validateGatekeeperRulepacks(config.rulepacks);
  validateBaselineCompatibility(config.rulepacks);
  
  const pillarIds = new Set(config.pillars.map(p => p.id));
  const rulepackIds = new Set<string>();
  
  // Global ruleId uniqueness check (required for spotlight selectors)
  const globalRuleIds = new Map<string, string>(); // ruleId -> rulepackId (for error message)
  
  for (const rulepack of config.rulepacks) {
    // Check rulepack ID uniqueness
    if (rulepackIds.has(rulepack.id)) {
      throw new Error(`Duplicate rulepack ID: ${rulepack.id}`);
    }
    rulepackIds.add(rulepack.id);
    
    // Check pillar reference
    if (!pillarIds.has(rulepack.pillarId)) {
      throw new Error(`Rulepack "${rulepack.id}" references unknown pillar "${rulepack.pillarId}"`);
    }
    
    // Check rule ID uniqueness within rulepack AND globally
    const localRuleIds = new Set<string>();
    for (const rule of rulepack.rules) {
      // Local uniqueness (within rulepack)
      if (localRuleIds.has(rule.ruleId)) {
        throw new Error(`Duplicate rule ID "${rule.ruleId}" in rulepack "${rulepack.id}"`);
      }
      localRuleIds.add(rule.ruleId);
      
      // Global uniqueness (across all rulepacks)
      const existingRulepack = globalRuleIds.get(rule.ruleId);
      if (existingRulepack) {
        throw new Error(
          `Duplicate global ruleId "${rule.ruleId}" found in rulepack "${rulepack.id}". ` +
          `Already defined in rulepack "${existingRulepack}". RuleIds must be unique across all rulepacks.`
        );
      }
      globalRuleIds.set(rule.ruleId, rulepack.id);
    }
  }
  
  logger.info('Config validation passed');
}

/**
 * Load and validate focus-modes.yaml
 * Focus modes are required - throws if file doesn't exist
 */
function loadFocusModes(configDir: string): FocusModeConfig[] {
  const focusModesPath = join(configDir, 'focus-modes.yaml');
  
  try {
    const content = readFileSync(focusModesPath, 'utf-8');
    const raw = yaml.load(content);
    const validated = FocusModesFileSchema.parse(raw);
    
    logger.info({ count: validated.focusModes.length }, 'Loaded focus modes');
    return validated.focusModes;
  } catch (error) {
    logger.error({ err: error, path: focusModesPath }, 'Failed to load focus-modes.yaml');
    throw new Error(`Invalid focus-modes.yaml: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Get the active spotlight from config (0 or 1)
 */
export function getActiveSpotlight(config: GroundControlConfig): SpotlightConfig | null {
  return config.spotlights.find(s => s.enabled) ?? null;
}

/**
 * Get focus mode config by ID
 * @throws Error if focus mode not found (no defaults, explicit config required)
 */
export function getFocusModeConfig(
  focusModes: FocusModeConfig[],
  focusModeId: string
): FocusModeConfig {
  const config = focusModes.find(fm => fm.id === focusModeId);
  if (!config) {
    throw new Error(`Focus mode "${focusModeId}" not found in configuration`);
  }
  return config;
}

/**
 * Load engine config from environment variables
 */
function loadEngineConfig(): EngineConfig {
  const vitalityLookbackScans = parseInt(
    process.env.VITALITY_LOOKBACK_SCANS ?? '10',
    10
  );
  
  logger.info({ vitalityLookbackScans }, 'Loaded engine config');
  
  return {
    vitalityLookbackScans,
  };
}

/**
 * Load all configuration
 */
export async function loadConfig(): Promise<GroundControlConfig> {
  const configDir = join(__dirname, '.');
  
  // 1. Load pillars first (no dependencies)
  const pillars = loadPillars(configDir);
  
  // 2. Load rulepacks (depends on pillarIds)
  const rulepacks = loadRulepacks(configDir);
  
  // 3. Load spotlights (depends on pillarIds, rulepackIds, ruleIds)
  const spotlights = loadSpotlights(configDir, pillars, rulepacks);
  
  // 4. Load focus modes (independent)
  const focusModes = loadFocusModes(configDir);
  
  // 5. Validate config before creating resolver
  validateConfig({ pillars, rulepacks, spotlights });
  
  // 6. Create ConfigResolver for view-time config lookup
  const configResolver = new ConfigResolver(rulepacks);
  logger.info('Created ConfigResolver for view-time hydration');
  
  // 7. Load engine config from environment
  const engineConfig = loadEngineConfig();
  
  return { pillars, rulepacks, spotlights, focusModes, configResolver, engineConfig };
}
