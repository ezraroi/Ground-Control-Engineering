// apps/api/src/api/controllers/config.ts
// Config metadata API controller

import type { FastifyInstance, FastifyPluginCallback } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { GroundControlConfig } from '../../config/loader.js';
import type { ProtocolMetadataResolver } from '../../config/protocol-metadata-resolver.js';
import {
  ListPillarsResponseSchema,
  ListRulepacksResponseSchema,
  ListFocusModesResponseSchema,
  VocabularyResponseSchema,
} from '../schemas/index.js';
import { getFullVocabulary } from '../../view-layer/vocabulary-provider.js';

interface ConfigControllerDeps {
  config: GroundControlConfig;
  protocolMetadata: ProtocolMetadataResolver;
}

export function configController({ config, protocolMetadata }: ConfigControllerDeps): FastifyPluginCallback {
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

    // GET /config/rulepacks - Returns extended protocol definitions for Flight Manual
    app.get('/rulepacks', {
      schema: {
        tags: ['config'],
        summary: 'List rulepacks (protocol definitions)',
        description: 'Returns all rulepack definitions with full protocol metadata: evaluation physics, badge semantics, signal sources, editUrl, and rules with criteria.',
        response: {
          200: ListRulepacksResponseSchema,
        },
      },
    }, async () => {
      return {
        data: protocolMetadata.getAll(),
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
