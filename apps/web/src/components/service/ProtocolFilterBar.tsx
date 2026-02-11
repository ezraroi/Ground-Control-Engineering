// apps/web/src/components/service/ProtocolFilterBar.tsx
// Filter bar for the protocol workbench — filter tabs + sort dropdown

import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  PROTOCOL_FILTERS,
  PROTOCOL_FILTER_LABELS,
  PROTOCOL_SORTS,
  PROTOCOL_SORT_LABELS,
} from '@/hooks/useViewState';
import type { ProtocolFilter, ProtocolSort } from '@ground-control/shared';

interface ProtocolFilterBarProps {
  filter: ProtocolFilter;
  sort: ProtocolSort;
  onFilterChange: (filter: ProtocolFilter) => void;
  onSortChange: (sort: ProtocolSort) => void;
  className?: string;
}

/**
 * ProtocolFilterBar — horizontal filter tabs + sort dropdown
 *
 * Filter tabs: Below Baseline (default) | At Baseline | All
 * Sort dropdown: Priority (default), Pillar, Effort, Impact
 */
export function ProtocolFilterBar({
  filter,
  sort,
  onFilterChange,
  onSortChange,
  className,
}: ProtocolFilterBarProps) {
  return (
    <div className={cn('flex items-center justify-between', className)}>
      {/* Filter tabs */}
      <div className="flex items-center gap-1">
        {PROTOCOL_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => onFilterChange(f)}
            className={cn(
              'px-3 py-1.5 text-sm rounded-md transition-colors',
              filter === f
                ? 'bg-[hsl(var(--gc-flight-ready))]/15 text-[hsl(var(--gc-flight-ready))] font-medium'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50',
            )}
          >
            {PROTOCOL_FILTER_LABELS[f]}
          </button>
        ))}
      </div>

      {/* Sort select */}
      <Select value={sort} onValueChange={v => onSortChange(v as ProtocolSort)}>
        <SelectTrigger className="w-auto border-none bg-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/50">
          <span className="text-sm">Sort:</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {PROTOCOL_SORTS.map(s => (
            <SelectItem key={s} value={s}>{PROTOCOL_SORT_LABELS[s]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export default ProtocolFilterBar;
