// apps/web/src/components/service/index.ts
// Flight Deck (Service View) components

// Cockpit Header (instrument cluster layout)
export { CockpitHeader } from './cockpit';
export { 
  IdentityBar,
  InstrumentClusterRow,
  CircuitsCluster,
  CoresCluster,
  TrajectoryCluster,
  CircuitIndicator,
  CoreBadge,
} from './cockpit';

// Other Flight Deck components
export { NextBestUpgrade } from './NextBestUpgrade';
export { FlightReadinessStrip } from './FlightReadinessStrip';
export { ProtocolFilterBar } from './ProtocolFilterBar';
export { ProtocolList } from './ProtocolList';
export { ProtocolDetail } from './ProtocolDetail';
export { AtBaselineCompact } from './AtBaselineCompact';
