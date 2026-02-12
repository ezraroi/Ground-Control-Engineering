// apps/api/src/domain/momentum/index.ts
// Public API for the momentum domain module

export { MOMENTUM_RATES, TRAJECTORY_CONFIG } from './constants.js';

export {
  calculateDailyMomentum,
  buildDailyMomentumSeries,
  detectNewCores,
  calculateDailyRate,
} from './calculator.js';
export type { DailyBadgeState } from './calculator.js';

export {
  getTrajectoryDays,
  getTrajectoryGranularity,
  getTrajectoryDataPoints,
  getMinimumDataPoints,
  hasMinimumDataPoints,
  calculateTrend,
  generateEmptyMomentumHistory,
  generateEmptyMomentumData,
  buildMomentumData,
  buildTeamMomentumData,
  buildOrgMomentumData,
  directionWord,
} from './trajectory.js';
export type { TrajectoryGranularity, FleetDeltas } from './trajectory.js';

export {
  buildHistoryArray,
  aggregateToWeekly,
} from './history-service.js';
export type { HistoricalMomentumRow } from './history-service.js';
