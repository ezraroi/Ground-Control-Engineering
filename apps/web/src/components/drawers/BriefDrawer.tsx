// apps/web/src/components/drawers/BriefDrawer.tsx
// Brief Drawer - Polymorphic drawer for interpreted guidance (MEANING)
// Routes to appropriate brief content based on type

import React from 'react';
import { Rocket, Target, HeartPulse, CheckCircle2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useViewState, type BriefType } from '@/hooks/useViewState';
import { DrawerShell } from './DrawerShell';
import { UpgradeBrief } from './briefs/UpgradeBrief';
import { SpotlightBrief } from './briefs/SpotlightBrief';
import { VitalityBrief } from './briefs/VitalityBrief';
import { ClosestWinsBrief } from './briefs/ClosestWinsBrief';

interface BriefConfig {
  title: string;
  icon: LucideIcon;
  subtitle?: string;
}

// Strict mapping - if not in map, return null
const BRIEF_CONFIG: Record<BriefType, BriefConfig> = {
  'upgrade': { 
    title: 'Upgrade Advisory', 
    icon: Rocket, 
    subtitle: 'Recommended by Ground Control',
  },
  'spotlight': { 
    title: 'Mission Focus', 
    icon: Target, 
    subtitle: 'Org-wide priority',
  },
  'vitality': { 
    title: 'Vitality Status', 
    icon: HeartPulse, 
    // Subtitle computed dynamically
  },
  'closest-wins': { 
    title: 'Closest Wins', 
    icon: CheckCircle2, 
    // Subtitle computed dynamically
  },
};

interface BriefDrawerProps {
  /** Brief type to display */
  briefType: BriefType;
  /** Brief ID (varies by type) */
  briefId: string;
  /** Upgrade type (for upgrade briefs) */
  upgradeType?: string;
}

/**
 * BriefDrawer - Polymorphic drawer showing interpreted guidance (MEANING)
 * 
 * Routes to appropriate content component based on briefType.
 * Uses DrawerShell for consistent structure (DRY).
 * Altitude context (org/team/service) is derived from the route by child hooks.
 * 
 * URL Patterns:
 *   - brief:upgrade:{type}:{recommendationKey}
 *   - brief:spotlight:{spotlightId}
 *   - brief:vitality:{state}
 *   - brief:closest-wins:{scope}
 */
export function BriefDrawer({ briefType, briefId, upgradeType }: BriefDrawerProps) {
  const { closeDrawer } = useViewState();
  
  // NO FALLBACK - invalid type = no render
  const config = BRIEF_CONFIG[briefType];
  if (!config) return null;
  
  const { title, icon, subtitle } = config;
  
  return (
    <DrawerShell
      title={title}
      icon={icon}
      subtitle={subtitle}
      onClose={closeDrawer}
    >
      <BriefContent 
        briefType={briefType} 
        briefId={briefId} 
        upgradeType={upgradeType}
      />
    </DrawerShell>
  );
}

// ─────────────────────────────────────────────────────────────────
// Brief Content Router
// ─────────────────────────────────────────────────────────────────

interface BriefContentProps {
  briefType: BriefType;
  briefId: string;
  upgradeType?: string;
}

function BriefContent({ briefType, briefId, upgradeType }: BriefContentProps) {
  switch (briefType) {
    case 'upgrade':
      return (
        <UpgradeBrief 
          recommendationKey={briefId} 
          recommendationType={upgradeType}
        />
      );
    
    case 'spotlight':
      return (
        <SpotlightBrief spotlightId={briefId} />
      );
    
    case 'vitality':
      return (
        <VitalityBrief 
          state={briefId as 'degrading' | 'down'} 
        />
      );
    
    case 'closest-wins':
      return (
        <ClosestWinsBrief />
      );
  }
}
