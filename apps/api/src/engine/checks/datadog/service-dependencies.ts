// apps/api/src/engine/checks/datadog/service-dependencies.ts
// Service dependencies check - outputs raw dependency count for LADDER badge
//
// TRUTH vs MEANING: This check measures dependency count.
// Enricher applies threshold to determine tier.
import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import type { DatadogData } from '../../collectors/datadog/types.js';
import { createLogger } from '../../../lib/logger.js';

const logger = createLogger('service-dependencies-check');

/** Context key for Datadog data */
const DATADOG_CONTEXT_KEY = 'datadog';

/**
 * Parameters for service dependencies check
 */
const ServiceDependenciesParamsSchema = z.object({}).strict();

type ServiceDependenciesParams = z.output<typeof ServiceDependenciesParamsSchema>;

/**
 * ServiceDependenciesCheck - measures dependency count for LADDER badge
 *
 * Returns: { value (outboundCount), calls[], calledBy[], ... }
 * Tier mapping happens in LadderEvaluator using badge.thresholds from the rulepack.
 */
export const ServiceDependenciesCheck: DefinedCheck<ServiceDependenciesParams> = {
  id: 'datadog_service_dependencies',
  name: 'Service Dependencies Check',
  windowType: 'STATIC', // Structural/architectural — dependency count is stable, not volatile
  schema: ServiceDependenciesParamsSchema,

  run(context: EvaluationContext, _params: ServiceDependenciesParams): MeasurementResult {
    // Get Datadog data from context
    const datadogData = context.get<DatadogData>(DATADOG_CONTEXT_KEY);

    if (!datadogData) {
      const ctxError = context._errors[DATADOG_CONTEXT_KEY];
      
      logger.debug(
        { serviceId: context.service.id, error: ctxError },
        'Datadog context not available'
      );

      return {
        observedValue: null,
        displayValue: 'N/A',
        error: {
          kind: ctxError?.kind ?? 'COLLECTOR_FAILED',
          message: ctxError?.message ?? 'Datadog telemetry not available',
          missingContextKey: DATADOG_CONTEXT_KEY,
        },
      };
    }

    // Check if dependencies data is available
    if (!datadogData.dependencies) {
      logger.debug(
        { serviceId: context.service.id },
        'Service dependencies data not available'
      );

      return {
        observedValue: null,
        displayValue: 'N/A',
        error: {
          kind: 'NOT_APPLICABLE',
          message: 'Service dependencies not available (projectName annotation may be missing)',
          missingContextKey: DATADOG_CONTEXT_KEY,
        },
      };
    }

    const { calls, calledBy, serviceName, env } = datadogData.dependencies;
    const outboundCount = calls.length;
    const inboundCount = calledBy.length;

    // Build observed value
    const observedValue = {
      value: outboundCount,
      outboundCount,
      inboundCount,
      calls,
      calledBy,
      env,
      serviceName,
    };

    logger.info(
      {
        serviceId: context.service.id,
        value: outboundCount,
        outboundCount,
        inboundCount,
        serviceName,
      },
      'Service dependencies check completed'
    );

    const displayValue = `${outboundCount} ${outboundCount === 1 ? 'dep' : 'deps'}`;

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(datadogData, serviceName, env, calls, calledBy, outboundCount, inboundCount);

    // Return measurement - Enricher determines tier
    return {
      observedValue,
      displayValue,
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for service dependencies check
 * 
 * Provides debug context for verification:
 * - Time window (from collector)
 * - Datadog APM API query details (service name, env, endpoint)
 * - Full dependency lists
 * - Counts summary
 * - HTTP context from upstream API calls
 */
function buildEvidence(
  datadogData: DatadogData,
  serviceName: string,
  env: string,
  calls: string[],
  calledBy: string[],
  outboundCount: number,
  inboundCount: number,
): CheckEvidence {
  // APM Service Map API endpoint (for reference)
  const apiEndpoint = `/api/v1/service_dependencies?service=${encodeURIComponent(serviceName)}&env=${encodeURIComponent(env)}`;
  
  return {
    version: 'v1',
    links: [],
    raw: {
      window: {
        type: 'time',
        from: datadogData.windowStart,
        to: datadogData.windowEnd,
      },
      datadog: {
        api: 'APM Service Map',
        endpoint: apiEndpoint,
        params: {
          service: serviceName,
          env,
        },
      },
      dependencies: {
        calls,
        calledBy,
      },
      counts: {
        outbound: outboundCount,
        inbound: inboundCount,
      },
      // HTTP context from upstream Datadog API calls (for debugging)
      ...(datadogData._httpContext && { http: datadogData._httpContext }),
    },
  };
}
