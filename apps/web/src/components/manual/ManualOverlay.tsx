// apps/web/src/components/manual/ManualOverlay.tsx
// Flight Manual HUD overlay — centered, master-detail split pane

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFlightManual } from '@/hooks/useFlightManual';
import { useProtocols } from '@/hooks/useProtocols';
import { ManualNav } from './ManualNav';
import { ManualContent } from './ManualContent';

export function ManualOverlay() {
  const { isOpen, currentTarget, closeManual } = useFlightManual();
  const { isLoading } = useProtocols();
  const overlayRef = useRef<HTMLDivElement>(null);

  // Body scroll lock
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [isOpen]);

  // Focus trap: focus overlay on open
  useEffect(() => {
    if (isOpen && overlayRef.current) {
      overlayRef.current.focus();
    }
  }, [isOpen]);

  // Esc to close
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeManual();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isOpen, closeManual]);

  if (!isOpen || !currentTarget) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-background/60 backdrop-blur-sm z-50"
        onClick={closeManual}
        aria-hidden="true"
      />

      {/* Overlay panel */}
      <div
        ref={overlayRef}
        role="dialog"
        aria-modal="true"
        aria-label="Flight Manual"
        tabIndex={-1}
        className={cn(
          'fixed inset-0 z-50 flex items-center justify-center pointer-events-none',
        )}
      >
        <div
          className={cn(
            'pointer-events-auto',
            'w-[85vw] max-w-[1400px] h-[80vh] max-h-[900px]',
            'bg-card border border-border rounded-lg shadow-2xl',
            'flex overflow-hidden',
            'animate-in fade-in zoom-in-95 duration-200',
          )}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Left pane: Navigation */}
          <div className="w-[280px] min-w-[240px] border-r border-border flex flex-col">
            <ManualNav />
          </div>

          {/* Right pane: Content */}
          <div className="flex-1 flex flex-col min-w-0">
            {/* Header bar */}
            <div className="flex items-center justify-between px-6 py-3 border-b border-border shrink-0">
              <h2 className="text-sm font-semibold text-foreground tracking-wide uppercase">
                Flight Manual
              </h2>
              <button
                onClick={closeManual}
                className="p-1.5 rounded-md hover:bg-muted transition-colors"
                aria-label="Close Flight Manual"
              >
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>

            {/* Content area */}
            <div className="flex-1 overflow-y-auto p-6">
              {isLoading ? (
                <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
                  Loading protocols…
                </div>
              ) : (
                <ManualContent target={currentTarget} />
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
