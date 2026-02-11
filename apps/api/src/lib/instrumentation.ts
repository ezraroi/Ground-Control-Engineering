// apps/api/src/lib/instrumentation.ts
// OpenTelemetry SDK setup for metrics export to Datadog

import { MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { Resource } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

const METRICS_ENABLED = process.env.OTEL_METRICS_ENABLED !== 'false';

/**
 * Initialize OpenTelemetry metrics
 * 
 * Exports metrics to Datadog Agent via OTLP HTTP endpoint.
 * Disabled via OTEL_METRICS_ENABLED=false for local dev.
 */
function initMetrics(): MeterProvider {
  const resource = new Resource({
    [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME ?? 'ground-control-api',
    [ATTR_SERVICE_VERSION]: process.env.npm_package_version ?? '0.1.0',
  });

  const meterProvider = new MeterProvider({ resource });

  if (METRICS_ENABLED) {
    const exporter = new OTLPMetricExporter({
      url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? 'http://localhost:4318/v1/metrics',
    });

    const reader = new PeriodicExportingMetricReader({
      exporter,
      exportIntervalMillis: parseInt(process.env.OTEL_EXPORT_INTERVAL_MS ?? '60000', 10),
    });

    meterProvider.addMetricReader(reader);
  }

  return meterProvider;
}

// Initialize on module load
const meterProvider = initMetrics();

/**
 * Get the meter for Ground Control API metrics
 * Use this meter to create instruments (counters, histograms, gauges)
 */
export const meter = meterProvider.getMeter('ground-control-api');

/**
 * Gracefully shutdown metrics on process exit
 */
export async function shutdownMetrics(): Promise<void> {
  await meterProvider.shutdown();
}
