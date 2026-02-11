// apps/web/src/components/shared/DrawerServicesList.tsx
// Generic services list component for drawers with accordion, search, pagination, team grouping

import React, { useState, useEffect } from 'react';
import { ChevronDown, ChevronRight, Loader2, ArrowRight } from 'lucide-react';
import { DrawerSection } from './drawer-primitives';

const SERVICES_PAGE_SIZE = 30;

// ─────────────────────────────────────────────────────────────────
// Base service item interface - drawers extend this
// ─────────────────────────────────────────────────────────────────

export interface BaseServiceItem {
  serviceId: string;
  serviceName: string;
  teamId: string;
  teamName: string;
}

// ─────────────────────────────────────────────────────────────────
// Service Row Component
// ─────────────────────────────────────────────────────────────────

interface ServiceRowProps<T extends BaseServiceItem> {
  service: T;
  onNavigateToService: (serviceId: string) => void;
  renderStatus?: (service: T) => React.ReactNode;
  renderSubtitle?: (service: T) => React.ReactNode;
}

export function DrawerServiceRow<T extends BaseServiceItem>({
  service,
  onNavigateToService,
  renderStatus,
  renderSubtitle,
}: ServiceRowProps<T>) {
  return (
    <div className="flex items-center justify-between w-full p-2 rounded-lg border border-border bg-background/50 hover:bg-secondary/30 transition-colors">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm truncate">{service.serviceName}</span>
          {renderStatus?.(service)}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{service.teamName}</span>
          {renderSubtitle && (
            <>
              <span>·</span>
              {renderSubtitle(service)}
            </>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => onNavigateToService(service.serviceId)}
        className="flex items-center gap-1 text-xs text-primary hover:underline shrink-0"
      >
        Open Flight Deck
        <ArrowRight className="h-3 w-3" />
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Data hook result interface
// ─────────────────────────────────────────────────────────────────

export interface ServicesDataResult<T extends BaseServiceItem> {
  items: T[];
  pagination: {
    total: number;
    offset: number;
    limit: number;
  };
}

export interface UseServicesHookResult<T extends BaseServiceItem> {
  data: ServicesDataResult<T> | undefined;
  isLoading: boolean;
  error: Error | null;
}

// ─────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────

interface DrawerServicesListProps<T extends BaseServiceItem> {
  /** Title for the section header */
  title?: string;
  /** Hook to fetch services data - called with (enabled, offset, searchQuery) */
  useServicesData: (params: {
    enabled: boolean;
    limit: number;
    offset: number;
    q: string | undefined;
  }) => UseServicesHookResult<T>;
  /** Navigate to service handler */
  onNavigateToService: (serviceId: string) => void;
  /** Custom status renderer for each row */
  renderStatus?: (service: T) => React.ReactNode;
  /** Custom subtitle renderer for each row */
  renderSubtitle?: (service: T) => React.ReactNode;
  /** Custom row renderer (overrides default) */
  renderRow?: (service: T, onNavigate: (serviceId: string) => void) => React.ReactNode;
  /** Whether accordion starts open */
  defaultOpen?: boolean;
}

export function DrawerServicesList<T extends BaseServiceItem>({
  title = 'Affected Services',
  useServicesData,
  onNavigateToService,
  renderStatus,
  renderSubtitle,
  renderRow,
  defaultOpen = false,
}: DrawerServicesListProps<T>) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [searchQ, setSearchQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [accumulated, setAccumulated] = useState<T[]>([]);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchQ), 300);
    return () => clearTimeout(t);
  }, [searchQ]);

  // Reset on search change
  useEffect(() => {
    if (searchQ !== debouncedQ) {
      setOffset(0);
      setAccumulated([]);
    }
  }, [searchQ, debouncedQ]);

  // Fetch data
  const { data, isLoading, error } = useServicesData({
    enabled: isOpen,
    limit: SERVICES_PAGE_SIZE,
    offset,
    q: debouncedQ || undefined,
  });

  // Accumulate items for pagination
  useEffect(() => {
    if (!data?.items) return;
    if (offset === 0) {
      setAccumulated(data.items);
    } else {
      setAccumulated((prev) => [...prev, ...data.items]);
    }
  }, [data?.items, offset]);

  const total = data?.pagination?.total ?? 0;
  const items = offset === 0 && data?.items ? data.items : accumulated;
  const hasMore = items.length < total;

  // Group by team
  const groupedByTeam = items.reduce<Record<string, T[]>>((acc, s) => {
    const key = s.teamName || s.teamId || '(no team)';
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, {});

  return (
    <DrawerSection title="">
      <div className="rounded-lg border border-border bg-secondary/20 overflow-hidden">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="flex w-full items-center justify-between px-3 py-3 text-left hover:bg-secondary/40 transition-colors"
        >
          <span className="text-sm font-medium">{title}</span>
          <span className="text-xs text-muted-foreground">
            {total > 0 ? `(${total})` : ''}
          </span>
          {isOpen ? (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          )}
        </button>

        {isOpen && (
          <div className="border-t border-border px-3 py-3 space-y-3 bg-secondary/10">
            <p className="text-xs text-muted-foreground">
              Search, then open a service to act.
            </p>
            <input
              type="search"
              placeholder="Search by service or team..."
              value={searchQ}
              onChange={(e) => {
                setSearchQ(e.target.value);
                setOffset(0);
              }}
              className="w-full px-3 py-2 text-sm rounded-md border border-border bg-background"
            />

            {isLoading && offset === 0 ? (
              <div className="py-4 text-center text-muted-foreground text-sm">
                <Loader2 className="h-4 w-4 animate-spin inline-block mr-2" />
                Loading services...
              </div>
            ) : error ? (
              <div className="py-4 text-center text-destructive text-sm">
                Failed to load services
              </div>
            ) : items.length > 0 ? (
              <>
                {Object.entries(groupedByTeam).map(([teamName, teamServices]) => (
                  <div key={teamName} className="space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      {teamName}
                    </span>
                    {teamServices.map((service) =>
                      renderRow ? (
                        <React.Fragment key={service.serviceId}>
                          {renderRow(service, onNavigateToService)}
                        </React.Fragment>
                      ) : (
                        <DrawerServiceRow
                          key={service.serviceId}
                          service={service}
                          onNavigateToService={onNavigateToService}
                          renderStatus={renderStatus}
                          renderSubtitle={renderSubtitle}
                        />
                      )
                    )}
                  </div>
                ))}
                {hasMore && (
                  <button
                    type="button"
                    onClick={() => setOffset((o) => o + SERVICES_PAGE_SIZE)}
                    className="w-full py-2 text-sm text-muted-foreground hover:text-foreground border border-border rounded-md"
                  >
                    Load more
                  </button>
                )}
                <p className="text-xs text-muted-foreground text-center">
                  Showing {items.length} of {total} services
                </p>
              </>
            ) : (
              <p className="py-4 text-center text-muted-foreground text-sm">
                No affected services found
              </p>
            )}
          </div>
        )}
      </div>
    </DrawerSection>
  );
}

export default DrawerServicesList;
