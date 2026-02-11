// apps/web/src/components/drawers/DrawerShell.tsx
// DRY drawer shell - shared infrastructure for all drawers

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DrawerShellProps {
  /** Drawer title displayed in header */
  title: string;
  /** Icon displayed next to title */
  icon: LucideIcon;
  /** Optional subtitle displayed below title */
  subtitle?: string;
  /** Drawer content */
  children: React.ReactNode;
  /** Handler called when drawer should close */
  onClose: () => void;
  /** Optional additional className for the drawer panel */
  className?: string;
}

/**
 * DrawerShell - Shared drawer infrastructure
 * 
 * Single source of truth for:
 * - Backdrop overlay with click-to-close
 * - Slide-in panel from right
 * - Header with icon, title, subtitle, close button
 * - Scrollable content area
 * - Keyboard handling (Escape to close)
 * - Body scroll lock when open
 */
export function DrawerShell({ 
  title, 
  icon: Icon, 
  subtitle, 
  children, 
  onClose,
  className,
}: DrawerShellProps) {
  const drawerRef = useRef<HTMLDivElement>(null);

  // Keyboard handling - close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Body scroll lock when open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-background/80 backdrop-blur-xs z-40"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer panel */}
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        className={cn(
          'fixed right-0 top-0 h-full w-full max-w-lg',
          'bg-card border-l border-border shadow-xl',
          'z-50 overflow-hidden',
          'animate-in slide-in-from-right duration-200',
          className
        )}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-3 min-w-0">
            <Icon className="h-5 w-5 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 id="drawer-title" className="text-lg font-semibold truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs text-muted-foreground truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-md hover:bg-secondary transition-colors shrink-0"
            aria-label="Close drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="overflow-y-auto h-[calc(100%-4rem)] p-6">
          {children}
        </div>
      </div>
    </>
  );
}
