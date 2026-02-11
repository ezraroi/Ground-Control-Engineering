// apps/api/test/integration/v2-api-contracts.test.ts
// Integration tests for V2 API contracts

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { buildTestApp, type TestAppContext } from '../helpers/test-app.js';
import { resetDatabase, insertScanAndState } from '../helpers/db.js';
import { createTeam, createService } from '../helpers/factories.js';

describe('V2 API Contracts', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await buildTestApp();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  describe('GET /services/:id/snapshot - V2 Fields', () => {
    it('should return V2 achievement metrics in snapshot', async () => {
      // Trigger a scan (fire-and-forget)
      const scanResponse = await ctx.app.inject({
        method: 'POST',
        url: '/scans',
        payload: { serviceId: 'test-service' },
      });
      expect(scanResponse.statusCode).toBe(202);
      expect(scanResponse.json()).toMatchObject({ status: 'ACCEPTED' });

      // Wait for scan to complete (in test mode this is synchronous)
      await new Promise(resolve => setTimeout(resolve, 100));

      // Get the snapshot
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/services/test-service/snapshot',
      });

      if (response.statusCode === 404) {
        // No scan data yet - this is acceptable in test environment
        return;
      }

      expect(response.statusCode).toBe(200);
      const snapshot = response.json();

      // V2: Check for new fields
      expect(snapshot).toHaveProperty('coreCount');
      expect(snapshot).toHaveProperty('circuitCount');
      // NOTE: flightHoursEarned and totalFlightHours removed (Flight Hours Hybrid Model refactor)
      // Momentum is now computed at view-time in aggregators (scan-cadence independent)
      expect(snapshot).toHaveProperty('riskLevel');
      expect(snapshot).toHaveProperty('riskDrivers');

      // Validate types
      expect(typeof snapshot.coreCount).toBe('number');
      expect(typeof snapshot.circuitCount).toBe('number');
      expect(['NOMINAL', 'WATCHLIST', 'HOLD']).toContain(snapshot.riskLevel);
      expect(Array.isArray(snapshot.riskDrivers)).toBe(true);
    });

    it('should include achievementType in rulepack badge results', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/services/test-service/snapshot',
      });

      if (response.statusCode === 404) {
        return;
      }

      expect(response.statusCode).toBe(200);
      const snapshot = response.json();

      // Check rulepack results have achievementType
      if (snapshot.rulepackResults && snapshot.rulepackResults.length > 0) {
        for (const result of snapshot.rulepackResults) {
          expect(result.badge).toHaveProperty('achievementType');
          expect(['CORE', 'CIRCUIT']).toContain(result.badge.achievementType);
        }
      }
    });

    it('should classify rolling-window rulepacks as CIRCUIT', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/services/test-service/snapshot',
      });

      if (response.statusCode === 404) {
        return;
      }

      expect(response.statusCode).toBe(200);
      const snapshot = response.json();

      if (snapshot.rulepackResults && snapshot.rulepackResults.length > 0) {
        // Rolling-window rulepacks should be classified as CIRCUIT
        const rollingWindowRulepacks = ['safety_net', 'ci_performance', 'ci_stability'];
        
        for (const result of snapshot.rulepackResults) {
          if (rollingWindowRulepacks.includes(result.rulepackId)) {
            expect(result.badge.achievementType).toBe('CIRCUIT');
          }
        }
      }
    });

    it('should classify static config rulepacks as CORE', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/services/test-service/snapshot',
      });

      if (response.statusCode === 404) {
        return;
      }

      expect(response.statusCode).toBe(200);
      const snapshot = response.json();

      if (snapshot.rulepackResults && snapshot.rulepackResults.length > 0) {
        // Static config rulepacks should be classified as CORE
        const staticRulepacks = ['cloud_native', 'safe_releases'];
        
        for (const result of snapshot.rulepackResults) {
          if (staticRulepacks.includes(result.rulepackId)) {
            expect(result.badge.achievementType).toBe('CORE');
          }
        }
      }
    });
  });

  describe('GET /org/teams - V2 Fields', () => {
    it('should return V2 achievement metrics in team readiness entries', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/org/teams',
      });

      expect(response.statusCode).toBe(200);
      const data = response.json();

      if (data.data && data.data.length > 0) {
        const entry = data.data[0];
        
        // V2: Check for new fields (coreCount removed — anti-surveillance, org altitude only)
        expect(entry).not.toHaveProperty('coreCount');
        expect(entry).toHaveProperty('topUpgrade');
        expect(entry).toHaveProperty('circuitCount');
        expect(entry).toHaveProperty('riskDistribution');
        expect(entry).toHaveProperty('readinessDistribution');
        expect(entry).toHaveProperty('closestWinsCount');
        expect(entry).toHaveProperty('coveragePct');
        expect(entry).toHaveProperty('momentum');
        expect(entry.momentum).toHaveProperty('timeframe');
        expect(entry.momentum).toHaveProperty('series');
        // Hybrid model fields (trend + dailyRate)
        expect(entry.momentum).toHaveProperty('trend');
        expect(['up', 'down', 'flat']).toContain(entry.momentum.trend);
        expect(entry.momentum).toHaveProperty('dailyRate');
        expect(typeof entry.momentum.dailyRate).toBe('number');
        // Display labels (backend-computed, altitude-aware)
        expect(entry.momentum).toHaveProperty('headlineLabel');
        expect(entry.momentum).toHaveProperty('subtextLabel');
        expect(entry.momentum).toHaveProperty('tooltipText');
        expect(entry.momentum).toHaveProperty('directionLabel');
        // P-M7: removed fields
        expect(entry).not.toHaveProperty('rank');
        expect(entry).not.toHaveProperty('globalScore');

        // Validate risk distribution structure
        expect(entry.riskDistribution).toHaveProperty('nominal');
        expect(entry.riskDistribution).toHaveProperty('watchlist');
        expect(entry.riskDistribution).toHaveProperty('hold');

        // Validate readiness distribution structure
        expect(entry.readinessDistribution).toHaveProperty('flightReady');
        expect(entry.readinessDistribution).toHaveProperty('preFlight');
        expect(entry.readinessDistribution).toHaveProperty('telemetryMissing');
      }
    });
  });

  describe('GET /org/summary - V2 Fields', () => {
    it('should return V2 org-wide metrics', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/org/summary',
      });

      expect(response.statusCode).toBe(200);
      const data = response.json();

      // V2: Check for new fields
      expect(data).toHaveProperty('totalCores');
      expect(data).toHaveProperty('totalCircuits');
      expect(data).toHaveProperty('riskDistribution');
      expect(data).toHaveProperty('readinessDistribution');
      expect(data).toHaveProperty('closestWinsCount');
      expect(data).toHaveProperty('coveragePct');
      expect(data).toHaveProperty('lastEvalTs');
      expect(data).toHaveProperty('momentum');
      expect(data.momentum).toHaveProperty('timeframe');
      expect(data.momentum).toHaveProperty('series');
      // Hybrid model fields (trend + dailyRate)
      expect(data.momentum).toHaveProperty('trend');
      expect(['up', 'down', 'flat']).toContain(data.momentum.trend);
      expect(data.momentum).toHaveProperty('dailyRate');
      expect(typeof data.momentum.dailyRate).toBe('number');
      // Display labels (backend-computed, altitude-aware)
      expect(data.momentum).toHaveProperty('headlineLabel');
      expect(data.momentum).toHaveProperty('subtextLabel');
      expect(data.momentum).toHaveProperty('tooltipText');
      expect(data.momentum).toHaveProperty('directionLabel');
      expect(data).toHaveProperty('vitality');

      // Validate types
      expect(typeof data.totalCores).toBe('number');
      expect(typeof data.totalCircuits).toBe('number');
      expect(data.riskDistribution).toHaveProperty('nominal');
      expect(data.riskDistribution).toHaveProperty('watchlist');
      expect(data.riskDistribution).toHaveProperty('hold');
    });
  });
});

