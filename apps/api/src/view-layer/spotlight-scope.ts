// apps/api/src/view-layer/spotlight-scope.ts
// Reusable spotlight scope computation — shared by card and brief endpoints
//
// These are view-layer aggregation functions (not domain logic).
// They consume scan truth and produce coaching-ready data.

import type { SpotlightConfig } from '../config/spotlight-schemas.js';
import type { RulepackConfig, ImpactLevel, EffortLevel } from '../domain/interfaces/rulepack.js';
import type { ConfigResolver } from '../config/config-resolver.js';
import type { SpotlightScanRow } from '../db/queries/types.js';
import type { ScanQueryService } from '../db/queries/scan-query-service.js';
import { CHECK_STATUS } from '../domain/schemas/enums.js';
import { spotlightMatchesCandidate } from './spotlight-decorator.js';

// ─────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────

/** Scope metrics for the spotlight card */
export interface SpotlightScope {
  servicesAffected: number;
  teamsAffected: number;
  closestWinsCount: number;
}

/** Lightweight start-here upgrade for the spotlight card */
export interface SpotlightStartHere {
  title: string;
  action: string;
  impact?: ImpactLevel;
  effort?: EffortLevel;
  rulepackId: string;
  ruleId?: string;
}

/** Matched protocol (rulepack) name and ID */
export interface MatchedProtocol {
  id: string;
  name: string;
}

// ─────────────────────────────────────────────────────────────────
// Scan data shapes (typed casts for raw JSON)
// ─────────────────────────────────────────────────────────────────

interface ScanRulepackResult {
  rulepackId: string;
  pillarId: string;
  badge?: { baselineMet: boolean };
  checks?: Array<{ ruleId: string; status: string }>;
}

interface ScanData {
  rulepackResults?: ScanRulepackResult[];
}

function parseScanData(scan: SpotlightScanRow): ScanRulepackResult[] {
  const data = scan.data as ScanData | null;
  return data?.rulepackResults ?? [];
}

// ─────────────────────────────────────────────────────────────────
// Public functions
// ─────────────────────────────────────────────────────────────────

/**
 * Get rulepacks that match the spotlight via matchAny semantics
 */
export function getMatchedProtocols(
  spotlight: SpotlightConfig,
  rulepacks: RulepackConfig[],
): MatchedProtocol[] {
  return rulepacks
    .filter((rp) => spotlightMatchesCandidate(spotlight, { pillarId: rp.pillarId, rulepackId: rp.id }))
    .map((rp) => ({ id: rp.id, name: rp.name }));
}

/**
 * Compute spotlight scope metrics from latest scans
 *
 * Counts:
 * - servicesAffected: services with at least one failing matched rulepack
 * - teamsAffected: unique teams owning affected services
 * - closestWinsCount: affected services that are genuine closest wins (1 global step from FLIGHT_READY)
 */
export function computeSpotlightScope(
  matchedRulepackIds: Set<string>,
  latestScans: SpotlightScanRow[],
): SpotlightScope {
  let servicesAffected = 0;
  let closestWinsCount = 0;
  const teamsAffected = new Set<string>();

  for (const scan of latestScans) {
    const rulepackResults = parseScanData(scan);

    const failingMatchedCount = rulepackResults.filter(
      (rr) => matchedRulepackIds.has(rr.rulepackId) && rr.badge && !rr.badge.baselineMet,
    ).length;

    if (failingMatchedCount > 0) {
      servicesAffected++;
      if (scan.teamIdAtScan) {
        teamsAffected.add(scan.teamIdAtScan);
      }
      if (scan.isClosestWin) {
        closestWinsCount++;
      }
    }
  }

  return {
    servicesAffected,
    teamsAffected: teamsAffected.size,
    closestWinsCount,
  };
}

/**
 * Find the top upgrade recommendation within spotlight scope
 *
 * Iterates scans to find the first failing check in a matched rulepack,
 * then hydrates it with config fields (implication, remediation, impact, effort)
 * via ConfigResolver for view-time lookup.
 *
 * Returns null when no failing checks exist in matched rulepacks.
 */
export function findStartHereUpgrade(
  matchedRulepackIds: Set<string>,
  latestScans: SpotlightScanRow[],
  configResolver: ConfigResolver,
): SpotlightStartHere | null {
  for (const scan of latestScans) {
    const rulepackResults = parseScanData(scan);

    for (const rr of rulepackResults) {
      if (!matchedRulepackIds.has(rr.rulepackId)) continue;

      const failingChecks = rr.checks?.filter((c) => c.status === CHECK_STATUS.NOT_MET) ?? [];
      if (failingChecks.length === 0) continue;

      const check = failingChecks[0];
      const ruleConfig = configResolver.getRuleConfigFields(rr.rulepackId, check.ruleId);
      if (!ruleConfig) continue;

      return {
        title: ruleConfig.implication,
        action: ruleConfig.remediation,
        impact: ruleConfig.impact,
        effort: ruleConfig.effort,
        rulepackId: rr.rulepackId,
        ruleId: check.ruleId,
      };
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────
// Spotlight card summary builder
// ─────────────────────────────────────────────────────────────────

/** Full spotlight card data for the org deck */
export interface SpotlightCardSummary {
  id: string;
  title: string;
  description: string;
  why?: string;
  ui?: { badgeText?: string; badgeIcon?: string };
  scope: SpotlightScope;
  startHere: SpotlightStartHere | null;
  matchedProtocols: MatchedProtocol[];
}

/**
 * Build the enriched spotlight card summary from raw config + scans.
 *
 * Shared by GET /org/spotlight/active and GET /org/recommendations
 * so the spotlight card data is always built the same way.
 */
export async function buildSpotlightCardSummary(
  spotlight: SpotlightConfig,
  rulepacks: RulepackConfig[],
  scanQueryService: ScanQueryService,
  configResolver: ConfigResolver,
): Promise<SpotlightCardSummary> {
  const protocols = getMatchedProtocols(spotlight, rulepacks);
  const matchedRulepackIds = new Set(protocols.map((p) => p.id));
  const latestScans = await scanQueryService.getLatestScansForSpotlight();
  const scope = computeSpotlightScope(matchedRulepackIds, latestScans);
  const startHere = findStartHereUpgrade(matchedRulepackIds, latestScans, configResolver);

  return {
    id: spotlight.id,
    title: spotlight.title,
    description: spotlight.description,
    why: spotlight.why,
    ui: spotlight.ui
      ? { badgeText: spotlight.ui.badgeText, badgeIcon: spotlight.ui.badgeIcon }
      : undefined,
    scope,
    startHere,
    matchedProtocols: protocols,
  };
}
