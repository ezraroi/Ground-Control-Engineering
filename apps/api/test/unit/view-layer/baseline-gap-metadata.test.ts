// apps/api/test/unit/view-layer/baseline-gap-metadata.test.ts
// Unit tests for baseline gap metadata extraction with fallback logic
// Tests pure function behavior: FAIL → BLOCKED → rulepack rationale fallback

import { describe, it, expect } from 'vitest';
import {
  extractBaselineGapMetadata,
  type CheckWithBlockingStatus,
  type RulepackMetadataConfig,
} from '../../../src/view-layer/baseline-gap-helpers.js';

describe('extractBaselineGapMetadata', () => {
  describe('check priority', () => {
    it('returns FAIL check metadata when FAIL check exists', () => {
      const checks: CheckWithBlockingStatus[] = [
        {
          ruleId: 'blocked_check',
          status: 'ERROR',
          blockingStatus: 'BLOCKED',
          implication: 'Blocked implication',
          impact: 'LOW',
          effort: 'SMALL',
        },
        {
          ruleId: 'failing_check',
          status: 'NOT_MET',
          blockingStatus: 'EVALUABLE',
          implication: 'Failing implication',
          remediation: 'Fix the issue',
          impact: 'HIGH',
          effort: 'MODERATE',
          tags: ['tag1', 'tag2'],
        },
      ];

      const result = extractBaselineGapMetadata(checks);

      expect(result.ruleId).toBe('failing_check');
      expect(result.implication).toBe('Failing implication');
      expect(result.remediation).toBe('Fix the issue');
      expect(result.impact).toBe('HIGH');
      expect(result.effort).toBe('MODERATE');
      expect(result.tags).toEqual(['tag1', 'tag2']);
    });

    it('falls back to BLOCKED check when no FAIL check exists', () => {
      const checks: CheckWithBlockingStatus[] = [
        {
          ruleId: 'blocked_check',
          status: 'ERROR',
          blockingStatus: 'BLOCKED',
          implication: 'Git context missing',
          remediation: 'Connect git',
          impact: 'MEDIUM',
          effort: 'MODERATE',
          tags: ['ci', 'git'],
        },
        {
          ruleId: 'passing_check',
          status: 'PASS',
          blockingStatus: 'EVALUABLE',
        },
      ];

      const result = extractBaselineGapMetadata(checks);

      expect(result.ruleId).toBe('blocked_check');
      expect(result.implication).toBe('Git context missing');
      expect(result.remediation).toBe('Connect git');
      expect(result.impact).toBe('MEDIUM');
      expect(result.effort).toBe('MODERATE');
      expect(result.tags).toEqual(['ci', 'git']);
    });
  });

  describe('rulepack rationale fallback', () => {
    it('falls back to rulepack rationale when check has no implication', () => {
      const checks: CheckWithBlockingStatus[] = [
        {
          ruleId: 'check_without_implication',
          status: 'NOT_MET',
          blockingStatus: 'EVALUABLE',
          // No implication
          impact: 'HIGH',
          effort: 'SIGNIFICANT',
        },
      ];
      const rulepackConfig: RulepackMetadataConfig = {
        rationale: 'CI integration ensures consistent test execution',
      };

      const result = extractBaselineGapMetadata(checks, rulepackConfig);

      expect(result.ruleId).toBe('check_without_implication');
      expect(result.implication).toBe('CI integration ensures consistent test execution');
      expect(result.impact).toBe('HIGH');
      expect(result.effort).toBe('SIGNIFICANT');
    });

    it('prefers check implication over rulepack rationale', () => {
      const checks: CheckWithBlockingStatus[] = [
        {
          ruleId: 'check_with_implication',
          status: 'NOT_MET',
          blockingStatus: 'EVALUABLE',
          implication: 'Check-specific implication',
        },
      ];
      const rulepackConfig: RulepackMetadataConfig = {
        rationale: 'Rulepack rationale',
      };

      const result = extractBaselineGapMetadata(checks, rulepackConfig);

      expect(result.implication).toBe('Check-specific implication');
    });
  });

  describe('default values', () => {
    it('returns undefined impact/effort when no checks exist', () => {
      const result = extractBaselineGapMetadata(undefined);

      expect(result.ruleId).toBeUndefined();
      expect(result.implication).toBeUndefined();
      expect(result.remediation).toBeUndefined();
      expect(result.impact).toBeUndefined();
      expect(result.effort).toBeUndefined();
      expect(result.tags).toBeUndefined();
    });

    it('returns undefined impact/effort when checks array is empty', () => {
      const result = extractBaselineGapMetadata([]);

      expect(result.ruleId).toBeUndefined();
      expect(result.impact).toBeUndefined();
      expect(result.effort).toBeUndefined();
    });

    it('returns undefined impact/effort when check has no impact/effort', () => {
      const checks: CheckWithBlockingStatus[] = [
        {
          ruleId: 'minimal_check',
          status: 'NOT_MET',
          blockingStatus: 'EVALUABLE',
          // No impact or effort
        },
      ];

      const result = extractBaselineGapMetadata(checks);

      expect(result.ruleId).toBe('minimal_check');
      expect(result.impact).toBeUndefined();
      expect(result.effort).toBeUndefined();
    });
  });

  describe('real-world scenarios', () => {
    it('handles testing_readiness scenario: all checks BLOCKED, uses rulepack rationale', () => {
      // This simulates the testing_readiness rulepack when git context is missing
      const checks: CheckWithBlockingStatus[] = [
        {
          ruleId: 'sonic_pipeline_enabled',
          status: 'ERROR',
          blockingStatus: 'BLOCKED',
          implication: 'Core Sonic pipeline include is missing',
          remediation: 'Add the Sonic pipeline include to your `.gitlab-ci.yml`',
          impact: 'MEDIUM',
          effort: 'SMALL',
          tags: ['sonic', 'ci'],
        },
        {
          ruleId: 'sanity_pipeline_enabled',
          status: 'ERROR',
          blockingStatus: 'BLOCKED',
          implication: 'Sanity include is missing',
        },
      ];
      const rulepackConfig: RulepackMetadataConfig = {
        rationale: 'CI integration makes test execution consistent and reviewable on every change',
      };

      const result = extractBaselineGapMetadata(checks, rulepackConfig);

      // Should pick first BLOCKED check since no FAIL exists
      expect(result.ruleId).toBe('sonic_pipeline_enabled');
      expect(result.implication).toBe('Core Sonic pipeline include is missing');
      expect(result.impact).toBe('MEDIUM');
      expect(result.effort).toBe('SMALL');
      expect(result.tags).toEqual(['sonic', 'ci']);
    });

    it('handles scenario where BLOCKED check has no implication but rulepack does', () => {
      const checks: CheckWithBlockingStatus[] = [
        {
          ruleId: 'blocked_no_implication',
          status: 'ERROR',
          blockingStatus: 'BLOCKED',
          // No implication on the check
        },
      ];
      const rulepackConfig: RulepackMetadataConfig = {
        rationale: 'Fallback rationale from rulepack',
      };

      const result = extractBaselineGapMetadata(checks, rulepackConfig);

      expect(result.ruleId).toBe('blocked_no_implication');
      expect(result.implication).toBe('Fallback rationale from rulepack');
    });
  });
});
