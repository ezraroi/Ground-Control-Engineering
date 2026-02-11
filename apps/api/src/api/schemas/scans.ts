// apps/api/src/api/schemas/scans.ts
// Scan API schemas

import { z } from 'zod';

// Trigger scan request
export const TriggerScanBodySchema = z.object({
  serviceId: z.string().optional().describe('Service ID to scan (omit for bulk scan)'),
  teamId: z.string().optional().describe('Team ID for bulk team scan'),
}).describe('Scan trigger request');

// Trigger scan response (202 Accepted)
export const TriggerScanResponseSchema = z.object({
  status: z.literal('ACCEPTED').describe('Scan accepted for processing'),
});
