#!/usr/bin/env npx tsx
// scripts/generate-test-scans.ts
// Generate 30 days of realistic scan data for all services

import { PrismaClient } from '../apps/api/src/generated/prisma/client.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { assignPersonas, type PersonaAssignment } from './lib/personas.js';
import { initializeServiceState, evolveState, type ServiceState } from './lib/state-machine.js';
import { generateScanForDay, type ScanInput } from './lib/snapshot-builder.js';

// ============================================================
// CLI Argument Parsing
// ============================================================

interface CliArgs {
  days: number;
  startDate: Date;
  dryRun: boolean;
  batchSize: number;
}

function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  const result: CliArgs = {
    days: 30,
    startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // 30 days ago
    dryRun: false,
    batchSize: 100,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--days' && args[i + 1]) {
      result.days = parseInt(args[++i], 10);
    } else if (arg === '--start-date' && args[i + 1]) {
      result.startDate = new Date(args[++i]);
    } else if (arg === '--dry-run') {
      result.dryRun = true;
    } else if (arg === '--batch-size' && args[i + 1]) {
      result.batchSize = parseInt(args[++i], 10);
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    }
  }

  return result;
}

function printHelp(): void {
  console.log(`
Usage: npx tsx scripts/generate-test-scans.ts [options]

Options:
  --days <number>        Number of days to generate (default: 30)
  --start-date <date>    Start date for scans (default: 30 days ago)
  --dry-run              Print stats without inserting to database
  --batch-size <number>  Batch size for database inserts (default: 100)
  --help, -h             Show this help message

Examples:
  # Generate 30 days of data ending today
  npx tsx scripts/generate-test-scans.ts

  # Generate 60 days starting from a specific date
  npx tsx scripts/generate-test-scans.ts --days 60 --start-date 2025-11-01

  # Preview without inserting
  npx tsx scripts/generate-test-scans.ts --dry-run
`);
}

// ============================================================
// Time Series Generation
// ============================================================

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * Generate time series of scans for a single service
 */
function generateServiceTimeSeries(
  assignment: PersonaAssignment,
  args: CliArgs,
): ScanInput[] {
  const { service, persona } = assignment;
  const scans: ScanInput[] = [];

  // Initialize state for day 0
  let state: ServiceState = initializeServiceState(service.id, persona);

  for (let day = 0; day < args.days; day++) {
    const scanDate = addDays(args.startDate, day);

    // Generate scan for this day
    const scan = generateScanForDay(service, state, scanDate);
    scans.push(scan);

    // Evolve state for next day
    state = evolveState(state);
  }

  return scans;
}

// ============================================================
// Statistics and Summary
// ============================================================

interface ScanStats {
  totalScans: number;
  serviceCount: number;
  dayCount: number;
  personaDistribution: Record<string, number>;
  avgGlobalScore: number;
  readinessDistribution: Record<string, number>;
  riskDistribution: Record<string, number>;
  totalDailyMomentum: number;
  avgCoreCount: number;
  avgCircuitCount: number;
  // Core distribution stats
  coreDistribution: Record<string, { day0: number; day30: number; gained: number }>;
  servicesGainingCores: number;
}

