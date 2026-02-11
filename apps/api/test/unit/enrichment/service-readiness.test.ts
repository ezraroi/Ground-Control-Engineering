// apps/api/test/unit/enrichment/service-readiness.test.ts
// Tests for the pure service-level readiness derivation function

import { describe, it, expect } from 'vitest';
import { deriveServiceReadiness } from '../../../src/domain/readiness.js';

describe('deriveServiceReadiness', () => {
  it('all pillars FLIGHT_READY → FLIGHT_READY', () => {
    const result = deriveServiceReadiness({
      p1: 'FLIGHT_READY',
      p2: 'FLIGHT_READY',
      p3: 'FLIGHT_READY',
    });

    expect(result).toBe('FLIGHT_READY');
  });

  it('all pillars TELEMETRY_MISSING → TELEMETRY_MISSING', () => {
    const result = deriveServiceReadiness({
      p1: 'TELEMETRY_MISSING',
      p2: 'TELEMETRY_MISSING',
    });

    expect(result).toBe('TELEMETRY_MISSING');
  });

  it('mixed 3 FR + 1 TM → PRE_FLIGHT', () => {
    const result = deriveServiceReadiness({
      p1: 'FLIGHT_READY',
      p2: 'FLIGHT_READY',
      p3: 'FLIGHT_READY',
      p4: 'TELEMETRY_MISSING',
    });

    expect(result).toBe('PRE_FLIGHT');
  });

  it('mixed 2 FR + 1 PF + 1 TM → PRE_FLIGHT', () => {
    const result = deriveServiceReadiness({
      p1: 'FLIGHT_READY',
      p2: 'FLIGHT_READY',
      p3: 'PRE_FLIGHT',
      p4: 'TELEMETRY_MISSING',
    });

    expect(result).toBe('PRE_FLIGHT');
  });

  it('single pillar FLIGHT_READY → FLIGHT_READY', () => {
    const result = deriveServiceReadiness({
      p1: 'FLIGHT_READY',
    });

    expect(result).toBe('FLIGHT_READY');
  });

  it('single pillar PRE_FLIGHT → PRE_FLIGHT', () => {
    const result = deriveServiceReadiness({
      p1: 'PRE_FLIGHT',
    });

    expect(result).toBe('PRE_FLIGHT');
  });

  it('single pillar TELEMETRY_MISSING → TELEMETRY_MISSING', () => {
    const result = deriveServiceReadiness({
      p1: 'TELEMETRY_MISSING',
    });

    expect(result).toBe('TELEMETRY_MISSING');
  });

  it('empty pillar readiness → PRE_FLIGHT (edge case)', () => {
    const result = deriveServiceReadiness({});

    expect(result).toBe('PRE_FLIGHT');
  });

  it('all pillars PRE_FLIGHT → PRE_FLIGHT', () => {
    const result = deriveServiceReadiness({
      p1: 'PRE_FLIGHT',
      p2: 'PRE_FLIGHT',
      p3: 'PRE_FLIGHT',
    });

    expect(result).toBe('PRE_FLIGHT');
  });

  it('1 TM + rest PF → PRE_FLIGHT (not TM)', () => {
    const result = deriveServiceReadiness({
      p1: 'TELEMETRY_MISSING',
      p2: 'PRE_FLIGHT',
      p3: 'PRE_FLIGHT',
    });

    expect(result).toBe('PRE_FLIGHT');
  });

  it('1 FR + rest TM → PRE_FLIGHT (not TM, not FR)', () => {
    const result = deriveServiceReadiness({
      p1: 'FLIGHT_READY',
      p2: 'TELEMETRY_MISSING',
      p3: 'TELEMETRY_MISSING',
    });

    expect(result).toBe('PRE_FLIGHT');
  });
});
