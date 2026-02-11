// apps/web/src/components/shared/drawer-primitives.tsx
// Shared drawer primitives - state components and utilities

import React from 'react';
import { Loader2, AlertCircle, Target } from 'lucide-react';

// ─────────────────────────────────────────────────────────────────
// Section Component
// ─────────────────────────────────────────────────────────────────

interface DrawerSectionProps {
  title: string;
  children: React.ReactNode;
}

export function DrawerSection({ title, children }: DrawerSectionProps) {
  return (
    <div className="space-y-2">
      {title && (
        <h4 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
          {title}
        </h4>
      )}
      {children}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// State Components
// ─────────────────────────────────────────────────────────────────

interface DrawerLoadingStateProps {
  message: string;
}

export function DrawerLoadingState({ message }: DrawerLoadingStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
      <Loader2 className="h-8 w-8 animate-spin mb-3" />
      <p className="text-sm">{message}</p>
    </div>
  );
}

interface DrawerErrorStateProps {
  title: string;
  error: Error;
}

export function DrawerErrorState({ title, error }: DrawerErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <AlertCircle className="h-8 w-8 text-destructive mb-3" />
      <p className="text-sm font-medium mb-1">{title}</p>
      <p className="text-xs text-muted-foreground max-w-xs">
        {error.message}
      </p>
    </div>
  );
}

interface DrawerEmptyStateProps {
  message: string;
  icon?: React.ReactNode;
}

export function DrawerEmptyState({ message, icon }: DrawerEmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
      {icon ?? <Target className="h-8 w-8 mb-3 opacity-50" />}
      <p className="text-sm">{message}</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Trust Section (shared footer)
// ─────────────────────────────────────────────────────────────────

interface TrustSectionProps {
  timestamp?: string;
}

export function TrustSection({ timestamp }: TrustSectionProps) {
  return (
    <div className="pt-4 mt-4 border-t border-border/50">
      <p className="text-xs text-muted-foreground text-center">
        {timestamp ? `Data as of ${formatTimestamp(timestamp)}` : 'Ground Control telemetry'}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Utilities
// ─────────────────────────────────────────────────────────────────

export function formatTimestamp(ts: string): string {
  try {
    const date = new Date(ts);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;

    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (error) {
    console.warn('Failed to parse timestamp:', ts, error);
    return 'Invalid date';
  }
}
