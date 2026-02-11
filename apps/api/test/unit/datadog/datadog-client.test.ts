// apps/api/test/unit/datadog/datadog-client.test.ts
// Unit tests for DatadogClient - query building and helpers

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  DatadogClient,
  DatadogApiError,
  escapeTagValue,
  nowTimestamp,
  hoursAgoTimestamp,
  timestampToDate,
} from '../../../src/engine/collectors/datadog/datadog-client.js';
import type {
  DatadogClientConfig,
  K8sMetricScope,
} from '../../../src/engine/collectors/datadog/types.js';

// ============================================================
// Test Helpers
// ============================================================

function createTestConfig(overrides: Partial<DatadogClientConfig> = {}): DatadogClientConfig {
  return {
    apiKey: 'test-api-key',
    appKey: 'test-app-key',
    site: 'datadoghq.eu',
    timeout: 5000,
    ...overrides,
  };
}

function createTestScope(overrides: Partial<K8sMetricScope> = {}): K8sMetricScope {
  return {
    cluster: 'prod-cluster',
    namespace: 'my-namespace',
    workload: 'my-service',
    container: 'main',
    ...overrides,
  };
}

// ============================================================
// Query Building Tests (Pure Functions)
// ============================================================

describe('DatadogClient.buildScopedQuery', () => {
  let client: DatadogClient;

  beforeEach(() => {
    client = new DatadogClient(createTestConfig());
  });

  it('builds basic scoped query with all filters', () => {
    const scope = createTestScope();
    const query = client.buildScopedQuery('kubernetes.containers.restarts', scope);

    // Note: namespace is intentionally excluded - not reliably available on all Datadog K8s metrics
    expect(query).toBe(
      'sum:kubernetes.containers.restarts{kube_cluster_name:prod-cluster,kube_deployment:my-service,kube_container_name:main}'
    );
  });

  it('builds query without container filter when not specified', () => {
    const scope = createTestScope({ container: undefined });
    const query = client.buildScopedQuery('kubernetes.containers.restarts', scope);

    expect(query).not.toContain('kube_container_name');
    expect(query).toContain('kube_cluster_name:prod-cluster');
    // Note: namespace is intentionally excluded - not reliably available on all Datadog K8s metrics
    expect(query).not.toContain('kube_namespace');
    expect(query).toContain('kube_deployment:my-service');
  });

  it('supports different aggregation functions', () => {
    const scope = createTestScope();

    const sumQuery = client.buildScopedQuery('metric', scope, 'sum');
    const maxQuery = client.buildScopedQuery('metric', scope, 'max');
    const avgQuery = client.buildScopedQuery('metric', scope, 'avg');
    const countQuery = client.buildScopedQuery('metric', scope, 'count');

    expect(sumQuery).toMatch(/^sum:metric/);
    expect(maxQuery).toMatch(/^max:metric/);
    expect(avgQuery).toMatch(/^avg:metric/);
    expect(countQuery).toMatch(/^count:metric/);
  });

  it('supports group by clause', () => {
    const scope = createTestScope();
    const query = client.buildScopedQuery('metric', scope, 'sum', ['pod_name']);

    expect(query).toContain('by {pod_name}');
  });

  it('supports multiple group by tags', () => {
    const scope = createTestScope();
    const query = client.buildScopedQuery('metric', scope, 'sum', ['pod_name', 'kube_container_name']);

    expect(query).toContain('by {pod_name,kube_container_name}');
  });

  it('handles empty group by array', () => {
    const scope = createTestScope();
    const query = client.buildScopedQuery('metric', scope, 'sum', []);

    expect(query).not.toContain('by {');
  });
});

