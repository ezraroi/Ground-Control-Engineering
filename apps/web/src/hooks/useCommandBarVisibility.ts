// apps/web/src/hooks/useCommandBarVisibility.ts
// IntersectionObserver hook for tracking Command Bar (MCP) viewport visibility.
// Used by ViewShell to determine when the Context Strip (FMA) should appear.

import { useState, useEffect, type RefObject } from 'react';

/**
 * Tracks whether the referenced element is visible in the viewport.
 *
 * Uses IntersectionObserver with threshold 0 — any pixel visible = true.
 * Returns true initially (before the observer fires) to prevent
 * the Context Strip from flashing on mount.
 */
export function useCommandBarVisibility(ref: RefObject<HTMLDivElement | null>): boolean {
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
      },
      { threshold: 0 }
    );

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [ref]);

  return isVisible;
}
