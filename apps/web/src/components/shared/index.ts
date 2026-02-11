// apps/web/src/components/shared/index.ts
// V2 Shared Components

export { CommandBar } from './CommandBar';
export { ContextStrip } from './ContextStrip';
export { ViewShell } from './ViewShell';
export { MomentumDisplay } from './MomentumDisplay';
export { ReadinessSpine, type ReadinessDistribution } from './ReadinessSpine';
export { Sparkline } from './Sparkline';
export { UpgradeCard, UpgradeDeck } from './UpgradeCard';
export { TeamRow, TeamRowCompact } from './TeamRow';
export { TeamMatrix } from './TeamMatrix';
export { SpotlightBadge } from './SpotlightBadge';
export { SpotlightCard } from './SpotlightCard';
export { AchievementBadge } from './AchievementBadge';
export { CelebrationStrip } from './CelebrationStrip';
export { ClosestWinsMetric } from './ClosestWinsMetric';
export { FleetCoverageIndicator } from './FleetCoverageIndicator';
export { PillarReadinessOverview } from './PillarReadinessOverview';

// Drawer primitives
export {
  DrawerSection,
  DrawerLoadingState,
  DrawerErrorState,
  DrawerEmptyState,
  formatTimestamp,
} from './drawer-primitives';
export {
  DrawerServicesList,
  DrawerServiceRow,
  type BaseServiceItem,
  type ServicesDataResult,
  type UseServicesHookResult,
} from './DrawerServicesList';