describe('DatadogClient.buildDiffQuery', () => {
  let client: DatadogClient;

  beforeEach(() => {
    client = new DatadogClient(createTestConfig());
  });

  it('builds diff query for counter metrics', () => {
    const scope = createTestScope();
    const query = client.buildDiffQuery('kubernetes.containers.restarts', scope);

    expect(query).toContain('.as_count()');
    expect(query).toContain('sum:kubernetes.containers.restarts');
  });

  it('supports group by for diff queries', () => {
    const scope = createTestScope();
    const query = client.buildDiffQuery('kubernetes.containers.restarts', scope, ['pod_name']);

    expect(query).toContain('by {pod_name}');
  });
});

describe('DatadogClient.buildFilteredQuery', () => {
  let client: DatadogClient;

  beforeEach(() => {
    client = new DatadogClient(createTestConfig());
  });

  it('builds query with additional filters', () => {
    const scope = createTestScope();
    const query = client.buildFilteredQuery(
      'kubernetes_state.container.terminated',
      scope,
      { reason: 'OOMKilled' }
    );

    expect(query).toContain('reason:OOMKilled');
    expect(query).toContain('kube_cluster_name:prod-cluster');
  });

  it('supports multiple additional filters', () => {
    const scope = createTestScope();
    const query = client.buildFilteredQuery(
      'kubernetes_state.container.waiting',
      scope,
      { reason: 'CrashLoopBackOff', status: 'waiting' },
      'count'
    );

    expect(query).toContain('reason:CrashLoopBackOff');
    expect(query).toContain('status:waiting');
    expect(query).toMatch(/^count:/);
  });
});

// ============================================================
// Helper Function Tests
// ============================================================

describe('escapeTagValue', () => {
  it('returns simple values unchanged', () => {
    expect(escapeTagValue('my-service')).toBe('my-service');
    expect(escapeTagValue('prod_cluster')).toBe('prod_cluster');
    expect(escapeTagValue('namespace123')).toBe('namespace123');
  });

  it('escapes values with commas', () => {
    expect(escapeTagValue('value,with,commas')).toBe('"value,with,commas"');
  });

  it('escapes values with curly braces', () => {
    expect(escapeTagValue('value{with}braces')).toBe('"value{with}braces"');
  });

  it('escapes quotes within values', () => {
    expect(escapeTagValue('value"with"quotes')).toBe('value"with"quotes');
    // Values with quotes AND special chars get both treatments
    expect(escapeTagValue('value"with,quotes')).toBe('"value\\"with,quotes"');
  });
});

describe('timestamp helpers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('nowTimestamp returns current time in seconds', () => {
    const now = nowTimestamp();
    expect(now).toBe(Math.floor(new Date('2024-01-15T12:00:00Z').getTime() / 1000));
  });

  it('hoursAgoTimestamp returns correct offset', () => {
    const now = nowTimestamp();
    const twentyFourHoursAgo = hoursAgoTimestamp(24);

    expect(now - twentyFourHoursAgo).toBe(24 * 60 * 60);
  });

  it('timestampToDate converts correctly', () => {
    const timestamp = 1705320000; // 2024-01-15T12:00:00Z
    const date = timestampToDate(timestamp);

    expect(date.toISOString()).toBe('2024-01-15T12:00:00.000Z');
  });
});

// ============================================================
// API Call Tests (Mocked)
// ============================================================

