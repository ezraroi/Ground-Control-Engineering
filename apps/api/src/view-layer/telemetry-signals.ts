// apps/api/src/view-layer/telemetry-signals.ts
// Pure function for building rich telemetry signal details.
// Extracted from FlightDeckAggregator for testability.

import type { TelemetrySignalDetail } from '@ground-control/shared';
import type { EvaluationSnapshot } from '../domain/interfaces/snapshot.js';
import { getSignalLabel } from './vocabulary-provider.js';

/**
 * Lookup function that resolves missingSignalText for a blocked check.
 * Provided by the aggregator (delegates to ConfigResolver.hydrateCheck).
 */
export type MissingSignalTextResolver = (
  rulepackId: string,
  ruleId: string,
) => string | undefined;

/**
 * Build rich per-signal telemetry details from a snapshot.
 *
 * Pure function — all dependencies are injected:
 * - snapshot: the evaluation snapshot (truth)
 * - resolveMissingSignalText: lookup for YAML missingSignalText
 * - rulepackNames: map of rulepackId → display name
 */
export function buildTelemetrySignals(
  snapshot: EvaluationSnapshot,
  resolveMissingSignalText: MissingSignalTextResolver,
  rulepackNames: Record<string, string>,
): TelemetrySignalDetail[] {
  // Collect unique missing signal keys from both sources
  const signalKeys = new Set<string>();

  for (const [key, error] of Object.entries(snapshot.contextErrors)) {
    if (error.kind === 'COLLECTOR_FAILED') {
      signalKeys.add(key);
    }
  }

  for (const rp of snapshot.rulepackResults) {
    for (const check of rp.checks) {
      if (check.blockingStatus === 'BLOCKED' && check.missingContextKey) {
        signalKeys.add(check.missingContextKey);
      }
    }
  }

  return [...signalKeys].map(signal => {
    // Collector error reason from contextErrors (K: the "why")
    const contextError = snapshot.contextErrors[signal];
    const reason = contextError?.kind === 'COLLECTOR_FAILED'
      ? contextError.message
      : undefined;

    // Find the first blocked check for this signal to get howToConnect from YAML
    let howToConnect: string | undefined;
    for (const rp of snapshot.rulepackResults) {
      for (const check of rp.checks) {
        if (check.blockingStatus === 'BLOCKED' && check.missingContextKey === signal) {
          howToConnect = resolveMissingSignalText(check.rulepackId, check.ruleId);
          break;
        }
      }
      if (howToConnect) break;
    }

    // Collect all protocols blocked by this signal
    const blockedProtocols: TelemetrySignalDetail['blockedProtocols'] = [];
    const seenRulepacks = new Set<string>();
    for (const rp of snapshot.rulepackResults) {
      if (seenRulepacks.has(rp.rulepackId)) continue;
      const isBlockedBySignal = rp.checks.some(
        c => c.blockingStatus === 'BLOCKED' && c.missingContextKey === signal,
      );
      if (isBlockedBySignal) {
        seenRulepacks.add(rp.rulepackId);
        blockedProtocols.push({
          protocolId: rp.rulepackId,
          name: rulepackNames[rp.rulepackId] ?? rp.rulepackId,
        });
      }
    }

    return {
      signal,
      label: getSignalLabel(signal),
      reason,
      howToConnect,
      blockedProtocols,
    };
  });
}
