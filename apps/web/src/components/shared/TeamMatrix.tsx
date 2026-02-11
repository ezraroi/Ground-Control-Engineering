// apps/web/src/components/shared/TeamMatrix.tsx
// V2 Team Matrix - Scrollable grid of team rows with sorting
// Cultural focus: No score sorting, default to Name (A-Z)

import { useState, useMemo } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TeamRow, TeamRowCompact } from './TeamRow';
import { useViewState } from '@/hooks/useViewState';
import type { TeamReadinessEntry } from '@ground-control/shared';
import type { ReadinessDistribution } from './ReadinessSpine';

// Anti-surveillance: only Name (default) and Closest Wins (progress-oriented)
type SortField = 'name' | 'closestWins';
type SortDir = 'asc' | 'desc';

interface TeamMatrixProps {
  /** Team data from mission-map/teams endpoint */
  teams: TeamReadinessEntry[];
  /** Variant: 'full' shows all columns, 'compact' for sidebar */
  variant?: 'full' | 'compact';
  /** Maximum height before scroll */
  maxHeight?: string;
  /** Additional className */
  className?: string;
}

/**
 * Team Matrix component
 * Sortable, filterable grid of teams
 * Default sort: Name (A-Z) - never "worst-first"
 */
export function TeamMatrix({
  teams,
  variant = 'full',
  maxHeight = '600px',
  className,
}: TeamMatrixProps) {
  const { search, setState } = useViewState();
  // Default to Name, ascending (A-Z) - cultural choice
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // V2: Use real data from API instead of computing approximations
  const teamsWithMetrics = useMemo(() => {
    return teams.map(team => ({
      ...team,
      // V2: Real data from API
      closestWins: team.closestWinsCount,
      coverage: team.coveragePct,
      distribution: team.readinessDistribution,
    }));
  }, [teams]);

  // Filter by search
  const filteredTeams = useMemo(() => {
    if (!search) return teamsWithMetrics;
    const q = search.toLowerCase();
    return teamsWithMetrics.filter(t => 
      t.teamName.toLowerCase().includes(q) ||
      t.teamId.toLowerCase().includes(q)
    );
  }, [teamsWithMetrics, search]);

  // Sort teams - no score sorting, only coaching-friendly fields
  const sortedTeams = useMemo(() => {
    const sorted = [...filteredTeams].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'name':
          cmp = a.teamName.localeCompare(b.teamName);
          break;
        case 'closestWins':
          cmp = a.closestWins - b.closestWins;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [filteredTeams, sortField, sortDir]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // Default: name asc, numbers desc (show highest first)
      setSortDir(field === 'name' ? 'asc' : 'desc');
    }
  };

  if (variant === 'compact') {
    return (
      <TeamMatrixCompact
        teams={sortedTeams}
        search={search}
        onSearchChange={(value) => setState({ search: value || undefined })}
        className={className}
        maxHeight={maxHeight}
      />
    );
  }

  return (
    <div className={cn('flex flex-col', className)}>
      {/* Header with sort controls */}
      <div className="flex items-center gap-4 px-4 py-2 border-b border-border bg-card/50">
        {/* Search */}
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search teams..."
            value={search}
            onChange={(e) => setState({ search: e.target.value || undefined })}
            className="w-full pl-9 pr-4 py-1.5 text-sm rounded-md bg-secondary/50 border border-border focus:outline-hidden focus:ring-2 focus:ring-ring"
          />
        </div>

        {/* Sort controls - coaching-friendly only */}
        <div className="flex items-center gap-2">
          <SortButton
            label="Name"
            field="name"
            currentField={sortField}
            currentDir={sortDir}
            onClick={() => toggleSort('name')}
          />
          <SortButton
            label="Closest Wins"
            field="closestWins"
            currentField={sortField}
            currentDir={sortDir}
            onClick={() => toggleSort('closestWins')}
          />
        </div>

        {/* Result count */}
        <span className="text-sm text-muted-foreground">
          {sortedTeams.length} team{sortedTeams.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Team rows */}
      <div
        className="overflow-y-auto space-y-2 p-4"
        style={{ maxHeight }}
      >
        {sortedTeams.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            {search ? 'No teams match your search' : 'No teams available'}
          </div>
        ) : (
          sortedTeams.map(team => (
            <TeamRow
              key={team.teamId}
              team={team}
              closestWins={team.closestWins}
              coverage={team.coverage}
              readinessDistribution={team.distribution}
              momentum={team.momentum}
            />
          ))
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────

interface SortButtonProps {
  label: string;
  field: SortField;
  currentField: SortField;
  currentDir: SortDir;
  onClick: () => void;
}

function SortButton({ label, field, currentField, currentDir, onClick }: SortButtonProps) {
  const isActive = currentField === field;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-1 px-2 py-1 text-xs rounded',
        'transition-colors',
        isActive
          ? 'bg-primary/20 text-primary'
          : 'text-muted-foreground hover:bg-secondary/50'
      )}
    >
      {label}
      {isActive ? (
        currentDir === 'asc' ? (
          <ArrowUp className="h-3 w-3" />
        ) : (
          <ArrowDown className="h-3 w-3" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-50" />
      )}
    </button>
  );
}

/**
 * Compact variant for sidebars
 */
interface TeamMatrixCompactProps {
  teams: Array<TeamReadinessEntry & { closestWins: number; coverage: number; distribution: ReadinessDistribution }>;
  search: string;
  onSearchChange: (value: string) => void;
  maxHeight?: string;
  className?: string;
}

function TeamMatrixCompact({
  teams,
  search,
  onSearchChange,
  maxHeight = '400px',
  className,
}: TeamMatrixCompactProps) {
  return (
    <div className={cn('flex flex-col', className)}>
      {/* Search */}
      <div className="relative px-3 py-2">
        <Search className="absolute left-6 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <input
          type="text"
          placeholder="Search teams..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full pl-9 pr-4 py-1.5 text-sm rounded-md bg-secondary/50 border border-border focus:outline-hidden focus:ring-2 focus:ring-ring"
        />
      </div>

      {/* Compact rows */}
      <div
        className="overflow-y-auto px-2"
        style={{ maxHeight }}
      >
        {teams.map(team => {
          const total = team.distribution.flightReady + team.distribution.preFlight + team.distribution.telemetryMissing;
          const readyPct = total > 0 ? (team.distribution.flightReady / total) * 100 : 0;

          return (
            <TeamRowCompact
              key={team.teamId}
              teamId={team.teamId}
              teamName={team.teamName}
              serviceCount={team.serviceCount}
              closestWins={team.closestWins}
              readyPct={readyPct}
            />
          );
        })}
      </div>
    </div>
  );
}

// V2: Removed toReadinessDistribution and computeCoachingMetrics
// These are now computed server-side and returned in TeamReadinessEntry

export default TeamMatrix;
