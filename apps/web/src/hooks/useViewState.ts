// apps/web/src/hooks/useViewState.ts
// URL-driven state management for views

import { useSearchParams, useNavigate } from 'react-router-dom';
import { useCallback, useMemo } from 'react';
import type { FocusMode, ProtocolFilter, ProtocolSort } from '@ground-control/shared';

/**
 * Focus modes for filtering/reordering recommendations
 * Labels come from backend via useFocusModes() hook — see useConfig.ts
 */
export const FOCUS_MODES: FocusMode[] = [
  'BASELINE_READY',
  'BREAK_LESS',
  'SHIP_FASTER',
  'REDUCE_FRICTION',
];

/**
 * Timeframe options for Flight Hours visualization
 */
export type Timeframe = '7d' | '30d' | '90d';

export const TIMEFRAMES: Timeframe[] = ['7d', '30d', '90d'];

export const TIMEFRAME_LABELS: Record<Timeframe, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
};

/**
 * Segment filter for Team View (readiness state filter)
 */
export type Segment = 'all' | 'flight_ready' | 'preflight' | 'telemetry_missing';

export const SEGMENTS: Segment[] = ['all', 'flight_ready', 'preflight', 'telemetry_missing'];

/**
 * Flight Deck section navigation
 */
export type FlightDeckSection = 'overview' | 'next_upgrade' | 'ladder' | 'protocols';

export const FLIGHT_DECK_SECTIONS: FlightDeckSection[] = ['overview', 'next_upgrade', 'ladder', 'protocols'];

/**
 * Protocol filter options for the lower section filter bar
 */
export const PROTOCOL_FILTERS: ProtocolFilter[] = ['below', 'at_baseline', 'all'];

export const PROTOCOL_FILTER_LABELS: Record<ProtocolFilter, string> = {
  below: 'Below Baseline',
  at_baseline: 'At Baseline',
  all: 'All',
};

/**
 * Protocol sort options
 */
export const PROTOCOL_SORTS: ProtocolSort[] = ['priority', 'pillar', 'effort', 'impact'];

export const PROTOCOL_SORT_LABELS: Record<ProtocolSort, string> = {
  priority: 'Priority',
  pillar: 'Pillar',
  effort: 'Effort',
  impact: 'Impact',
};

// ─────────────────────────────────────────────────────────────────
// Navigation Context — the shared "lens" that travels between views
// ─────────────────────────────────────────────────────────────────

/**
 * Navigation Context — the user's viewing lens that auto-carries across views.
 * These are the same params the Context Strip (FMA) annunciates.
 * Single source of truth for what is shareable across view transitions.
 *
 * View-local params (segment, protocolFilter, drawer, etc.) are intentionally
 * excluded — they stay behind when navigating to a different view.
 */
export interface NavigationContext {
  pillar?: string;
  focus?: FocusMode;
  timeframe?: Timeframe;
}

/**
 * Extract shared navigation context from current ViewState.
 * Only lens params are included; view-local state is intentionally dropped.
 */
export function extractNavigationContext(state: ViewState): NavigationContext {
  const ctx: NavigationContext = {};
  if (state.pillar) ctx.pillar = state.pillar;
  if (state.focus) ctx.focus = state.focus;
  if (state.timeframe) ctx.timeframe = state.timeframe;
  return ctx;
}

// ─────────────────────────────────────────────────────────────────
// View State — full URL state for a single view
// ─────────────────────────────────────────────────────────────────

/**
 * View state parameters stored in URL
 */
export interface ViewState {
  // Main View / Team View
  pillar?: string;         // Selected pillar filter
  focus?: FocusMode;       // Focus mode for recommendations
  timeframe?: Timeframe;   // Timeframe for sparklines
  showVitality?: boolean;  // Toggle Vitality layer visibility
  showLeverage?: boolean;  // Toggle Leverage/ROI mode (deprecated, use leverage)
  
  // Team View specific
  segment?: Segment;       // Filter by readiness state
  
  // Flight Deck (Service View) specific
  section?: FlightDeckSection; // Current section in Flight Deck
  protocol?: string;           // Expanded protocol ID
  q?: string;                  // Search within protocols/rules
  protocolFilter?: ProtocolFilter;  // Protocol filter (below / at_baseline / all)
  protocolSort?: ProtocolSort;      // Protocol sort (priority / pillar / effort / impact)
  
  // Evidence Drawer
  drawer?: string;         // Evidence drawer content (e.g., "service:abc:core:xyz")
  