function computeStats(
  scans: ScanInput[],
  assignments: PersonaAssignment[],
  args: CliArgs,
): ScanStats {
  // Persona distribution
  const personaDistribution: Record<string, number> = {};
  for (const { persona } of assignments) {
    personaDistribution[persona.name] = (personaDistribution[persona.name] ?? 0) + 1;
  }

  // Get day 0 and final day scans per service
  const serviceScans = new Map<string, { day0: ScanInput; dayFinal: ScanInput }>();
  for (let i = 0; i < scans.length; i++) {
    const scan = scans[i];
    const dayIndex = i % args.days;
    const existing = serviceScans.get(scan.serviceId);

    if (dayIndex === 0) {
      serviceScans.set(scan.serviceId, { day0: scan, dayFinal: scan });
    } else if (dayIndex === args.days - 1 && existing) {
      existing.dayFinal = scan;
    }
  }

  // Score and distribution stats (from final day scans)
  const finalDayScans = Array.from(serviceScans.values()).map((s) => s.dayFinal);

  const avgGlobalScore =
    finalDayScans.reduce((sum, s) => sum + s.globalScore, 0) / finalDayScans.length;

  const readinessDistribution: Record<string, number> = {};
  const riskDistribution: Record<string, number> = {};

  for (const scan of finalDayScans) {
    readinessDistribution[scan.readinessStatus] = (readinessDistribution[scan.readinessStatus] ?? 0) + 1;
    riskDistribution[scan.riskLevel] = (riskDistribution[scan.riskLevel] ?? 0) + 1;
  }

  // Achievement stats (momentum = circuits × 10 per day)
  const totalDailyMomentum = scans.reduce((sum, s) => sum + s.circuitCount * 10, 0);
  const avgCoreCount =
    finalDayScans.reduce((sum, s) => sum + s.coreCount, 0) / finalDayScans.length;
  const avgCircuitCount =
    finalDayScans.reduce((sum, s) => sum + s.circuitCount, 0) / finalDayScans.length;

  // Core distribution stats - count per core at day 0 and day final
  const coreIds = [
    'cloud_native',
    'safe_releases',
    'testing_readiness',
    'ai_development_readiness',
    'service_coupling',
  ];

  const coreDistribution: Record<string, { day0: number; day30: number; gained: number }> = {};
  for (const coreId of coreIds) {
    coreDistribution[coreId] = { day0: 0, day30: 0, gained: 0 };
  }

  // Count services that gained at least one core
  let servicesGainingCores = 0;

  for (const { day0, dayFinal } of serviceScans.values()) {
    const day0Data = day0.data as { rulepackResults?: Array<{ rulepackId: string; badge?: { baselineMet?: boolean; achievementType?: string } }> };
    const dayFinalData = dayFinal.data as { rulepackResults?: Array<{ rulepackId: string; badge?: { baselineMet?: boolean; achievementType?: string } }> };

    let gainedAny = false;

    for (const coreId of coreIds) {
      const day0Result = day0Data.rulepackResults?.find((r) => r.rulepackId === coreId);
      const dayFinalResult = dayFinalData.rulepackResults?.find((r) => r.rulepackId === coreId);

      const day0Earned = day0Result?.badge?.achievementType === 'CORE' && day0Result?.badge?.baselineMet;
      const dayFinalEarned = dayFinalResult?.badge?.achievementType === 'CORE' && dayFinalResult?.badge?.baselineMet;

      if (day0Earned) {
        coreDistribution[coreId].day0++;
      }
      if (dayFinalEarned) {
        coreDistribution[coreId].day30++;
      }
      if (!day0Earned && dayFinalEarned) {
        coreDistribution[coreId].gained++;
        gainedAny = true;
      }
    }

    if (gainedAny) {
      servicesGainingCores++;
    }
  }

  return {
    totalScans: scans.length,
    serviceCount: assignments.length,
    dayCount: args.days,
    personaDistribution,
    avgGlobalScore: Math.round(avgGlobalScore * 10) / 10,
    readinessDistribution,
    riskDistribution,
    totalDailyMomentum,
    avgCoreCount: Math.round(avgCoreCount * 10) / 10,
    avgCircuitCount: Math.round(avgCircuitCount * 10) / 10,
    coreDistribution,
    servicesGainingCores,
  };
}

function printStats(stats: ScanStats): void {
  console.log('\n╔══════════════════════════════════════════════════════════════════════╗');
  console.log('║                    SCAN GENERATION SUMMARY                           ║');
  console.log('╠══════════════════════════════════════════════════════════════════════╣');
  console.log(`║  Total Scans Generated: ${stats.totalScans.toString().padStart(6)}                                      ║`);
  console.log(`║  Services: ${stats.serviceCount.toString().padStart(4)}  |  Days: ${stats.dayCount.toString().padStart(3)}                                       ║`);
  console.log('╠══════════════════════════════════════════════════════════════════════╣');
  console.log('║  PERSONA DISTRIBUTION                                                ║');

  for (const [name, count] of Object.entries(stats.personaDistribution)) {
    const pct = ((count / stats.serviceCount) * 100).toFixed(1);
    console.log(`║    ${name.padEnd(20)} ${count.toString().padStart(4)} services (${pct.padStart(5)}%)`.padEnd(73) + '║');
  }

  console.log('╠══════════════════════════════════════════════════════════════════════╣');
  console.log('║  FINAL DAY METRICS                                                   ║');
  console.log(`║    Avg Global Score:     ${stats.avgGlobalScore.toString().padStart(5)}                                    ║`);
  console.log(`║    Avg Core Count:       ${stats.avgCoreCount.toString().padStart(5)}                                    ║`);
  console.log(`║    Avg Circuit Count:    ${stats.avgCircuitCount.toString().padStart(5)}                                    ║`);
  console.log(`║    Total Daily Momentum: ${stats.totalDailyMomentum.toString().padStart(8)}                                  ║`);
  console.log('╠══════════════════════════════════════════════════════════════════════╣');
  console.log('║  CORE DISTRIBUTION                                                   ║');
  console.log('║    Core                       Day 0    Day 30   Gained               ║');
  console.log('║    ─────────────────────────  ───────  ───────  ──────               ║');

  for (const [coreId, dist] of Object.entries(stats.coreDistribution)) {
    const day0Pct = ((dist.day0 / stats.serviceCount) * 100).toFixed(0);
    const day30Pct = ((dist.day30 / stats.serviceCount) * 100).toFixed(0);
    console.log(
      `║    ${coreId.padEnd(27)} ${dist.day0.toString().padStart(4)} (${day0Pct.padStart(2)}%)  ${dist.day30.toString().padStart(4)} (${day30Pct.padStart(2)}%)  ${dist.gained.toString().padStart(4)}`.padEnd(73) + '║',
    );
  }

  const gainPct = ((stats.servicesGainingCores / stats.serviceCount) * 100).toFixed(1);
  console.log('║    ─────────────────────────────────────────────────────────────     ║');
  console.log(`║    Services gaining cores in ${stats.dayCount} days: ${stats.servicesGainingCores} (${gainPct}%)`.padEnd(73) + '║');
  console.log('╠══════════════════════════════════════════════════════════════════════╣');
  console.log('║  READINESS STATUS DISTRIBUTION (Final Day)                           ║');

  for (const [state, count] of Object.entries(stats.readinessDistribution)) {
    const pct = ((count / stats.serviceCount) * 100).toFixed(1);
    console.log(`║    ${state.padEnd(20)} ${count.toString().padStart(4)} services (${pct.padStart(5)}%)`.padEnd(73) + '║');
  }

  console.log('╠══════════════════════════════════════════════════════════════════════╣');
  console.log('║  RISK LEVEL DISTRIBUTION (Final Day)                                 ║');

  for (const [level, count] of Object.entries(stats.riskDistribution)) {
    const pct = ((count / stats.serviceCount) * 100).toFixed(1);
    console.log(`║    ${level.padEnd(20)} ${count.toString().padStart(4)} services (${pct.padStart(5)}%)`.padEnd(73) + '║');
  }

  console.log('╚══════════════════════════════════════════════════════════════════════╝\n');
}

