// apps/web/src/hooks/useManualDiscovery.ts
// Tracks whether the user has opened the Flight Manual at least once.
// Reactively watches isManualOpen — auto-marks discovered when the manual
// opens from ANY entry point (CommandBar, ManualEntryLink, AchievementBadge).
// Uses localStorage so the state persists across sessions + syncs across tabs.

import { useState, useEffect } from 'react';
import { useViewState } from './useViewState';

const STORAGE_KEY = 'gc:manual:discovered';

export function useManualDiscovery() {
  const { isManualOpen } = useViewState();

  const [discovered, setDiscovered] = useState(() =>
    localStorage.getItem(STORAGE_KEY) === 'true'
  );

  // Auto-mark discovered when the manual opens from any entry point
  useEffect(() => {
    if (isManualOpen && !discovered) {
      localStorage.setItem(STORAGE_KEY, 'true');
      setDiscovered(true);
    }
  }, [isManualOpen, discovered]);

  // Cross-tab sync via StorageEvent
  useEffect(() => {
    const handler = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setDiscovered(e.newValue === 'true');
      }
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }, []);

  return { isUndiscovered: !discovered };
}