  // Flight Manual Overlay (view-local, not NavigationContext)
  manual?: string;         // Manual target (e.g., "rulepack:ci_performance", "pillar:production_health", "legend:readiness")
  manualTab?: 'standard' | 'legend'; // Active manual tab
  manualQ?: string;        // Search query within the manual
  
  // Sorting
  sortBy?: string;         // Sort column for tables
  sortDir?: 'asc' | 'desc';
  
  // Search
  search?: string;         // Search query
}

/**
 * Parse URL search params into typed ViewState
 */
function parseViewState(params: URLSearchParams): ViewState {
  const state: ViewState = {};
  
  const pillar = params.get('pillar');
  if (pillar) state.pillar = pillar;
  
  const focus = params.get('focus') as FocusMode | null;
  if (focus && FOCUS_MODES.includes(focus)) state.focus = focus;
  
  const timeframe = params.get('timeframe') as Timeframe | null;
  if (timeframe && TIMEFRAMES.includes(timeframe)) state.timeframe = timeframe;
  
  const showVitality = params.get('vitality');
  if (showVitality !== null) state.showVitality = showVitality === 'true';
  
  // Legacy showLeverage (boolean toggle)
  const showLeverage = params.get('showLeverage');
  if (showLeverage !== null) state.showLeverage = showLeverage === 'true';
  
  // Team View: Segment filter
  const segment = params.get('segment') as Segment | null;
  if (segment && SEGMENTS.includes(segment)) state.segment = segment;
  
  // Flight Deck: Section navigation
  const section = params.get('section') as FlightDeckSection | null;
  if (section && FLIGHT_DECK_SECTIONS.includes(section)) state.section = section;
  
  // Flight Deck: Expanded protocol
  const protocol = params.get('protocol');
  if (protocol) state.protocol = protocol;
  
  // Flight Deck: Search within protocols/rules
  const q = params.get('q');
  if (q) state.q = q;

  // Flight Deck: Protocol filter/sort
  const protocolFilter = params.get('filter') as ProtocolFilter | null;
  if (protocolFilter && PROTOCOL_FILTERS.includes(protocolFilter)) state.protocolFilter = protocolFilter;

  const protocolSort = params.get('sort') as ProtocolSort | null;
  if (protocolSort && PROTOCOL_SORTS.includes(protocolSort)) state.protocolSort = protocolSort;
  
  const drawer = params.get('drawer');
  if (drawer) state.drawer = drawer;
  
  // Flight Manual overlay params
  const manual = params.get('manual');
  if (manual) state.manual = manual;
  
  const manualTab = params.get('manualTab') as 'standard' | 'legend' | null;
  if (manualTab === 'standard' || manualTab === 'legend') state.manualTab = manualTab;
  
  const manualQ = params.get('manualQ');
  if (manualQ) state.manualQ = manualQ;
  
  const sortBy = params.get('sortBy');
  if (sortBy) state.sortBy = sortBy;
  
  const sortDir = params.get('sortDir') as 'asc' | 'desc' | null;
  if (sortDir === 'asc' || sortDir === 'desc') state.sortDir = sortDir;
  
  const search = params.get('search');
  if (search) state.search = search;
  
  return state;
}

/**
 * Serialize ViewState to URL search params
 */
function serializeViewState(state: ViewState): URLSearchParams {
  const params = new URLSearchParams();
  
  if (state.pillar) params.set('pillar', state.pillar);
  if (state.focus) params.set('focus', state.focus);
  if (state.timeframe) params.set('timeframe', state.timeframe);
  if (state.showVitality !== undefined) params.set('vitality', String(state.showVitality));
  if (state.showLeverage !== undefined) params.set('showLeverage', String(state.showLeverage));
  if (state.segment) params.set('segment', state.segment);
  if (state.section) params.set('section', state.section);
  if (state.protocol) params.set('protocol', state.protocol);
  if (state.q) params.set('q', state.q);
  if (state.protocolFilter) params.set('filter', state.protocolFilter);
  if (state.protocolSort) params.set('sort', state.protocolSort);
  if (state.drawer) params.set('drawer', state.drawer);
  if (state.manual) params.set('manual', state.manual);
  if (state.manualTab) params.set('manualTab', state.manualTab);
  if (state.manualQ) params.set('manualQ', state.manualQ);
  if (state.sortBy) params.set('sortBy', state.sortBy);
  if (state.sortDir) params.set('sortDir', state.sortDir);
  if (state.search) params.set('search', state.search);
  
  return params;
}

/**
 * Options for useViewState hook
 */
export interface UseViewStateOptions {
  /** View-specific defaults. URL params always win over defaults. */
  defaults?: Partial<ViewState>;
}

