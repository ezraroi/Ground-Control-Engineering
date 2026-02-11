// apps/api/test/unit/view-layer/telemetry-signals.test.ts
// Unit tests for buildTelemetrySignals pure function

import { describe, it, expect, vi } from 'vitest';
import { buildTelemetrySignals } from '../../../src/view-layer/telemetry-signals.js';
import { createEvaluationSnapshot, createRulepackResult, createTruthCheckResult } from '../../helpers/factories.js';

describe('buildTelemetrySignals', () => {
  const noopResolver = () => undefined;
  const emptyNames: Record<string, string> = {};

  it('returns empty array when no context errors and no blocked checks', () => {
    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {},
      rulepackResults: [],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, emptyNames);

    expect(result).toEqual([]);
  });

  it('collects signal from COLLECTOR_FAILED context error', () => {
    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {
        git: { kind: 'COLLECTOR_FAILED', message: 'Repository access denied' },
      },
      rulepackResults: [],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, emptyNames);

    expect(result).toHaveLength(1);
    expect(result[0].signal).toBe('git');
    expect(result[0].label).toBe('Git Repository');
    expect(result[0].reason).toBe('Repository access denied');
  });

  it('ignores NOT_APPLICABLE context errors', () => {
    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {
        sonic: { kind: 'NOT_APPLICABLE', message: 'Service does not use Sonic' },
      },
      rulepackResults: [],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, emptyNames);

    expect(result).toEqual([]);
  });

  it('collects signal from blocked check even without context error', () => {
    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {},
      rulepackResults: [
        createRulepackResult({
          rulepackId: 'ai_readiness',
          checks: [
            createTruthCheckResult({
              ruleId: 'readme_exists',
              rulepackId: 'ai_readiness',
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
            }),
          ],
        }),
      ],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, emptyNames);

    expect(result).toHaveLength(1);
    expect(result[0].signal).toBe('git');
    expect(result[0].reason).toBeUndefined(); // No context error for reason
  });

  it('deduplicates signals from multiple sources', () => {
    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {
        git: { kind: 'COLLECTOR_FAILED', message: 'Access denied' },
      },
      rulepackResults: [
        createRulepackResult({
          rulepackId: 'rp1',
          checks: [
            createTruthCheckResult({
              ruleId: 'r1',
              rulepackId: 'rp1',
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
            }),
          ],
        }),
      ],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, emptyNames);

    expect(result).toHaveLength(1);
    expect(result[0].signal).toBe('git');
    expect(result[0].reason).toBe('Access denied');
  });

  it('resolves howToConnect from the first blocked check', () => {
    const resolver = vi.fn((rulepackId: string, ruleId: string) => {
      if (rulepackId === 'rp1' && ruleId === 'r1') {
        return 'Connect your Git repository via deploy keys';
      }
      return undefined;
    });

    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {
        git: { kind: 'COLLECTOR_FAILED', message: 'Access denied' },
      },
      rulepackResults: [
        createRulepackResult({
          rulepackId: 'rp1',
          checks: [
            createTruthCheckResult({
              ruleId: 'r1',
              rulepackId: 'rp1',
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
            }),
          ],
        }),
      ],
    });

    const result = buildTelemetrySignals(snapshot, resolver, emptyNames);

    expect(result[0].howToConnect).toBe('Connect your Git repository via deploy keys');
    expect(resolver).toHaveBeenCalledWith('rp1', 'r1');
  });

  it('collects blocked protocols with resolved names', () => {
    const rulepackNames = {
      ai_readiness: 'AI Development Readiness',
      testing: 'Testing Readiness',
    };

    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {
        git: { kind: 'COLLECTOR_FAILED', message: 'Denied' },
      },
      rulepackResults: [
        createRulepackResult({
          rulepackId: 'ai_readiness',
          checks: [
            createTruthCheckResult({
              rulepackId: 'ai_readiness',
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
            }),
          ],
        }),
        createRulepackResult({
          rulepackId: 'testing',
          checks: [
            createTruthCheckResult({
              rulepackId: 'testing',
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
            }),
          ],
        }),
      ],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, rulepackNames);

    expect(result[0].blockedProtocols).toHaveLength(2);
    expect(result[0].blockedProtocols).toEqual(
      expect.arrayContaining([
        { protocolId: 'ai_readiness', name: 'AI Development Readiness' },
        { protocolId: 'testing', name: 'Testing Readiness' },
      ]),
    );
  });

  it('falls back to rulepackId when name is not in rulepackNames', () => {
    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {
        git: { kind: 'COLLECTOR_FAILED', message: 'Denied' },
      },
      rulepackResults: [
        createRulepackResult({
          rulepackId: 'unknown_rp',
          checks: [
            createTruthCheckResult({
              rulepackId: 'unknown_rp',
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
            }),
          ],
        }),
      ],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, emptyNames);

    expect(result[0].blockedProtocols[0].name).toBe('unknown_rp');
  });

  it('handles multiple signals independently', () => {
    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {
        git: { kind: 'COLLECTOR_FAILED', message: 'Git error' },
        datadog: { kind: 'COLLECTOR_FAILED', message: 'API key invalid' },
      },
      rulepackResults: [
        createRulepackResult({
          rulepackId: 'rp1',
          checks: [
            createTruthCheckResult({
              ruleId: 'r1',
              rulepackId: 'rp1',
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'git',
            }),
          ],
        }),
        createRulepackResult({
          rulepackId: 'rp2',
          checks: [
            createTruthCheckResult({
              ruleId: 'r2',
              rulepackId: 'rp2',
              status: 'ERROR',
              errorKind: 'COLLECTOR_FAILED',
              blockingStatus: 'BLOCKED',
              missingContextKey: 'datadog',
            }),
          ],
        }),
      ],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, emptyNames);

    expect(result).toHaveLength(2);

    const gitSignal = result.find(s => s.signal === 'git');
    const ddSignal = result.find(s => s.signal === 'datadog');

    expect(gitSignal?.reason).toBe('Git error');
    expect(gitSignal?.label).toBe('Git Repository');
    expect(ddSignal?.reason).toBe('API key invalid');
    expect(ddSignal?.label).toBe('Datadog APM');
  });

  it('uses fallback label for unknown signal keys', () => {
    const snapshot = createEvaluationSnapshot('svc-1', {
      contextErrors: {
        custom_source: { kind: 'COLLECTOR_FAILED', message: 'Failed' },
      },
      rulepackResults: [],
    });

    const result = buildTelemetrySignals(snapshot, noopResolver, emptyNames);

    expect(result[0].label).toBe('Custom Source');
  });
});
