// apps/api/src/api/schemas/config.ts
// Config API schemas — response contracts for /config endpoints

import { z } from 'zod';

// Import from centralized enum source
import { BadgeTypeSchema } from '../../domain/schemas/enums.js';

// ─────────────────────────────────────────────────────────────────
// Pillar definition
// ─────────────────────────────────────────────────────────────────

export const PillarDefinitionSchema = z.object({
  id: z.string().describe('Pillar identifier'),
  name: z.string().describe('Display name'),
  description: z.string().describe('Pillar description — required for Flight Manual'),
});

export const ListPillarsResponseSchema = z.object({
  data: z.array(PillarDefinitionSchema),
});

// ─────────────────────────────────────────────────────────────────
// Rulepack definition — extended for Flight Manual protocol tree
// ─────────────────────────────────────────────────────────────────

const RuleLinkResponseSchema = z.object({
  title: z.string(),
  url: z.string(),
  icon: z.string().optional(),
  description: z.string().optional(),
});

const SignalSourceSchema = z.object({
  contextKey: z.string(),
  label: z.string(),
});

const ProtocolCheckMetaSchema = z.object({
  ruleId: z.string(),
  checkName: z.string(),
  windowType: z.enum(['STATIC', 'ROLLING']),
  signalSource: z.string(),
});

const BadgeSemanticsSchema = z.object({
  type: BadgeTypeSchema,
  passDescription: z.string(),
  notMetDescription: z.string(),
  blockedDescription: z.string(),
});

const VitalityThresholdsResponseSchema = z.object({
  degradingAfterHours: z.number(),
  downAfterHours: z.number(),
});

const ProtocolEvaluationSchema = z.object({
  achievementType: z.enum(['CORE', 'CIRCUIT']),
  signalSources: z.array(SignalSourceSchema),
  checks: z.array(ProtocolCheckMetaSchema),
  badgeSemantics: BadgeSemanticsSchema,
  vitalityThresholds: VitalityThresholdsResponseSchema.optional(),
});

const GatekeeperBadgeResponseSchema = z.object({
  type: z.literal('GATEKEEPER'),
  baseline: z.enum(['PASS', 'NONE']),
});

const LadderThresholdsResponseSchema = z.object({
  gold: z.number(),
  silver: z.number(),
  bronze: z.number(),
});

const LadderBadgeResponseSchema = z.object({
  type: z.literal('LADDER'),
  baseline: z.enum(['NONE', 'BRONZE', 'SILVER', 'GOLD']),
  thresholds: LadderThresholdsResponseSchema,
});

const BadgeConfigResponseSchema = z.discriminatedUnion('type', [
  GatekeeperBadgeResponseSchema,
  LadderBadgeResponseSchema,
]);

const ProtocolRuleMetaSchema = z.object({
  ruleId: z.string(),
  name: z.string(),
  criteria: z.string().optional(),
  impact: z.string(),
  effort: z.string(),
  tags: z.array(z.string()).optional(),
  blocking: z.boolean().optional(),
  links: z.array(RuleLinkResponseSchema).optional(),
});

export const RulepackDefinitionSchema = z.object({
  id: z.string().describe('Rulepack identifier'),
  name: z.string().describe('Display name'),
  description: z.string().describe('Rulepack description — required for Flight Manual'),
  rationale: z.string().describe('Why this capability matters'),
  pillarId: z.string().describe('Parent pillar ID'),
  icon: z.string().optional().describe('Lucide icon name'),
  badgeType: BadgeTypeSchema.describe('Badge type'),
  badge: BadgeConfigResponseSchema.describe('Full badge configuration'),
  evaluation: ProtocolEvaluationSchema.describe('Evaluation physics from ProtocolMetadataResolver'),
  editUrl: z.string().describe('GitLab edit URL to the YAML definition file'),
  links: z.array(RuleLinkResponseSchema).optional().describe('Rulepack-level documentation links'),
  rules: z.array(ProtocolRuleMetaSchema).describe('Rule definitions with criteria'),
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

const SignalLabelEntrySchema = z.object({
  contextKey: z.string(),
  label: z.string(),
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
  evidenceConclusionStates: z.array(VocabularyEntrySchema),
  signalLabels: z.array(SignalLabelEntrySchema),
});
