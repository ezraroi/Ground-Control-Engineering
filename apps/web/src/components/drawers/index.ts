// apps/web/src/components/drawers/index.ts
// Single export point for drawer components

export { DrawerShell } from './DrawerShell';
export { TelemetryDrawer } from './TelemetryDrawer';
export { BriefDrawer } from './BriefDrawer';

// Re-export brief types for convenience
export type { BriefType, TelemetryTarget, DrawerType, ParsedDrawer } from '@/hooks/useViewState';
