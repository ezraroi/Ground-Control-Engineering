// apps/web/src/components/manual/ManualNav.tsx
// Left pane: Protocol search, tree navigation, legend tab

import { useState, useMemo } from 'react';
import { Search, BookOpen, Lightbulb, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFlightManual, type ManualTarget } from '@/hooks/useFlightManual';
import { useProtocols, type SearchResult } from '@/hooks/useProtocols';

export function ManualNav() {
  const { currentTarget, currentTab, navigateManual, openManual } = useFlightManual();
  const { protocolTree, search } = useProtocols();
  const [searchQuery, setSearchQuery] = useState('');

  const searchResults = useMemo(
    () => search(searchQuery),
    [search, searchQuery],
  );

  const isStandardTab = currentTab === 'standard';
  const isLegendTab = currentTab === 'legend';

  return (
    <div className="flex flex-col h-full">
      {/* Search */}
      <div className="px-3 pt-3 pb-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search protocols…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={cn(
              'w-full pl-8 pr-3 py-1.5 text-sm rounded-md',
              'bg-muted/50 border border-border/50',
              'placeholder:text-muted-foreground/60',
              'focus:outline-hidden focus:ring-1 focus:ring-ring',
            )}
          />
        </div>
      </div>

      {/* Tab toggle */}
      <div className="flex px-3 pb-2 gap-1">
        <button
          onClick={() => {
            if (currentTarget) {
              openManual(currentTarget, 'standard');
            }
          }}
          className={cn(
            'flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors',
            isStandardTab ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Protocols
        </button>
        <button
          onClick={() => openManual({ type: 'legend', id: 'vocabulary' }, 'legend')}
          className={cn(
            'flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors',
            isLegendTab ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Lightbulb className="h-3.5 w-3.5" />
          Legend
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-1">
        {searchQuery.trim() ? (
          <SearchResultsList
            results={searchResults}
            onSelect={(target) => {
              setSearchQuery('');
              navigateManual(target);
            }}
          />
        ) : isStandardTab ? (
          <ProtocolTree
            tree={protocolTree}
            activeTarget={currentTarget}
            onSelect={navigateManual}
          />
        ) : null}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────

function SearchResultsList({
  results,
  onSelect,
}: {
  results: SearchResult[];
  onSelect: (target: ManualTarget) => void;
}) {
  if (results.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-xs text-muted-foreground">
        No matches found
      </div>
    );
  }

  return (
    <div className="space-y-0.5 py-1">
      {results.map((result) => (
        <button
          key={`${result.type}:${result.id}`}
          onClick={() => onSelect({ type: result.type, id: result.id })}
          className={cn(
            'w-full text-left px-3 py-1.5 rounded-md text-sm transition-colors',
            'hover:bg-muted',
          )}
        >
          <div className="font-medium text-foreground truncate">{result.label}</div>
          {result.parentLabel && (
            <div className="text-xs text-muted-foreground truncate">{result.parentLabel}</div>
          )}
        </button>
      ))}
    </div>
  );
}

function ProtocolTree({
  tree,
  activeTarget,
  onSelect,
}: {
  tree: Array<{ id: string; name: string; rulepacks: Array<{ id: string; name: string }> }>;
  activeTarget: ManualTarget | null;
  onSelect: (target: ManualTarget) => void;
}) {
  return (
    <div className="space-y-0.5 py-1">
      {tree.map((pillar) => (
        <PillarAccordion
          key={pillar.id}
          pillar={pillar}
          activeTarget={activeTarget}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

function PillarAccordion({
  pillar,
  activeTarget,
  onSelect,
}: {
  pillar: { id: string; name: string; rulepacks: Array<{ id: string; name: string }> };
  activeTarget: ManualTarget | null;
  onSelect: (target: ManualTarget) => void;
}) {
  const isPillarActive = activeTarget?.type === 'pillar' && activeTarget?.id === pillar.id;
  const hasActiveChild = activeTarget?.type === 'rulepack' &&
    pillar.rulepacks.some(rp => rp.id === activeTarget.id);
  const [isOpen, setIsOpen] = useState(isPillarActive || hasActiveChild);

  return (
    <div>
      {/* Pillar header */}
      <button
        onClick={() => {
          setIsOpen(!isOpen);
          onSelect({ type: 'pillar', id: pillar.id });
        }}
        className={cn(
          'w-full flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold uppercase tracking-wider transition-colors',
          isPillarActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <ChevronRight className={cn(
          'h-3 w-3 transition-transform shrink-0',
          isOpen && 'rotate-90',
        )} />
        <span className="truncate">{pillar.name}</span>
      </button>

      {/* Rulepack items */}
      {isOpen && (
        <div className="ml-4 space-y-0.5 mt-0.5">
          {pillar.rulepacks.map((rp) => {
            const isActive = activeTarget?.type === 'rulepack' && activeTarget?.id === rp.id;
            return (
              <button
                key={rp.id}
                onClick={() => onSelect({ type: 'rulepack', id: rp.id })}
                className={cn(
                  'w-full text-left px-2.5 py-1 rounded-md text-sm transition-colors truncate',
                  isActive ? 'bg-muted text-foreground font-medium' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
                )}
              >
                {rp.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
