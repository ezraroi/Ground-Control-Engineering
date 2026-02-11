// apps/api/src/engine/collectors/sonic/types.ts
// Sonic collector types

/**
 * Dependency info extracted from join URL
 */
export interface SonicDependency {
  /** Name of the dependency (extracted from URL) */
  name: string;
  /** Type: 'service' or 'resource' */
  type: 'service' | 'resource';
  /** Original URL from join array */
  url: string;
}

/**
 * Sonic namespace configuration data
 * 
 * This is a minimal representation - we only extract what we need
 * to avoid breaking if Sonic's schema changes.
 */
export interface SonicData {
  /** Whether .af/namespaces/default.json exists */
  hasNamespaceConfig: boolean;

  /** Namespace name (if configured) */
  namespace?: string;

  /** Team name (if configured) */
  team?: string;

  /** Environment type (if configured) */
  envType?: string;

  /** Dependency analysis */
  dependencies: {
    /** Direct service dependencies */
    services: SonicDependency[];
    /** Direct resource dependencies (DBs, queues, etc.) */
    resources: SonicDependency[];
    /** Total count of all direct dependencies */
    total: number;
    /** Count of service dependencies */
    serviceCount: number;
    /** Count of resource dependencies */
    resourceCount: number;
  };

  /** 
   * Vulnerability score using Sonic's formula:
   * (direct_services × 3) + (direct_resources × 2)
   * Note: We only count direct deps since we can't recursively fetch indirect
   */
  vulnerabilityScore: number;
}

/**
 * Risk level based on vulnerability score
 */
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

/**
 * Vulnerability thresholds (matching Sonic's documenter)
 */
export const VULNERABILITY_THRESHOLDS: Record<RiskLevel, number> = {
  LOW: 8,       // ≤8: Well-isolated service
  MEDIUM: 15,   // 9-15: Typical microservice
  HIGH: 30,     // 16-30: Complex, consider splitting
  CRITICAL: 50, // >30: Highly coupled, needs attention
};

/**
 * Get risk level from vulnerability score
 */
export function getRiskLevel(score: number): RiskLevel {
  if (score <= VULNERABILITY_THRESHOLDS.LOW) return 'LOW';
  if (score <= VULNERABILITY_THRESHOLDS.MEDIUM) return 'MEDIUM';
  if (score <= VULNERABILITY_THRESHOLDS.HIGH) return 'HIGH';
  return 'CRITICAL';
}
