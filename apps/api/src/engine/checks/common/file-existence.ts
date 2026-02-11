// apps/api/src/engine/checks/common/file-existence.ts
// Generic parameterized check for file existence
//
// TRUTH vs MEANING:
// - This check returns MEASUREMENT only (exists: boolean)
// - Status (PASS/FAIL) is computed by Enricher applying threshold from YAML

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import { resolveGitLabContext } from './evidence-links.js';

// Schema for check parameters
const FileExistenceParamsSchema = z.object({
  path: z.string().describe('File path to check for (e.g., "README.md")'),
  contextKey: z.string().optional().default('git').describe('Context key to use (default: git)'),
});

type FileExistenceParams = z.output<typeof FileExistenceParamsSchema>;

// Expected shape of git context (simplified)
interface GitData {
  files: string[];
  // ... other fields will be added when GitCollector is implemented
}

/**
 * FileExistenceCheck - Generic check for file existence in repo
 * 
 * TRUTH vs MEANING: Returns measurement (exists: boolean), not judgment (PASS/FAIL).
 * The Enricher applies threshold from YAML to determine PASS/FAIL.
 * 
 * Example YAML threshold:
 *   threshold:
 *     field: exists
 *     operator: equals
 *     value: true
 * 
 * Reusable across rulepacks:
 * - README check
 * - CODEOWNERS check
 * - GitOps manifest check
 * - etc.
 */
export const FileExistenceCheck: DefinedCheck<FileExistenceParams> = {
  id: 'file_existence',
  name: 'File Existence Check',
  windowType: 'STATIC', // Point-in-time config check → derives CORE
  schema: FileExistenceParamsSchema,

  run(context: EvaluationContext, params: FileExistenceParams): MeasurementResult {
    const { path, contextKey } = params;

    // Check if context exists
    const data = context.get<GitData>(contextKey);
    
    if (!data) {
      const error = context._errors[contextKey];
      return {
        observedValue: { exists: false },
        displayValue: 'N/A',
        error: {
          kind: error?.kind ?? 'COLLECTOR_FAILED',
          message: error?.message ?? `Context "${contextKey}" not available`,
          missingContextKey: contextKey,
        },
      };
    }

    // Check if file exists
    const matchedPath = data.files.find(f => 
      f === path || f.endsWith(`/${path}`)
    );
    const fileExists = matchedPath !== undefined;

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, path, fileExists, matchedPath);

    // Return measurement only - NO status/judgment
    return {
      observedValue: { exists: fileExists, matchedPath },
      displayValue: fileExists ? 'Found' : 'Not found',
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for file existence check
 * 
 * Common checks must answer "What did you look at?" with:
 * - raw.repo: repo + ref
 * - raw.inputs: what we tried
 * - raw.resolution: what we found
 */
function buildEvidence(
  context: EvaluationContext,
  searchPath: string,
  found: boolean,
  matchedPath: string | undefined,
): CheckEvidence {
  const links: EvidenceLink[] = [];
  const now = new Date().toISOString();
  
  // Build link to file or repo if we have GitLab info
  const gitlab = resolveGitLabContext(context);
  
  if (gitlab) {
    if (found && matchedPath) {
      links.push({
        title: `View file: ${matchedPath}`,
        url: `${gitlab.gitlabUrl}/${gitlab.projectPath}/-/blob/${gitlab.branch}/${matchedPath}`,
        kind: 'gitlab',
      });
    } else {
      links.push({
        title: 'Repository tree',
        url: `${gitlab.gitlabUrl}/${gitlab.projectPath}/-/tree/${gitlab.branch}`,
        kind: 'gitlab',
        note: `File "${searchPath}" not found`,
      });
    }
  }
  
  return {
    version: 'v1',
    links,
    raw: {
      window: {
        type: 'time',
        from: now,
        to: now,
      },
      repo: {
        url: context.service.serviceMetadata?.projectUrl,
        branch: gitlab?.branch,
      },
      inputs: {
        path: searchPath,
      },
      resolution: {
        found,
        matchedPath,
      },
    },
  };
}
