// apps/web/src/components/service/cockpit/InstrumentClusterRow.tsx
// V3.1 Flight Deck - Instrument Cluster Row layout container
// Provides single-open popover management for cockpit indicators

import { createContext, useContext, useState, useCallback } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

// ─────────────────────────────────────────────────────────────────
// Popover context — ensures only one cockpit popover is open at a time
// ─────────────────────────────────────────────────────────────────

interface InstrumentPopoverContext {
  /** ID of the currently open popover (null if none) */
  openId: string | null;
  /** Set the open popover ID (pass null to close all) */
  setOpenId: (id: string | null) => void;
}

const InstrumentPopoverCtx = createContext<InstrumentPopoverContext>({
  openId: null,
  setOpenId: () => {},
});

/**
 * Hook for cockpit indicator components to participate in single-open management.
 * Returns { isOpen, open, close, toggle } scoped to the given indicator ID.
 */
export function useInstrumentPopover(indicatorId: string) {
  const { openId, setOpenId } = useContext(InstrumentPopoverCtx);
  const isOpen = openId === indicatorId;

  const open = useCallback(() => setOpenId(indicatorId), [indicatorId, setOpenId]);
  const close = useCallback(() => {
    if (openId === indicatorId) {
      setOpenId(null);
    }
  }, [indicatorId, openId, setOpenId]);
  const toggle = useCallback(() => setOpenId(isOpen ? null : indicatorId), [indicatorId, isOpen, setOpenId]);

  return { isOpen, open, close, toggle };
}

// ─────────────────────────────────────────────────────────────────
// Layout component
// ─────────────────────────────────────────────────────────────────

interface InstrumentClusterRowProps {
  children: ReactNode;
  className?: string;
}

/**
 * InstrumentClusterRow - Three-column layout for instrument clusters
 * 
 * Layout:
 * | Circuits (grows) | Cores (grows) | Trajectory (fixed ~150px) |
 * 
 * Clusters are separated by subtle vertical dividers.
 * Provides popover context so only one indicator popover is open at a time.
 */
export function InstrumentClusterRow({ children, className }: InstrumentClusterRowProps) {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <InstrumentPopoverCtx.Provider value={{ openId, setOpenId }}>
      <div
        className={cn(
          'flex items-stretch gap-6',
          'divide-x divide-border/30',
          className
        )}
      >
        {children}
      </div>
    </InstrumentPopoverCtx.Provider>
  );
}

export default InstrumentClusterRow;