/**
 * Hook for URL-driven view state management
 * All UI state is reflected in the URL for shareability and deep-linking
 * 
 * Views can provide their own defaults via the `defaults` parameter.
 * Priority: URL param > view default > global default
 * 
 * @example
 * // Mission Map (org view) - vitality OFF by default
 * const { showVitality } = useViewState({ defaults: { showVitality: false } });
 * 
 * // Squad Console (team view) - vitality ON by default
 * const { showVitality } = useViewState({ defaults: { showVitality: true } });
 */
export function useViewState(options?: UseViewStateOptions) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const defaults = options?.defaults;
  
  const state = useMemo(() => parseViewState(searchParams), [searchParams]);
  
  /**
   * Update specific state values (merges with existing)
   */
  const setState = useCallback((updates: Partial<ViewState>) => {
    setSearchParams(prev => {
      const current = parseViewState(prev);
      const next = { ...current, ...updates };
      
      // Remove undefined/null values
      Object.keys(next).forEach(key => {
        if (next[key as keyof ViewState] === undefined || next[key as keyof ViewState] === null) {
          delete next[key as keyof ViewState];
        }
      });
      
      return serializeViewState(next);
    }, { replace: true });
  }, [setSearchParams]);
  
  /**
   * Reset all state (clear URL params)
   */
  const resetState = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true });
  }, [setSearchParams]);
  
  /**
   * Open drawer, replacing current URL (no history entry)
   * Use for: opening drawer from card click (no back to "no drawer")
   */
  const openDrawerReplace = useCallback((contentId: string) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('drawer', contentId);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  /**
   * Open drawer, pushing new history entry (back works)
   * Use for: navigating between drawers (Focus Area → Evidence)
   */
  const openDrawerPush = useCallback((contentId: string) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('drawer', contentId);
      return next;
    }, { replace: false });
  }, [setSearchParams]);

  /**
   * Open evidence drawer with deep-link
   * @deprecated Use openDrawerReplace() or openDrawerPush() for explicit behavior
   */
  const openDrawer = useCallback((contentId: string) => {
    openDrawerReplace(contentId);
  }, [openDrawerReplace]);
  
  /**
   * Close evidence drawer
   */
  const closeDrawer = useCallback(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('drawer');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  /**
   * Open Flight Manual overlay to a specific target.
   * Adds manual params to URL — all other state is preserved.
   */
  const openManual = useCallback((target: string, tab?: 'standard' | 'legend') => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('manual', target);
      if (tab) {
        next.set('manualTab', tab);
      } else {
        next.delete('manualTab');
      }
      next.delete('manualQ');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  /**
   * Close Flight Manual overlay.
   * Removes ONLY manual params — all other URL state is preserved.
   */
  const closeManual = useCallback(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('manual');
      next.delete('manualTab');
      next.delete('manualQ');
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  
  /**
   * Navigate to a service's Flight Deck view.
   * Auto-carries NavigationContext (pillar, focus, timeframe) from the current URL.
   * View-local params are dropped. Explicit overrides win over auto-carried context.
   */
  const navigateToService = useCallback((serviceId: string, overrides?: Partial<ViewState>) => {
    const context = extractNavigationContext(parseViewState(searchParams));
    const merged = { ...context, ...overrides };
    const qs = serializeViewState(merged as ViewState).toString();
    navigate(`/service/${encodeURIComponent(serviceId)}${qs ? `?${qs}` : ''}`);
  }, [navigate, searchParams]);
  
  /**
   * Navigate to a team's Squad Console view.
   * Auto-carries NavigationContext (pillar, focus, timeframe) from the current URL.
   * View-local params are dropped. Explicit overrides win over auto-carried context.
   */
  const navigateToTeam = useCallback((teamId: string, overrides?: Partial<ViewState>) => {
    const context = extractNavigationContext(parseViewState(searchParams));
    const merged = { ...context, ...overrides };
    const qs = serializeViewState(merged as ViewState).toString();
    navigate(`/team/${encodeURIComponent(teamId)}${qs ? `?${qs}` : ''}`);
  }, [navigate, searchParams]);

  /**
   * Navigate to the Mission Map (org view).
   * Auto-carries NavigationContext (pillar, focus, timeframe) from the current URL.
   * Replaces all static <Link to="/"> back links.
   */
  const navigateToMissionMap = useCallback((overrides?: Partial<ViewState>) => {
    const context = extractNavigationContext(parseViewState(searchParams));
    const merged = { ...context, ...overrides };
    const qs = serializeViewState(merged as ViewState).toString();
    navigate(`/${qs ? `?${qs}` : ''}`);
  }, [navigate, searchParams]);
  
  return {
    state,
    setState,
    resetState,
    openDrawer,
    openDrawerReplace,
    openDrawerPush,
    closeDrawer,
    openManual,
    closeManual,
    navigateToService,
    navigateToTeam,
    navigateToMissionMap,
    
    // Convenience getters with defaults
    // Priority: URL param > view default > global default
    pillar: state.pillar,
    focus: state.focus,
    timeframe: state.timeframe ?? defaults?.timeframe ?? '7d',
    showVitality: state.showVitality ?? defaults?.showVitality ?? false,
    showLeverage: state.showLeverage ?? defaults?.showLeverage ?? false,
    segment: state.segment ?? 'all',
    section: state.section ?? 'overview', // Flight Deck default section
    protocol: state.protocol,              // Expanded protocol ID
    q: state.q ?? '',                      // Protocol/rule search
    protocolFilter: (state.protocolFilter ?? 'below') as ProtocolFilter,
    protocolSort: (state.protocolSort ?? 'priority') as ProtocolSort,
    drawerContent: state.drawer,
    isDrawerOpen: !!state.drawer,
    // Flight Manual overlay
    manualTarget: state.manual,
    manualTab: state.manualTab ?? 'standard',
    manualQ: state.manualQ ?? '',
    isManualOpen: !!state.manual,
    sortBy: state.sortBy ?? 'name',
    sortDir: state.sortDir ?? 'asc',
    search: state.search ?? '',
  };
}

// ─────────────────────────────────────────────────────────────────
// Drawer System Types (V2 - Truth vs Meaning Architecture)
// ─────────────────────────────────────────────────────────────────

/**
 * Drawer types - only two
 * - telemetry: Truth drawer (raw signals, data, evidence)
 * - brief: Meaning drawer (interpreted guidance, recommendations)
 */
export type DrawerType = 'telemetry' | 'brief';

/**
 * Telemetry drawer targets
 */
export type TelemetryTarget = 'rule' | 'protocol' | 'service';

/**
 * Brief drawer types
 */
export type BriefType = 'upgrade' | 'spotlight' | 'vitality' | 'closest-wins';

/**
 * Parsed drawer content structure
 */
export interface ParsedDrawer {
  type: DrawerType;
  target: TelemetryTarget | BriefType;
  id: string;
  /** For upgrade briefs: the recommendation type (e.g., REACH_BASELINE) */
  upgradeType?: string;
}

/**
 * Parse drawer content ID into structured data
 * 
 * URL Patterns:
 *   - telemetry:rule:{ruleId}
 *   - telemetry:protocol:{rulepackId}
 *   - telemetry:service:{serviceId}
 *   - brief:upgrade:{type}:{recommendationKey}
 *   - brief:spotlight:{spotlightId}
 *   - brief:vitality:{state}
 *   - brief:closest-wins:{scope}
 * 
 * Returns null for invalid patterns (NO FALLBACK)
 */
export function parseDrawerContent(content: string | undefined): ParsedDrawer | null {
  if (!content) return null;
  
  const parts = content.split(':');
  if (parts.length < 3) return null;
  
  const [type, target, ...rest] = parts;
  
  // Handle telemetry drawer
  if (type === 'telemetry') {
    const validTargets: TelemetryTarget[] = ['rule', 'protocol', 'service'];
    if (!validTargets.includes(target as TelemetryTarget)) return null;
    if (rest.length === 0) return null;
    
    return {
      type: 'telemetry',
      target: target as TelemetryTarget,
      id: rest.join(':'),
    };
  }
  
  // Handle brief drawer
  if (type === 'brief') {
    const validTargets: BriefType[] = ['upgrade', 'spotlight', 'vitality', 'closest-wins'];
    if (!validTargets.includes(target as BriefType)) return null;
    if (rest.length === 0) return null;
    
    // Handle upgrade: brief:upgrade:{type}:{key}
    if (target === 'upgrade' && rest.length >= 2) {
      return {
        type: 'brief',
        target: 'upgrade',
        upgradeType: rest[0],
        id: rest.slice(1).join(':'),
      };
    }
    
    return {
      type: 'brief',
      target: target as BriefType,
      id: rest.join(':'),
    };
  }
  
  // Invalid pattern - NO FALLBACK
  return null;
}

/**
 * Build drawer content ID from parts
 */
export function buildDrawerContent(
  drawerType: DrawerType,
  target: TelemetryTarget | BriefType,
  id: string,
  upgradeType?: string
): string {
  if (drawerType === 'brief' && target === 'upgrade' && upgradeType) {
    return `brief:upgrade:${upgradeType}:${id}`;
  }
  return `${drawerType}:${target}:${id}`;
}
