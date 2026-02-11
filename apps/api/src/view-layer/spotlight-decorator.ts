// apps/api/src/view-layer/spotlight-decorator.ts
// Shared utility for decorating recommendations with spotlight info

import type { SpotlightConfig } from '../config/spotlight-schemas.js';
import type { UpgradeRecommendation, SpotlightDecoration } from '@ground-control/shared';
import type { TelemetryUnblocks } from './readiness-aggregator.js';

/**
 * Candidate shape for spotlight matching (canonical - used by controller and decorator)
 */
export interface SpotlightMatchCandidate {
  pillarId?: string;
  rulepackId?: string;
  ruleId?: string;
  tags?: string[];
  /**
   * V4: For UNBLOCK_TELEMETRY recommendations - contains aggregated rulepacks/rules
   * When present, spotlight matches if ANY of the underlying items match
   */
  unblocks?: TelemetryUnblocks;
}

/**
 * Match a candidate against the spotlight (canonical - single source of truth)
 * Uses matchAny semantics: ANY selector match succeeds.
 * Used by spotlight-decorator and spotlight controller for protocols/topChecks.
 * 
 * V4: When candidate has `unblocks`, checks if ANY underlying rulepack/rule matches
 */
export function spotlightMatchesCandidate(
  spotlight: SpotlightConfig,
  candidate: SpotlightMatchCandidate,
): boolean {
  const { matchAny } = spotlight;

  // Check primary fields first
  const pillarMatch = candidate.pillarId
    ? (matchAny.pillarIds?.includes(candidate.pillarId) ?? false)
    : false;

  const rulepackMatch = candidate.rulepackId
    ? (matchAny.rulepackIds?.includes(candidate.rulepackId) ?? false)
    : false;

  const ruleMatch = candidate.ruleId
    ? (matchAny.ruleIds?.includes(candidate.ruleId) ?? false)
    : false;

  const tagMatch = candidate.tags?.some(
    (t) => matchAny.tags?.includes(t),
  ) ?? false;

  if (pillarMatch || rulepackMatch || ruleMatch || tagMatch) {
    return true;
  }

  // V4: Check unblocks if present (for aggregated telemetry recommendations)
  // Spotlight applies if ANY underlying rulepack/rule/pillar matches
  if (candidate.unblocks) {
    // Check if any unblocked rulepack matches
    const unblockedRulepackMatch = candidate.unblocks.rulepacks?.some(
      rp => matchAny.rulepackIds?.includes(rp.id) || matchAny.pillarIds?.includes(rp.pillarId),
    ) ?? false;

    if (unblockedRulepackMatch) {
      return true;
    }

    // Check if any unblocked rule matches
    const unblockedRuleMatch = candidate.unblocks.topRules?.some(
      r => matchAny.ruleIds?.includes(r.ruleId),
    ) ?? false;

    if (unblockedRuleMatch) {
      return true;
    }
  }

  return false;
}

/**
 * Match a recommendation against the active spotlight (decorator internal)
 */
function matchRecommendationToSpotlight(
  rec: SpotlightMatchCandidate,
  activeSpotlight: SpotlightConfig,
): boolean {
  return spotlightMatchesCandidate(activeSpotlight, rec);
}

/**
 * Create spotlight decoration object for matched recommendations
 */
function createSpotlightDecoration(spotlight: SpotlightConfig): SpotlightDecoration {
  return {
    id: spotlight.id,
    title: spotlight.title,
    kind: 'org_focus',
  };
}

/**
 * Decorate a single recommendation with spotlight info if it matches
 * 
 * @param rec - The upgrade recommendation to decorate
 * @param activeSpotlight - The currently enabled spotlight (null if none)
 * @returns The recommendation with spotlight decoration if matched, unchanged otherwise
 */
export function decorateWithSpotlight<T extends UpgradeRecommendation>(
  rec: T,
  activeSpotlight: SpotlightConfig | null,
): T {
  // No active spotlight = return unchanged
  if (!activeSpotlight) {
    return rec;
  }

  // Check if recommendation matches spotlight
  const matched = matchRecommendationToSpotlight(rec, activeSpotlight);
  
  if (!matched) {
    return rec;
  }

  // Decorate with spotlight info
  return {
    ...rec,
    spotlight: createSpotlightDecoration(activeSpotlight),
  };
}

/**
 * Decorate all recommendations in a list with spotlight info
 * 
 * @param recs - Array of upgrade recommendations
 * @param activeSpotlight - The currently enabled spotlight (null if none)
 * @returns Array of recommendations with spotlight decoration where matched
 */
export function decorateListWithSpotlight<T extends UpgradeRecommendation>(
  recs: T[],
  activeSpotlight: SpotlightConfig | null,
): T[] {
  // No active spotlight = return unchanged
  if (!activeSpotlight) {
    return recs;
  }

  return recs.map(r => decorateWithSpotlight(r, activeSpotlight));
}
