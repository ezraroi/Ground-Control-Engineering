// apps/api/src/domain/interfaces/pillar.ts
// Pillar configuration interfaces
//
// Note: readiness.requiredRulepacks removed — baseline is now on each rulepack's badge config

/**
 * Pillar definition (loaded from YAML)
 */
export interface PillarConfig {
  id: string;
  name: string;
  description: string;      // Required — surfaced in Flight Manual
}
