// apps/web/src/components/service/cockpit/CockpitHeader.tsx
// V4 Flight Deck - Cockpit Header (instrument cluster layout)
//
// Layout: Identity Bar + Pillar Readiness Strip + three horizontal instrument clusters
// ┌──────────────────────────────────────────────────────────────────────────────┐
// │ IDENTITY BAR                                                                 │
// │ Service name, team, metadata, readiness badge                                │
// ├──────────────────────────────────────────────────────────────────────────────┤
// │ PILLAR READINESS STRIP (per-pillar state indicators)                         │
// ├─────────────────────────┬─────────────────────────┬──────────────────────────┤
// │ CIRCUITS CLUSTER        │ CORES CLUSTER            │ TRAJECTORY CLUSTER       │
// │ Circuit status panel    │ Core badge grid          │ Momentum instruments     │
// └─────────────────────────┴─────────────────────────┴──────────────────────────┘

import { cn } from '@/lib/utils';
import { IdentityBar } from './IdentityBar';
import { PillarReadinessStrip } from './PillarReadinessStrip';
import { InstrumentClusterRow } from './InstrumentClusterRow';
import { CircuitsCluster } from './CircuitsCluster';
import { CoresCluster } from './CoresCluster';
import { TrajectoryCluster } from './TrajectoryCluster';
import { CelebrationStrip } from '@/components/shared';
import type { ServiceCockpit, Core } from '@ground-control/shared';

interface CockpitHeaderProps {
  cockpit: ServiceCockpit;
  /** Circuit indicator → view evidence */
  onCircuitEvidenceClick?: (circuitId: string) => void;
  /** Earned Core → view details/evidence */
  onCoreViewDetails?: (core: Core) => void;
  /** Not Earned Core → view upgrade path */
  onCoreViewUpgradePath?: (core: Core) => void;
  /** Telemetry Missing Core → connect signals */
  onCoreConnectTelemetry?: (core: Core) => void;
  className?: string;
}

/**
 * CockpitHeader - Main container for Flight Deck header
 * 
 * Design philosophy (from spec):
 * - Instrument cluster metaphor, not dashboard
 * - Grouped by function — related instruments clustered together
 * - Scannable at a glance — state visible without interaction
 * - Alive when healthy — nominal systems have subtle life (glow, pulse)
 * - Calm when urgent — problems visible but not alarming
 */
export function CockpitHeader({
  cockpit,
  onCircuitEvidenceClick,
  onCoreViewDetails,
  onCoreViewUpgradePath,
  onCoreConnectTelemetry,
  className,
}: CockpitHeaderProps) {
  return (
    <div className={cn('p-6 bg-card rounded-lg border border-border', className)}>
      {/* Identity Bar */}
      <IdentityBar cockpit={cockpit} />

      {/* Pillar Readiness Strip — per-pillar state indicators */}
      {cockpit.readiness.byPillar && Object.keys(cockpit.readiness.byPillar).length > 0 && (
        <PillarReadinessStrip byPillar={cockpit.readiness.byPillar} />
      )}

      {/* Instrument Clusters */}
      <InstrumentClusterRow className="mt-6 pt-6 border-t border-border/50">
        <CircuitsCluster
          circuits={cockpit.circuits}
          onEvidenceClick={onCircuitEvidenceClick}
        />
        <CoresCluster
          cores={cockpit.cores}
          totalAvailable={cockpit.totalCoresAvailable}
          totalRequired={cockpit.totalCoresRequired}
          onViewDetails={onCoreViewDetails}
          onViewUpgradePath={onCoreViewUpgradePath}
          onConnectTelemetry={onCoreConnectTelemetry}
        />
        <TrajectoryCluster momentum={cockpit.momentum} />
      </InstrumentClusterRow>

      {/* Celebration strip — tier-aware, rendered here because CockpitHeader has cross-column awareness */}
      {cockpit.celebration && (
        <CelebrationStrip celebration={cockpit.celebration} />
      )}
    </div>
  );
}
