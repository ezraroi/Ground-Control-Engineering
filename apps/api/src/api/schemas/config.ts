// apps/api/src/api/schemas/config.ts
// Config API schemas

import { z } from 'zod';

// Import from centralized enum source
import { BadgeTypeSchema } from '../../domain/schemas/enums.js';

// Pillar definition
export const PillarDefinitionSchema = z.object({
  id: z.string().describe('Pillar identifier'),
  name: z.string().describe('Display name'),
  description: z.string().optional().describe('Pillar description'),
});

export const ListPillarsResponseSchema = z.object({
  data: z.array(PillarDefinitionSchema),
});

// Rulepack definition
export const RulepackDefinitionSchema = z.object({
  id: z.string().describe('Rulepack identifier'),
  name: z.string().describe('Display name'),
  description: z.string().optional().describe('Rulepack description'),
  pillarId: z.string().describe('Parent pillar ID'),
  badgeType: BadgeTypeSchema.describe('Badge type'),
  ruleCount: z.number().int().describe('Number of rules in this rulepack'),
});

export const ListRulepacksResponseSchema = z.object({
  data: z.array(RulepackDefinitionSchema),
});

// ─────────────────────────────────────────────────────────────────
// Focus mode definition
// ─────────────────────────────────────────────────────────────────

export const FocusModeDefinitionSchema = z.object({
  id: z.string().describe('Focus mode identifier'),
  label: z.string().describe('Display label'),
  description: z.string().describe('Focus mode purpose'),
});

export const ListFocusModesResponseSchema = z.object({
  data: z.array(FocusModeDefinitionSchema),
});

// ─────────────────────────────────────────────────────────────────
// Vocabulary (init endpoint for enum labels in filter dropdowns)
// ─────────────────────────────────────────────────────────────────

const VocabularyEntrySchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
});

const TopicVocabularyEntrySchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  shortDescription: z.string(),
});

export const VocabularyResponseSchema = z.object({
  checkStatuses: z.array(VocabularyEntrySchema),
  upgradeTypes: z.array(VocabularyEntrySchema),
  readinessStates: z.array(VocabularyEntrySchema),
  circuitStates: z.array(VocabularyEntrySchema),
  coreStates: z.array(VocabularyEntrySchema),
  protocolStates: z.array(VocabularyEntrySchema),
  badgeTypes: z.array(VocabularyEntrySchema),
  impactLevels: z.array(VocabularyEntrySchema),
  effortLevels: z.array(VocabularyEntrySchema),
  coachingTopics: z.array(TopicVocabularyEntrySchema),
});