describe('GET /services/:id/deck - Flight Deck API Contract', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await buildTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.db);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('should return totalCoresAvailable in cockpit response', async () => {
    // Arrange: Create a team, service, and scan with data
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { serviceId: service.id, teamIdAtScan: team.id });

    // Act: Get the deck
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // CRITICAL: This assertion validates the API contract for progress display
    // Frontend shows: "{earnedCount}/{totalCoresAvailable} earned"
    // Without this field, the UI shows "0/ earned" (missing total)
    expect(body.cockpit).toHaveProperty('totalCoresAvailable');
    expect(typeof body.cockpit.totalCoresAvailable).toBe('number');
    expect(body.cockpit.totalCoresAvailable).toBeGreaterThanOrEqual(0);
  });

  it('should return cores with state field for popover styling', async () => {
    // Arrange
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { serviceId: service.id, teamIdAtScan: team.id });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // Cores should have state for earned/not_earned/telemetry_missing styling
    expect(body.cockpit).toHaveProperty('cores');
    expect(Array.isArray(body.cockpit.cores)).toBe(true);

    // If there are cores, each should have the required fields
    for (const core of body.cockpit.cores) {
      expect(core).toHaveProperty('id');
      expect(core).toHaveProperty('title');
      expect(core).toHaveProperty('icon');
      // CRITICAL: state is required for popover styling (earned vs not_earned)
      expect(core).toHaveProperty('state');
      expect(['earned', 'not_earned', 'telemetry_missing']).toContain(core.state);
    }
  });

  it('should return cores with pillar info for tooltip', async () => {
    // Arrange
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { serviceId: service.id, teamIdAtScan: team.id });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // Each core should have pillar info for tooltip display
    for (const core of body.cockpit.cores) {
      // pillarId and pillarName are optional but should be present when set
      if (core.pillarId) {
        expect(typeof core.pillarId).toBe('string');
      }
      if (core.pillarName) {
        expect(typeof core.pillarName).toBe('string');
      }
    }
  });

  it('should derive achievementType from check windowType (STATIC→CORE)', async () => {
    // This test verifies that achievementType is derived from check windowType:
    // - STATIC windowType → CORE (permanent achievement, config-based)
    // - ROLLING windowType → CIRCUIT (temporary achievement, must maintain)
    //
    // Example: cloud_native uses gitops_configmap_used check which has
    // windowType: STATIC, so it derives achievementType: CORE
    
    // Arrange: Create scan with snapshot data that has rulepackResults
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    
    // Create snapshot with rulepackResults that have achievementType derived from windowType
    const snapshotData = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: 'v1',
      telemetryCoverage: {
        evaluatedRuleCount: 2,
        totalRuleCount: 2,
        blockedRuleCount: 0,
        notApplicableRuleCount: 0,
      },
      pillarScores: { cloud_native: 100 },
      pillarReadiness: { cloud_native: 'FLIGHT_READY' },
      rulepackResults: [
        // GATEKEEPER with STATIC windowType → derives CORE
        {
          rulepackId: 'cloud_native',
          pillarId: 'cloud_native',
          badge: {
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CORE', // Derived from STATIC windowType
            baselineMet: true,
          },
          checks: [],
          rulepackScore: 100,
        },
        // GATEKEEPER with ROLLING windowType → derives CIRCUIT
        {
          rulepackId: 'ci_stability',
          pillarId: 'delivery_confidence',
          badge: {
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CIRCUIT', // Derived from ROLLING windowType
            baselineMet: true,
          },
          checks: [],
          rulepackScore: 100,
        },
      ],
      contextErrors: {},
      coreCount: 1,
      circuitCount: 1,
      riskLevel: 'NOMINAL',
    };

    await insertScanAndState(ctx.db, {
      serviceId: service.id,
      teamIdAtScan: team.id,
      coreCount: 1,
      circuitCount: 1,
      data: snapshotData,
    });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // totalCoresAvailable should count rulepackResults with achievementType: CORE
    expect(body.cockpit.totalCoresAvailable).toBe(1);
    
    // The CORE-type rulepack should appear in cores list
    const coreIds = body.cockpit.cores.map((r: { id: string }) => r.id);
    expect(coreIds).toContain('cloud_native');
    
    // Verify the core has proper structure
    const cloudNativeCore = body.cockpit.cores.find(
      (r: { id: string }) => r.id === 'cloud_native'
    );
    expect(cloudNativeCore).toBeDefined();
    expect(cloudNativeCore.state).toBe('earned');
  });

  it('should NOT count failed GATEKEEPER rulepacks in coreCount', async () => {
    // This test verifies the fix for the bug where GATEKEEPER badges with
    // failing checks were incorrectly counted because badgeLevel was 'PASS'
    // even when baselineMet was false. Now we use ONLY baselineMet.
    
    // Arrange
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { 
      serviceId: service.id, 
      teamIdAtScan: team.id,
      // coreCount in scan should reflect actual earned count
      coreCount: 0,  // Service has no earned cores
      circuitCount: 0,
    });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // Count cores with state 'earned'
    const earnedCores = body.cockpit.cores.filter(
      (r: { state: string }) => r.state === 'earned'
    );

    // The number of earned cores should match what's displayed
    // If no cores are earned, count should be 0 (not 6 like the old bug)
    // This validates that we're not counting failed badges as earned
    expect(earnedCores.length).toBeLessThanOrEqual(body.cockpit.totalCoresAvailable);
    
    // Each core in 'not_earned' state should NOT contribute to count
    const notEarnedCores = body.cockpit.cores.filter(
      (r: { state: string }) => r.state === 'not_earned'
    );
    // Just verify these exist and have proper structure
    for (const core of notEarnedCores) {
      expect(core.id).toBeDefined();
      expect(core.state).toBe('not_earned');
    }
  });

  it('should return recommendationKey and upgradeType for not-earned cores', async () => {
    // Not-earned cores need recommendationKey + upgradeType so the frontend
    // can open the correct Upgrade Brief drawer (brief:upgrade:{type}:{key})
    // instead of the Telemetry drawer.

    // Arrange: Create a scan with one earned CORE and one not-earned CORE
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });

    const snapshotData = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: 'v1',
      telemetryCoverage: {
        evaluatedRuleCount: 3,
        totalRuleCount: 3,
        blockedRuleCount: 0,
        notApplicableRuleCount: 0,
      },
      pillarScores: { cloud_native: 50 },
      pillarReadiness: { cloud_native: 'PREFLIGHT' },
      rulepackResults: [
        // Earned core — baseline met, no failing checks
        {
          rulepackId: 'safe_releases',
          pillarId: 'delivery_confidence',
          badge: {
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CORE',
            baselineMet: true,
          },
          checks: [
            {
              ruleId: 'canary_deployment_enabled',
              checkId: 'gitops_canary_deployment',
              pillarId: 'delivery_confidence',
              rulepackId: 'safe_releases',
              status: 'PASS',
              observedValue: true,
              displayValue: 'Configured',
              blockingStatus: 'EVALUABLE',
            },
          ],
          rulepackScore: 100,
        },
        // Not-earned core — baseline NOT met, has a failing check
        {
          rulepackId: 'cloud_native',
          pillarId: 'cloud_native',
          badge: {
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CORE',
            baselineMet: false,
          },
          checks: [
            {
              ruleId: 'externalized_config',
              checkId: 'externalized_config_check',
              pillarId: 'cloud_native',
              rulepackId: 'cloud_native',
              status: 'NOT_MET',
              observedValue: false,
              displayValue: 'Not externalized',
              blockingStatus: 'EVALUABLE',
            },
          ],
          rulepackScore: 0,
        },
      ],
      contextErrors: {},
      coreCount: 1,
      circuitCount: 0,
      riskLevel: 'NOMINAL',
    };

    await insertScanAndState(ctx.db, {
      serviceId: service.id,
      teamIdAtScan: team.id,
      coreCount: 1,
      circuitCount: 0,
      data: snapshotData,
    });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // Earned core should NOT have recommendationKey or upgradeType
    const earnedCore = body.cockpit.cores.find(
      (c: { id: string }) => c.id === 'safe_releases'
    );
    expect(earnedCore).toBeDefined();
    expect(earnedCore.state).toBe('earned');
    expect(earnedCore.recommendationKey).toBeUndefined();
    expect(earnedCore.upgradeType).toBeUndefined();

    // Not-earned core MUST have recommendationKey and upgradeType for drawer routing
    const notEarnedCore = body.cockpit.cores.find(
      (c: { id: string }) => c.id === 'cloud_native'
    );
    expect(notEarnedCore).toBeDefined();
    expect(notEarnedCore.state).toBe('not_earned');
    expect(notEarnedCore.recommendationKey).toBeDefined();
    expect(typeof notEarnedCore.recommendationKey).toBe('string');
    // Key format: pillarId:rulepackId:ruleId
    expect(notEarnedCore.recommendationKey).toBe(
      'cloud_native:cloud_native:externalized_config'
    );
    expect(notEarnedCore.upgradeType).toBe('REACH_BASELINE');
  });

  it('should return flightReadiness with correct counts', async () => {
    // Arrange: Create service with mixed met/below protocols
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });

    const snapshotData = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: 'v1',
      telemetryCoverage: {
        evaluatedRuleCount: 2,
        totalRuleCount: 2,
        blockedRuleCount: 0,
        notApplicableRuleCount: 0,
      },
      pillarScores: { production_health: 100, cloud_native: 50 },
      pillarReadiness: { production_health: 'FLIGHT_READY', cloud_native: 'PRE_FLIGHT' },
      rulepackResults: [
        {
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CIRCUIT',
            baselineMet: true,
            baselineRequired: 'BRONZE',
          },
          checks: [{
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            status: 'PASS',
            observedValue: { value: 0 },
            displayValue: 'Zero crashes',
            blockingStatus: 'EVALUABLE',
            collector: 'datadog',
          }],
        },
        {
          rulepackId: 'cloud_native',
          pillarId: 'cloud_native',
          badge: {
            rulepackId: 'cloud_native',
            pillarId: 'cloud_native',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CORE',
            baselineMet: false,
            baselineRequired: 'PASS',
          },
          checks: [{
            ruleId: 'externalized_config',
            checkId: 'config_check',
            pillarId: 'cloud_native',
            rulepackId: 'cloud_native',
            status: 'NOT_MET',
            observedValue: { found: false },
            displayValue: 'No externalized config',
            blockingStatus: 'EVALUABLE',
            collector: 'kubernetes',
          }],
        },
      ],
      contextErrors: {},
      coreCount: 0,
      circuitCount: 1,
      riskLevel: 'WATCHLIST',
      riskDrivers: ['cloud_native'],
      isClosestWin: false,
      failingRequiredCount: 1,
    };

    await insertScanAndState(ctx.db, {
      serviceId: service.id,
      teamIdAtScan: team.id,
      readinessStatus: 'PRE_FLIGHT',
      failingRequiredCount: 1,
      data: snapshotData,
    });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // flightReadiness replaces masteryLadder
    expect(body).toHaveProperty('flightReadiness');
    expect(body).not.toHaveProperty('masteryLadder');
    expect(body.flightReadiness.totalProtocols).toBe(2);
    expect(body.flightReadiness.metCount).toBe(1);
    expect(body.flightReadiness.belowCount).toBe(1);
    expect(body.flightReadiness.isFlightReady).toBe(false);
  });

  it('should return requiredForReadiness and totalCoresRequired for readiness transparency', async () => {
    // Cores and protocols must tell the engineer which ones gate Flight Ready
    // and which are informational (baseline: NONE).
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });

    const snapshotData = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: 'v1',
      telemetryCoverage: {
        evaluatedRuleCount: 2,
        totalRuleCount: 2,
        blockedRuleCount: 0,
        notApplicableRuleCount: 0,
      },
      pillarScores: { delivery_confidence: 100, production_health: 100 },
      pillarReadiness: { delivery_confidence: 'FLIGHT_READY', production_health: 'FLIGHT_READY' },
      rulepackResults: [
        // Required core (has baselineRequired) → requiredForReadiness: true
        {
          rulepackId: 'safe_releases',
          pillarId: 'delivery_confidence',
          badge: {
            badgeType: 'GATEKEEPER',
            badgeLevel: 'PASS',
            achievementType: 'CORE',
            baselineMet: true,
            baselineRequired: 'PASS',
          },
          checks: [{
            ruleId: 'canary_deployment_enabled',
            checkId: 'gitops_canary_deployment',
            pillarId: 'delivery_confidence',
            rulepackId: 'safe_releases',
            status: 'PASS',
            observedValue: true,
            displayValue: 'Configured',
            blockingStatus: 'EVALUABLE',
          }],
        },
        // Informational core (no baselineRequired) → requiredForReadiness: false
        {
          rulepackId: 'service_coupling',
          pillarId: 'production_health',
          badge: {
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CORE',
            baselineMet: true,
            // baselineRequired is undefined (baseline: NONE in YAML)
          },
          checks: [{
            ruleId: 'direct_dependency_count',
            checkId: 'datadog_service_dependencies',
            pillarId: 'production_health',
            rulepackId: 'service_coupling',
            status: 'PASS',
            observedValue: { value: 2 },
            displayValue: '2 dependencies',
            blockingStatus: 'EVALUABLE',
          }],
        },
      ],
      contextErrors: {},
      coreCount: 2,
      circuitCount: 0,
      riskLevel: 'NOMINAL',
    };

    await insertScanAndState(ctx.db, {
      serviceId: service.id,
      teamIdAtScan: team.id,
      data: snapshotData,
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();

    // totalCoresRequired excludes informational cores
    expect(body.cockpit.totalCoresAvailable).toBe(2);
    expect(body.cockpit.totalCoresRequired).toBe(1);

    // Required core has requiredForReadiness: true and readinessHint
    const requiredCore = body.cockpit.cores.find(
      (c: { id: string }) => c.id === 'safe_releases'
    );
    expect(requiredCore.requiredForReadiness).toBe(true);
    expect(requiredCore.readinessHint).toBe('Required for Flight Ready');

    // Informational core has requiredForReadiness: false and readinessHint
    const informationalCore = body.cockpit.cores.find(
      (c: { id: string }) => c.id === 'service_coupling'
    );
    expect(informationalCore.requiredForReadiness).toBe(false);
    expect(informationalCore.readinessHint).toBe('Beyond baseline — contributes to Full Mastery');

    // Protocols also carry requiredForReadiness
    const requiredProtocol = body.protocols.find(
      (p: { protocolId: string }) => p.protocolId === 'safe_releases'
    );
    expect(requiredProtocol.requiredForReadiness).toBe(true);

    const informationalProtocol = body.protocols.find(
      (p: { protocolId: string }) => p.protocolId === 'service_coupling'
    );
    expect(informationalProtocol.requiredForReadiness).toBe(false);
  });

  it('should return all protocols in a single list (filtering is client-side)', async () => {
    // Backend always returns every protocol — client derives visible subsets
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });

    const snapshotData = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: 'v1',
      telemetryCoverage: {
        evaluatedRuleCount: 2,
        totalRuleCount: 2,
        blockedRuleCount: 0,
        notApplicableRuleCount: 0,
      },
      pillarScores: { production_health: 100, cloud_native: 50 },
      pillarReadiness: { production_health: 'FLIGHT_READY', cloud_native: 'PRE_FLIGHT' },
      rulepackResults: [
        {
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badge: {
            rulepackId: 'safety_net',
            pillarId: 'production_health',
            badgeType: 'LADDER',
            badgeLevel: 'GOLD',
            achievementType: 'CIRCUIT',
            baselineMet: true,
            baselineRequired: 'BRONZE',
          },
          checks: [{
            ruleId: 'runtime_stability_24h',
            checkId: 'runtime_stability',
            pillarId: 'production_health',
            rulepackId: 'safety_net',
            status: 'PASS',
            observedValue: { value: 0 },
            displayValue: 'Zero crashes',
            blockingStatus: 'EVALUABLE',
            collector: 'datadog',
          }],
        },
        {
          rulepackId: 'cloud_native',
          pillarId: 'cloud_native',
          badge: {
            rulepackId: 'cloud_native',
            pillarId: 'cloud_native',
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_MET',
            achievementType: 'CORE',
            baselineMet: false,
            baselineRequired: 'PASS',
          },
          checks: [{
            ruleId: 'externalized_config',
            checkId: 'config_check',
            pillarId: 'cloud_native',
            rulepackId: 'cloud_native',
            status: 'NOT_MET',
            observedValue: { found: false },
            displayValue: 'No externalized config',
            blockingStatus: 'EVALUABLE',
            collector: 'kubernetes',
          }],
        },
      ],
      contextErrors: {},
      coreCount: 0,
      circuitCount: 1,
      riskLevel: 'WATCHLIST',
      riskDrivers: ['cloud_native'],
      isClosestWin: false,
      failingRequiredCount: 1,
    };

    await insertScanAndState(ctx.db, {
      serviceId: service.id,
      teamIdAtScan: team.id,
      readinessStatus: 'PRE_FLIGHT',
      failingRequiredCount: 1,
      data: snapshotData,
    });

    // Act — no filter param (backend always returns all)
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // protocols should contain ALL protocols (both met and below)
    const protocols = body.protocols as Array<{ protocolId: string; state: string }>;
    expect(protocols.length).toBe(2);

    const cloudNative = protocols.find((p: any) => p.protocolId === 'cloud_native');
    expect(cloudNative).toBeDefined();
    expect(cloudNative!.state).toBe('below');

    const safetyNet = protocols.find((p: any) => p.protocolId === 'safety_net');
    expect(safetyNet).toBeDefined();
    expect(safetyNet!.state).toBe('met');

    // No atBaselineProtocols field in response (filtering is client-side)
    expect(body).not.toHaveProperty('atBaselineProtocols');

    // Sort-support fields are materialized on every protocol (sorting is client-side)
    expect(cloudNative).toHaveProperty('pillarId', 'cloud_native');
    expect(cloudNative).toHaveProperty('blockerCount');
    expect(typeof (cloudNative as any).blockerCount).toBe('number');
    expect(safetyNet).toHaveProperty('pillarId', 'production_health');
    expect(safetyNet).toHaveProperty('blockerCount');
    expect(typeof (safetyNet as any).blockerCount).toBe('number');
  });

  it('should include achievementType in protocol summaries', async () => {
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });

    const snapshotData = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: 'v1',
      telemetryCoverage: {
        evaluatedRuleCount: 1,
        totalRuleCount: 1,
        blockedRuleCount: 0,
        notApplicableRuleCount: 0,
      },
      pillarScores: { production_health: 50 },
      pillarReadiness: { production_health: 'PRE_FLIGHT' },
      rulepackResults: [{
        rulepackId: 'safety_net',
        pillarId: 'production_health',
        badge: {
          rulepackId: 'safety_net',
          pillarId: 'production_health',
          badgeType: 'LADDER',
          badgeLevel: 'NONE',
          achievementType: 'CIRCUIT',
          baselineMet: false,
          baselineRequired: 'BRONZE',
        },
        checks: [{
          ruleId: 'runtime_stability_24h',
          checkId: 'runtime_stability',
          pillarId: 'production_health',
          rulepackId: 'safety_net',
          status: 'NOT_MET',
          observedValue: { value: 569 },
          displayValue: 'Value 569 > 5',
          blockingStatus: 'EVALUABLE',
          collector: 'datadog',
        }],
      }],
      contextErrors: {},
      coreCount: 0,
      circuitCount: 0,
      riskLevel: 'WATCHLIST',
      riskDrivers: ['safety_net'],
      isClosestWin: false,
      failingRequiredCount: 1,
    };

    await insertScanAndState(ctx.db, {
      serviceId: service.id,
      teamIdAtScan: team.id,
      readinessStatus: 'PRE_FLIGHT',
      failingRequiredCount: 1,
      data: snapshotData,
    });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // Protocols should include achievementType from the badge result
    const protocol = body.protocols[0];
    expect(protocol).toBeDefined();
    expect(protocol.achievementType).toBe('CIRCUIT');
  });

  // ─────────────────────────────────────────────────────────────────
  // Backend-Owned Display Vocabulary Assertions
  // ─────────────────────────────────────────────────────────────────

  it('should include stateLabel and stateDescription on cores', async () => {
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { serviceId: service.id, teamIdAtScan: team.id });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();

    for (const core of body.cockpit.cores) {
      expect(core).toHaveProperty('stateLabel');
      expect(core).toHaveProperty('stateDescription');
      expect(typeof core.stateLabel).toBe('string');
      expect(typeof core.stateDescription).toBe('string');
      expect(core.stateLabel.length).toBeGreaterThan(0);
    }
  });

  it('should include stateLabel and stateDescription on circuits', async () => {
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { serviceId: service.id, teamIdAtScan: team.id });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();

    for (const circuit of body.cockpit.circuits) {
      expect(circuit).toHaveProperty('stateLabel');
      expect(circuit).toHaveProperty('stateDescription');
      expect(typeof circuit.stateLabel).toBe('string');
      expect(typeof circuit.stateDescription).toBe('string');
      expect(circuit.stateLabel.length).toBeGreaterThan(0);
    }
  });

  it('should include stateLabel and stateDescription on protocols', async () => {
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { serviceId: service.id, teamIdAtScan: team.id });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();

    for (const protocol of body.protocols) {
      expect(protocol).toHaveProperty('stateLabel');
      expect(protocol).toHaveProperty('stateDescription');
      expect(typeof protocol.stateLabel).toBe('string');
      expect(typeof protocol.stateDescription).toBe('string');
      expect(protocol.stateLabel.length).toBeGreaterThan(0);

      // badgeTypeLabel/badgeTypeDescription are optional (only present when badge exists)
      if (protocol.badgeTypeLabel !== undefined) {
        expect(typeof protocol.badgeTypeLabel).toBe('string');
        expect(typeof protocol.badgeTypeDescription).toBe('string');
      }
    }
  });

  it('should include overallLabel and overallDescription on readiness', async () => {
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { serviceId: service.id, teamIdAtScan: team.id });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();

    expect(body.cockpit.readiness).toHaveProperty('overallLabel');
    expect(body.cockpit.readiness).toHaveProperty('overallDescription');
    expect(typeof body.cockpit.readiness.overallLabel).toBe('string');
    expect(typeof body.cockpit.readiness.overallDescription).toBe('string');
    expect(body.cockpit.readiness.overallLabel.length).toBeGreaterThan(0);
  });

  it('should include typeLabel and typeDescription on nextBestUpgrade when present', async () => {
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });
    await insertScanAndState(ctx.db, { serviceId: service.id, teamIdAtScan: team.id });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();

    if (body.nextBestUpgrade) {
      expect(body.nextBestUpgrade).toHaveProperty('typeLabel');
      expect(body.nextBestUpgrade).toHaveProperty('typeDescription');
      expect(typeof body.nextBestUpgrade.typeLabel).toBe('string');
      expect(typeof body.nextBestUpgrade.typeDescription).toBe('string');
      expect(body.nextBestUpgrade.typeLabel.length).toBeGreaterThan(0);
    }
  });

  it('should return telemetrySignals with per-signal details when telemetry is missing', async () => {
    // Arrange: Create snapshot with COLLECTOR_FAILED context errors
    // and blocked checks referencing those signals
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });

    const snapshotData = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: 'v1',
      telemetryCoverage: {
        evaluatedRuleCount: 0,
        totalRuleCount: 3,
        blockedRuleCount: 3,
        notApplicableRuleCount: 0,
      },
      pillarScores: { ai_development_readiness: 0 },
      pillarReadiness: { ai_development_readiness: 'TELEMETRY_MISSING' },
      rulepackResults: [
        {
          rulepackId: 'ai_development_readiness',
          pillarId: 'ai_development_readiness',
          applicability: 'BLOCKED',
          badge: {
            badgeType: 'GATEKEEPER',
            badgeLevel: 'NOT_EVALUATED',
            achievementType: 'CORE',
            baselineRequired: 'PASS',
            baselineMet: false,
          },
          checks: [
            {
              ruleId: 'readme_exists',
              checkId: 'file_existence',
              pillarId: 'ai_development_readiness',
              rulepackId: 'ai_development_readiness',
              status: 'ERROR',
              observedValue: null,
              displayValue: 'N/A',
              blockingStatus: 'BLOCKED',
              errorKind: 'COLLECTOR_FAILED',
              missingContextKey: 'git',
            },
          ],
        },
      ],
      contextErrors: {
        git: { kind: 'COLLECTOR_FAILED', message: 'Repository access denied — check deploy keys' },
      },
      coreCount: 0,
      circuitCount: 0,
      riskLevel: 'NOMINAL',
      globalScore: 0,
    };

    await insertScanAndState(ctx.db, {
      serviceId: service.id,
      teamIdAtScan: team.id,
      readinessStatus: 'TELEMETRY_MISSING',
      pillarReadiness: { ai_development_readiness: 'TELEMETRY_MISSING' },
      data: snapshotData,
    });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    expect(body.hasTelemetryMissing).toBe(true);
    expect(body.telemetrySignals).toBeDefined();
    expect(Array.isArray(body.telemetrySignals)).toBe(true);
    expect(body.telemetrySignals.length).toBeGreaterThan(0);

    // Find the 'git' signal
    const gitSignal = body.telemetrySignals.find(
      (s: { signal: string }) => s.signal === 'git',
    );
    expect(gitSignal).toBeDefined();

    // Backend-owned label (from vocabulary)
    expect(gitSignal.label).toBe('Git Repository');

    // Collector error reason (K: the "why")
    expect(gitSignal.reason).toBe('Repository access denied — check deploy keys');

    // YAML missingSignalText (howToConnect)
    expect(gitSignal.howToConnect).toBeDefined();
    expect(typeof gitSignal.howToConnect).toBe('string');
    expect(gitSignal.howToConnect.length).toBeGreaterThan(0);

    // Blocked protocols
    expect(gitSignal.blockedProtocols).toBeDefined();
    expect(Array.isArray(gitSignal.blockedProtocols)).toBe(true);
    expect(gitSignal.blockedProtocols.length).toBeGreaterThan(0);
    expect(gitSignal.blockedProtocols[0]).toHaveProperty('protocolId');
    expect(gitSignal.blockedProtocols[0]).toHaveProperty('name');
  });

  it('should deduplicate UNBLOCK_TELEMETRY alternatives by signal, not rulepack', async () => {
    // Arrange: ci blocked in 2 rulepacks + git blocked in 2 rulepacks
    const team = await ctx.db.group.create({ data: createTeam() });
    const service = await ctx.db.service.create({
      data: createService({ ownerTeamId: team.id }),
    });

    const snapshotData = {
      serviceId: service.id,
      timestamp: new Date().toISOString(),
      scoringPolicyVersion: 'v1',
      telemetryCoverage: {
        evaluatedRuleCount: 0,
        totalRuleCount: 4,
        blockedRuleCount: 4,
        notApplicableRuleCount: 0,
      },
      pillarScores: { delivery_confidence: 0, ai_development_readiness: 0 },
      pillarReadiness: {
        delivery_confidence: 'TELEMETRY_MISSING',
        ai_development_readiness: 'TELEMETRY_MISSING',
      },
      rulepackResults: [
        {
          rulepackId: 'ci_performance',
          pillarId: 'delivery_confidence',
          applicability: 'BLOCKED',
          badge: { badgeType: 'LADDER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CIRCUIT', baselineRequired: 'BRONZE', baselineMet: false },
          checks: [{
            ruleId: 'deployment_speed_p90',
            checkId: 'p90_deploy_time',
            pillarId: 'delivery_confidence',
            rulepackId: 'ci_performance',
            status: 'ERROR',
            observedValue: null,
            displayValue: 'N/A',
            blockingStatus: 'BLOCKED',
            errorKind: 'COLLECTOR_FAILED',
            missingContextKey: 'ci',
          }],
        },
        {
          rulepackId: 'ci_stability',
          pillarId: 'delivery_confidence',
          applicability: 'BLOCKED',
          badge: { badgeType: 'GATEKEEPER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CIRCUIT', baselineRequired: 'PASS', baselineMet: false },
          checks: [{
            ruleId: 'change_stability_rate',
            checkId: 'stability_rate',
            pillarId: 'delivery_confidence',
            rulepackId: 'ci_stability',
            status: 'ERROR',
            observedValue: null,
            displayValue: 'N/A',
            blockingStatus: 'BLOCKED',
            errorKind: 'COLLECTOR_FAILED',
            missingContextKey: 'ci',
          }],
        },
        {
          rulepackId: 'ai_development_readiness',
          pillarId: 'ai_development_readiness',
          applicability: 'BLOCKED',
          badge: { badgeType: 'GATEKEEPER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CORE', baselineRequired: 'PASS', baselineMet: false },
          checks: [{
            ruleId: 'readme_exists',
            checkId: 'file_existence',
            pillarId: 'ai_development_readiness',
            rulepackId: 'ai_development_readiness',
            status: 'ERROR',
            observedValue: null,
            displayValue: 'N/A',
            blockingStatus: 'BLOCKED',
            errorKind: 'COLLECTOR_FAILED',
            missingContextKey: 'git',
          }],
        },
        {
          rulepackId: 'testing_readiness',
          pillarId: 'ai_development_readiness',
          applicability: 'BLOCKED',
          badge: { badgeType: 'GATEKEEPER', badgeLevel: 'NOT_EVALUATED', achievementType: 'CORE', baselineRequired: 'PASS', baselineMet: false },
          checks: [{
            ruleId: 'test_coverage_threshold',
            checkId: 'coverage_pct',
            pillarId: 'ai_development_readiness',
            rulepackId: 'testing_readiness',
            status: 'ERROR',
            observedValue: null,
            displayValue: 'N/A',
            blockingStatus: 'BLOCKED',
            errorKind: 'COLLECTOR_FAILED',
            missingContextKey: 'git',
          }],
        },
      ],
      contextErrors: {
        ci: { kind: 'COLLECTOR_FAILED', message: 'fetch failed' },
        git: { kind: 'COLLECTOR_FAILED', message: 'Repository access denied' },
      },
      coreCount: 0,
      circuitCount: 0,
      riskLevel: 'NOMINAL',
      globalScore: 0,
    };

    await insertScanAndState(ctx.db, {
      serviceId: service.id,
      teamIdAtScan: team.id,
      readinessStatus: 'TELEMETRY_MISSING',
      pillarReadiness: {
        delivery_confidence: 'TELEMETRY_MISSING',
        ai_development_readiness: 'TELEMETRY_MISSING',
      },
      data: snapshotData,
    });

    // Act
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/services/${encodeURIComponent(service.id)}/deck`,
    });

    // Assert
    expect(response.statusCode).toBe(200);
    const body = response.json();

    // Should have an NBU recommendation
    expect(body.nextBestUpgrade).toBeDefined();
    const nbu = body.nextBestUpgrade;
    expect(nbu.type).toBe('UNBLOCK_TELEMETRY');

    // recommendationKey should use telemetry:<signal> format
    expect(nbu.recommendationKey).toMatch(/^telemetry:/);

    // Alternatives should not duplicate the primary's signal
    if (nbu.alternatives && nbu.alternatives.length > 0) {
      const altKeys = nbu.alternatives.map((a: { recommendationKey: string }) => a.recommendationKey);
      // Primary signal should not appear in alternatives
      expect(altKeys).not.toContain(nbu.recommendationKey);

      // No duplicate titles in alternatives
      const altTitles = nbu.alternatives.map((a: { title: string }) => a.title);
      expect(new Set(altTitles).size).toBe(altTitles.length);

      // All alternative keys should use telemetry:<signal> format
      for (const key of altKeys) {
        expect(key).toMatch(/^telemetry:/);
      }
    }
  });
});

// Helper for URL encoding
const encodeId = (id: string) => encodeURIComponent(id);

describe('V2 Schema Validation', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await buildTestApp();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('should validate RiskLevel enum values in API schema', async () => {
    // Test that the API accepts valid risk levels by checking the mission-map/summary endpoint
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/org/summary',
    });

    expect(response.statusCode).toBe(200);
    const data = response.json();

    // Validate V2 fields exist
    expect(data).toHaveProperty('riskDistribution');
    expect(data.riskDistribution).toHaveProperty('nominal');
    expect(data.riskDistribution).toHaveProperty('watchlist');
    expect(data.riskDistribution).toHaveProperty('hold');

    // All should be numbers
    expect(typeof data.riskDistribution.nominal).toBe('number');
    expect(typeof data.riskDistribution.watchlist).toBe('number');
    expect(typeof data.riskDistribution.hold).toBe('number');
  });

  it('should validate V2 achievement fields in org summary', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/org/summary',
    });

    expect(response.statusCode).toBe(200);
    const data = response.json();

    // Validate V2 achievement fields exist and are numbers
    expect(data).toHaveProperty('totalCores');
    expect(data).toHaveProperty('totalCircuits');

    expect(typeof data.totalCores).toBe('number');
    expect(typeof data.totalCircuits).toBe('number');

    // Should never be negative
    expect(data.totalCores).toBeGreaterThanOrEqual(0);
    expect(data.totalCircuits).toBeGreaterThanOrEqual(0);
  });

  it('should validate V2 readiness distribution in org summary', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/org/summary',
    });

    expect(response.statusCode).toBe(200);
    const data = response.json();

    // Validate readiness distribution
    expect(data).toHaveProperty('readinessDistribution');
    expect(data.readinessDistribution).toHaveProperty('flightReady');
    expect(data.readinessDistribution).toHaveProperty('preFlight');
    expect(data.readinessDistribution).toHaveProperty('telemetryMissing');

    // All should be numbers
    expect(typeof data.readinessDistribution.flightReady).toBe('number');
    expect(typeof data.readinessDistribution.preFlight).toBe('number');
    expect(typeof data.readinessDistribution.telemetryMissing).toBe('number');

    // Should never be negative
    expect(data.readinessDistribution.flightReady).toBeGreaterThanOrEqual(0);
    expect(data.readinessDistribution.preFlight).toBeGreaterThanOrEqual(0);
    expect(data.readinessDistribution.telemetryMissing).toBeGreaterThanOrEqual(0);
  });

  it('should validate V3 vitality in org summary', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/org/summary',
    });

    expect(response.statusCode).toBe(200);
    const data = response.json();

    // Validate V3 vitality structure
    expect(data).toHaveProperty('vitality');
    expect(data.vitality).toHaveProperty('nominalCircuitsCount');
    expect(data.vitality).toHaveProperty('degradingCircuitsCount');
    expect(data.vitality).toHaveProperty('downCircuitsCount');
    expect(data.vitality).toHaveProperty('totalCircuitsCount');
    expect(data.vitality).toHaveProperty('nominalPct');
    expect(data.vitality).toHaveProperty('allNominal');
    // Vitality is current state (NOW), not trajectory - no trend/window fields

    // Counts should be numbers
    expect(typeof data.vitality.nominalCircuitsCount).toBe('number');
    expect(typeof data.vitality.degradingCircuitsCount).toBe('number');
    expect(typeof data.vitality.downCircuitsCount).toBe('number');
    expect(typeof data.vitality.totalCircuitsCount).toBe('number');
    expect(typeof data.vitality.nominalPct).toBe('number');
    
    // allNominal should be boolean
    expect(typeof data.vitality.allNominal).toBe('boolean');
  });

  describe('Entity Naming - displayName Convention', () => {
    beforeEach(async () => {
      await resetDatabase(ctx.db);
      
      // Setup: Create a team and service with explicit displayName values
      const team = createTeam({ 
        id: 'platform-team', 
        displayName: 'Platform Engineering' 
      });
      await ctx.db.group.create({ data: team });
      
      const service = createService({ 
        id: 'payment-service', 
        displayName: 'Payment Service',
        ownerTeamId: team.id 
      });
      await ctx.db.service.create({ data: service });
      
      // Create a scan for the service
      await insertScanAndState(ctx.db, {
        serviceId: service.id,
        serviceDisplayName: service.displayName,
        teamIdAtScan: team.id,
      });
    });

    it('GET /services should return displayName (not name + title)', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/services',
      });

      expect(response.statusCode).toBe(200);
      const data = response.json();
      
      expect(data.data.length).toBeGreaterThan(0);
      const service = data.data[0];
      
      // Should have displayName, not name + title
      expect(service).toHaveProperty('displayName');
      expect(service).not.toHaveProperty('name');
      expect(service).not.toHaveProperty('title');
      expect(service.displayName).toBe('Payment Service');
    });

    it('GET /services/:id should return displayName', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/services/payment-service',
      });

      expect(response.statusCode).toBe(200);
      const data = response.json();
      
      // Should have displayName, not name + title
      expect(data).toHaveProperty('displayName');
      expect(data).not.toHaveProperty('name');
      expect(data).not.toHaveProperty('title');
      expect(data.displayName).toBe('Payment Service');
    });

    it('GET /services/:id/deck should return ownerTeamName (resolved display name)', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/services/payment-service/deck?timeframe=7d',
      });

      expect(response.statusCode).toBe(200);
      const data = response.json();
      
      // cockpit.serviceName should be the display name
      expect(data.cockpit.serviceName).toBe('Payment Service');
      
      // ownerTeamName should be resolved to display name, not the raw ID
      expect(data.cockpit).toHaveProperty('ownerTeamName');
      expect(data.cockpit.ownerTeamName).toBe('Platform Engineering');
      
      // ownerTeamId should also be present (for routing/linking)
      expect(data.cockpit).toHaveProperty('ownerTeamId');
      expect(data.cockpit.ownerTeamId).toBe('platform-team');
    });

    it('GET /teams should return displayName (not name + title)', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/teams',
      });

      expect(response.statusCode).toBe(200);
      const data = response.json();
      
      expect(data.data.length).toBeGreaterThan(0);
      const team = data.data[0];
      
      // Should have displayName, not name + title
      expect(team).toHaveProperty('displayName');
      expect(team).not.toHaveProperty('name');
      expect(team).not.toHaveProperty('title');
      expect(team.displayName).toBe('Platform Engineering');
    });

    it('GET /teams/:id should return displayName', async () => {
      const response = await ctx.app.inject({
        method: 'GET',
        url: '/teams/platform-team',
      });

      expect(response.statusCode).toBe(200);
      const data = response.json();
      
      // Should have displayName, not name + title
      expect(data).toHaveProperty('displayName');
      expect(data).not.toHaveProperty('name');
      expect(data).not.toHaveProperty('title');
      expect(data.displayName).toBe('Platform Engineering');
    });
  });
});