// ============================================================
// Main Entry Point
// ============================================================

async function main(): Promise<void> {
  const args = parseArgs();

  console.log('🚀 Ground Control Test Scan Generator');
  console.log('=====================================');
  console.log(`Days: ${args.days}`);
  console.log(`Start Date: ${args.startDate.toISOString().split('T')[0]}`);
  console.log(`End Date: ${addDays(args.startDate, args.days - 1).toISOString().split('T')[0]}`);
  console.log(`Dry Run: ${args.dryRun}`);
  console.log('');

  // Initialize Prisma client (Prisma 7 driver adapter)
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
  const prisma = new PrismaClient({ adapter });

  try {
    // Connect to database
    await prisma.$connect();
    console.log('✓ Connected to database');

    // Query services
    const services = await prisma.service.findMany({
      where: { isActive: true },
    });

    if (services.length === 0) {
      console.log('⚠ No active services found in database');
      console.log('  Please ensure services exist before running this script');
      return;
    }

    console.log(`✓ Found ${services.length} active services`);

    // Assign personas
    const assignments = assignPersonas(services);
    console.log('✓ Assigned personas to services');

    // Generate scans
    console.log(`\n⏳ Generating ${services.length * args.days} scans...`);

    const allScans: ScanInput[] = [];
    let processedServices = 0;

    for (const assignment of assignments) {
      const scans = generateServiceTimeSeries(assignment, args);
      allScans.push(...scans);
      processedServices++;

      // Progress indicator
      if (processedServices % 10 === 0 || processedServices === assignments.length) {
        process.stdout.write(`\r  Progress: ${processedServices}/${assignments.length} services`);
      }
    }

    console.log('\n✓ Generated all scans');

    // Compute and print stats
    const stats = computeStats(allScans, assignments, args);
    printStats(stats);

    // Insert scans (if not dry run)
    if (args.dryRun) {
      console.log('🔍 DRY RUN - No scans inserted');
    } else {
      console.log('⏳ Inserting scans into database...');

      // Delete existing scans first (optional - clean slate)
      const deleteResult = await prisma.scan.deleteMany({});
      console.log(`  Deleted ${deleteResult.count} existing scans`);

      // Batch insert
      let inserted = 0;
      for (let i = 0; i < allScans.length; i += args.batchSize) {
        const batch = allScans.slice(i, i + args.batchSize);

        await prisma.scan.createMany({
          data: batch.map((scan) => ({
            serviceId: scan.serviceId,
            serviceName: scan.serviceName,
            teamIdAtScan: scan.teamIdAtScan,
            groupIdAtScan: scan.groupIdAtScan,
            isActiveAtScan: scan.isActiveAtScan,
            globalScore: scan.globalScore,
            pillarScores: scan.pillarScores,
            readinessStatus: scan.readinessStatus,
            coreCount: scan.coreCount,
            circuitCount: scan.circuitCount,
            riskLevel: scan.riskLevel,
            isClosestWin: scan.isClosestWin,
            failingRequiredCount: scan.failingRequiredCount,
            data: scan.data as object,
            createdAt: scan.createdAt,
          })),
        });

        inserted += batch.length;
        process.stdout.write(`\r  Inserted: ${inserted}/${allScans.length} scans`);
      }

      console.log('\n✓ All scans inserted successfully!');
    }
  } catch (error) {
    console.error('\n❌ Error:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

// Run main
main().catch(console.error);
