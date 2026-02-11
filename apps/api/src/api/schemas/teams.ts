// apps/api/src/api/schemas/teams.ts
// Team API schemas

import { z } from 'zod';
import { IdParamSchema } from './common.js';
import { ServiceSchema } from './services.js';

// Team entity schema
export const TeamSchema = z.object({
  id: z.string().describe('Team identifier (e.g., "platform-team")'),
  displayName: z.string().describe('Human-readable team name (from spec.profile.displayName or metadata.title)'),
});

// List teams
export const ListTeamsResponseSchema = z.object({
  data: z.array(TeamSchema),
});

// Get team
export const GetTeamParamsSchema = IdParamSchema;
export const GetTeamResponseSchema = TeamSchema;

// Get team services
export const GetTeamServicesParamsSchema = IdParamSchema;
export const GetTeamServicesResponseSchema = z.object({
  data: z.array(ServiceSchema),
});
