// apps/web/src/lib/collector-icons.ts
// Collector icon mapping for Evidence Drawer
// OCP-compliant: Frontend maps collector names to icons with fallback

import {
  Brain,
  Workflow,
  HelpCircle,
  type LucideIcon,
} from 'lucide-react';
import {
  SiDatadog,
  SiGitlab,
} from '@icons-pack/react-simple-icons';
import type { ComponentType, SVGProps } from 'react';

// Union type for both Lucide and Simple Icons
type IconComponent = LucideIcon | ComponentType<SVGProps<SVGSVGElement>>;

/**
 * Map of collector context keys to icons
 * Brand icons from Simple Icons for recognizable collectors
 * Lucide icons for generic/internal collectors
 */
const COLLECTOR_ICONS: Record<string, IconComponent> = {
  // Brand icons (Simple Icons) - instantly recognizable
  datadog: SiDatadog,       // Official DataDog dog logo
  git: SiGitlab,            // GitLab logo (git provider)
  gitops: SiGitlab,         // GitLab logo (uses same git provider)
  ci: SiGitlab,             // GitLab CI pipelines

  // Generic icons (Lucide) - for internal/custom collectors
  sonic: Brain,             // Internal testing framework
  backstage: Workflow,      // Backstage catalog
};

/**
 * Get the icon component for a collector
 * Returns fallback icon if collector is unknown or undefined
 */
export function getCollectorIcon(collector?: string): IconComponent {
  if (!collector) {
    console.warn('getCollectorIcon called with empty collector');
    return HelpCircle;
  }
  
  const normalizedKey = collector.toLowerCase();
  const icon = COLLECTOR_ICONS[normalizedKey];
  
  if (!icon) {
    console.warn(`Unknown collector type: "${collector}" - using fallback icon. Known collectors: ${Object.keys(COLLECTOR_ICONS).join(', ')}`);
    return HelpCircle;
  }
  
  return icon;
}

/**
 * Map of collector context keys to human-readable labels
 */
const COLLECTOR_LABELS: Record<string, string> = {
  datadog: 'DataDog',
  git: 'GitLab',
  gitops: 'GitLab',
  ci: 'GitLab CI',
  sonic: 'Sonic',
  backstage: 'Backstage',
};

/**
 * Get the human-readable label for a collector
 * Returns the collector key itself if no label is defined, undefined if collector is empty
 */
export function getCollectorLabel(collector?: string): string | undefined {
  if (!collector) {
    console.warn('getCollectorLabel called with empty collector');
    return undefined;
  }
  
  const normalizedKey = collector.toLowerCase();
  const label = COLLECTOR_LABELS[normalizedKey];
  
  if (!label) {
    console.warn(`Unknown collector type: "${collector}" - using raw value as label. Known collectors: ${Object.keys(COLLECTOR_LABELS).join(', ')}`);
    return collector;
  }
  
  return label;
}
