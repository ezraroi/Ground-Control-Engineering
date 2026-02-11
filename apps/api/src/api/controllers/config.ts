// apps/api/src/api/controllers/config.ts
// Config metadata API controller

import type { FastifyInstance, FastifyPluginCallback } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { GroundControlConfig } from '../../config/loader.js';
import {
  ListPillarsResponseSchema,
  ListRulepacksResponseSchema,
  ListFocusModesResponseSchema,
  VocabularyResponseSchema,
} from '../schemas/index.js';
import { getFullVocabulary } from '../../view-layer/vocabulary-provider.js';

export function configController(config: GroundControlConfig): FastifyPluginCallback {
  return async function (fastify: FastifyInstance): Promise<void> {
    const app = fastify.withTypeProvider<ZodTypeProvider>();

    // GET /config/pillars - Returns pillar definitions
    app.get('/pillars', {
      schema: {
        tags: ['config'],
        summary: 'List pillars',
        description: 'Returns all pillar definitions for rendering UI headers and navigation.',
        response: {
          200: ListPillarsResponseSchema,
        },
      },
    }, async () => {
      return {
        data: config.pillars.map(p => ({
          id: p.id,
          name: p.name,
          description: p.description,
        })),
      };
    });

    // GET /config/rulepacks - Returns rulepack definitions
    app.get('/rulepacks', {
      schema: {
        tags: ['config'],
        summary: 'List rulepacks',
        description: 'Returns all rulepack definitions for rendering badge icons and tooltips.',
        response: {
          200: ListRulepacksResponseSchema,
        },
      },
    }, async () => {
      return {
        data: config.rulepacks.map(r => ({
          id: r.id,
          name: r.name,
          description: r.description,
          pillarId: r.pillarId,
          badgeType: r.badge.type,
          ruleCount: r.rules.length,
        })),
      };
    });

    // GET /config/focus-modes - Returns focus mode definitions
    app.get('/focus-modes', {
      schema: {
        tags: ['config'],
        summary: 'List focus modes',
        description: 'Returns all focus mode definitions for rendering focus mode selectors.',
        response: {
          200: ListFocusModesResponseSchema,
        },
      },
    }, async () => {
      return {
        data: config.focusModes.map(fm => ({
          id: fm.id,
          label: fm.label,
          description: fm.description,
        })),
      };
    });

    // GET /config/vocabulary - Returns display vocabulary for all domain enums
    app.get('/vocabulary', {
      schema: {
        tags: ['config'],
        summary: 'Get domain vocabulary',
        description: 'Returns human-readable labels and descriptions for all domain enums. Used for filter dropdowns and tooltips.',
        response: {
          200: VocabularyResponseSchema,
        },
      },
    }, async () => {
      return getFullVocabulary();
    });
  };
}