describe('DatadogClient.queryTimeSeries', () => {
  let client: DatadogClient;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    client = new DatadogClient(createTestConfig());
    fetchMock = vi.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('makes request with correct headers', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'ok', series: [] }),
    });

    await client.queryTimeSeries({
      query: 'sum:metric{*}',
      from: 1000,
      to: 2000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];

    expect(url).toContain('https://api.datadoghq.eu/api/v1/query');
    // URLSearchParams encodes : as %3A and { as %7B, but * may not be encoded
    expect(url).toContain('query=');
    expect(url).toContain('sum');
    expect(url).toContain('metric');
    expect(url).toContain('from=1000');
    expect(url).toContain('to=2000');
    expect(options.headers['DD-API-KEY']).toBe('test-api-key');
    expect(options.headers['DD-APPLICATION-KEY']).toBe('test-app-key');
  });

  it('normalizes successful response', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        status: 'ok',
        series: [
          {
            metric: 'kubernetes.containers.restarts',
            tag_set: ['pod_name:my-pod'],
            pointlist: [[1705320000000, 5]],
            display_name: 'restarts',
            scope: 'pod_name:my-pod',
          },
        ],
      }),
    });

    const result = await client.queryTimeSeries({
      query: 'sum:metric{*}',
      from: 1000,
      to: 2000,
    });

    expect(result.status).toBe('ok');
    expect(result.series).toHaveLength(1);
    expect(result.series[0].metric).toBe('kubernetes.containers.restarts');
    expect(result.series[0].tagSet).toEqual(['pod_name:my-pod']);
    expect(result.series[0].pointlist).toEqual([[1705320000000, 5]]);
  });

  it('throws DatadogApiError on HTTP error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      text: () => Promise.resolve('Forbidden'),
    });

    await expect(
      client.queryTimeSeries({ query: 'sum:metric{*}', from: 1000, to: 2000 })
    ).rejects.toThrow(DatadogApiError);

    await expect(
      client.queryTimeSeries({ query: 'sum:metric{*}', from: 1000, to: 2000 })
    ).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('throws DatadogApiError on network error', async () => {
    fetchMock.mockRejectedValue(new Error('Network error'));

    await expect(
      client.queryTimeSeries({ query: 'sum:metric{*}', from: 1000, to: 2000 })
    ).rejects.toThrow(DatadogApiError);
  });

  it('throws DatadogApiError on abort/timeout', async () => {
    // Simulate AbortError which happens on timeout
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';

    fetchMock.mockRejectedValue(abortError);

    await expect(
      client.queryTimeSeries({ query: 'sum:metric{*}', from: 1000, to: 2000 })
    ).rejects.toThrow('timeout');
  });

  it('uses correct site in URL', async () => {
    const usClient = new DatadogClient(createTestConfig({ site: 'datadoghq.com' }));

    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'ok', series: [] }),
    });

    await usClient.queryTimeSeries({
      query: 'sum:metric{*}',
      from: 1000,
      to: 2000,
    });

    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain('https://api.datadoghq.com');
  });
});

// ============================================================
// Edge Cases
// ============================================================

describe('Edge cases', () => {
  it('handles empty series response', async () => {
    const client = new DatadogClient(createTestConfig());
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'ok', series: [] }),
    });
    global.fetch = fetchMock;

    const result = await client.queryTimeSeries({
      query: 'sum:metric{*}',
      from: 1000,
      to: 2000,
    });

    expect(result.series).toEqual([]);
  });

  it('handles null values in pointlist', async () => {
    const client = new DatadogClient(createTestConfig());
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        status: 'ok',
        series: [{
          metric: 'test',
          tag_set: [],
          pointlist: [[1000, null], [2000, 5], [3000, null]],
        }],
      }),
    });
    global.fetch = fetchMock;

    const result = await client.queryTimeSeries({
      query: 'sum:metric{*}',
      from: 1000,
      to: 2000,
    });

    expect(result.series[0].pointlist).toContainEqual([1000, null]);
    expect(result.series[0].pointlist).toContainEqual([2000, 5]);
  });

  it('handles workload names with special characters', () => {
    const client = new DatadogClient(createTestConfig());
    const scope = createTestScope({ workload: 'service-name-v2.1' });

    const query = client.buildScopedQuery('metric', scope);

    expect(query).toContain('kube_deployment:service-name-v2.1');
  });

  it('excludes namespace from query (not reliably available on all metrics)', () => {
    const client = new DatadogClient(createTestConfig());
    const scope = createTestScope({ namespace: 'my-app-123' });

    const query = client.buildScopedQuery('metric', scope);

    // Namespace is intentionally excluded - not reliably available on all Datadog K8s metrics
    expect(query).not.toContain('kube_namespace');
    // But cluster and workload should still be present
    expect(query).toContain('kube_cluster_name:prod-cluster');
    expect(query).toContain('kube_deployment:my-service');
  });
});
