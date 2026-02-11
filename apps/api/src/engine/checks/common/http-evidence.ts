// apps/api/src/engine/checks/common/http-evidence.ts
// Helper for building HTTP context evidence in check results

/**
 * HTTP evidence context for debugging upstream API calls
 * 
 * This is included in CheckEvidence.raw.http for checks that make HTTP calls
 * to external systems (Datadog, GitLab, K8s Dashboard, etc.)
 * 
 * Guidelines:
 * - statusCode is required (the HTTP response status)
 * - statusText is optional (HTTP reason phrase)
 * - url should be redacted if it contains sensitive data
 */
export interface HttpEvidenceContext {
  /** HTTP status code (200, 404, 503, etc.) */
  statusCode: number;
  /** Optional HTTP reason phrase */
  statusText?: string;
  /** Optional endpoint URL (redact sensitive parts) */
  url?: string;
}

/**
 * Aggregated HTTP context from multiple API calls
 * Used by collectors that make multiple HTTP requests
 */
export interface AggregatedHttpEvidenceContext {
  /** Individual call contexts with labels */
  calls: Array<{ label: string } & HttpEvidenceContext>;
  /** Overall success (all calls returned 2xx) */
  allSuccessful: boolean;
}

/**
 * Build HTTP evidence object for inclusion in CheckEvidence.raw
 * 
 * Usage:
 * ```typescript
 * const evidence: CheckEvidence = {
 *   version: 'v1',
 *   raw: {
 *     ...otherContext,
 *     ...buildHttpEvidence({ statusCode: 200 })
 *   }
 * };
 * ```
 * 
 * @param ctx - HTTP context with status code and optional metadata
 * @returns Object with `http` key containing the context
 */
export function buildHttpEvidence(ctx: HttpEvidenceContext): { http: HttpEvidenceContext } {
  return { http: ctx };
}

/**
 * Aggregate multiple HTTP calls into a single evidence object
 * Useful when a collector makes multiple API calls
 * 
 * @param calls - Array of HTTP contexts with labels
 * @returns Object with `http` key containing labeled calls
 */
export function buildMultiHttpEvidence(
  calls: Array<{ label: string; context: HttpEvidenceContext }>
): { http: { calls: Array<{ label: string } & HttpEvidenceContext> } } {
  return {
    http: {
      calls: calls.map(({ label, context }) => ({ label, ...context })),
    },
  };
}
