// apps/web/src/lib/dynamic-icon.tsx
// OCP-compliant dynamic Lucide icon renderer
//
// Resolves a kebab-case icon name (from rulepack YAML config) to a lazily-loaded
// Lucide React component. Adding a new icon requires zero frontend changes —
// any valid Lucide icon name works automatically.

import { lazy, Suspense, memo } from 'react';
import type { LucideProps } from 'lucide-react';
import dynamicIconImports from 'lucide-react/dynamicIconImports';

type IconName = keyof typeof dynamicIconImports;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LazyIcon = React.LazyExoticComponent<React.ComponentType<any>>;

/**
 * Cache of lazily-created icon components.
 * Ensures each icon is only wrapped in lazy() once across the app lifetime.
 */
const iconCache = new Map<string, LazyIcon>();

function getLazyIcon(name: string): LazyIcon | undefined {
  if (iconCache.has(name)) {
    return iconCache.get(name);
  }

  const importFn = dynamicIconImports[name as IconName];
  if (!importFn) {
    return undefined;
  }

  const Icon = lazy(importFn);
  iconCache.set(name, Icon);
  return Icon;
}

interface LucideIconProps extends Omit<LucideProps, 'ref'> {
  /** Kebab-case Lucide icon name (e.g., 'cloud', 'shield', 'flask-conical') */
  name: string;
}

/**
 * LucideIcon — renders any Lucide icon by its kebab-case name.
 *
 * Icons are lazily loaded and cached. The name comes from backend config (YAML),
 * so the frontend never needs updating when new icons are configured.
 *
 * Returns null if the icon name is not a valid Lucide icon — no fallback.
 * Invalid names indicate a config error that should be fixed at the source.
 */
export const LucideIcon = memo(function LucideIcon({ name, ...props }: LucideIconProps) {
  const IconComponent = getLazyIcon(name);

  if (!IconComponent) {
    return null;
  }

  return (
    <Suspense>
      <IconComponent {...props} />
    </Suspense>
  );
});
