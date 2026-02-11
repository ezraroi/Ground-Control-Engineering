// apps/api/src/engine/checks/common/any-file-exists.ts
// Generic parameterized check for "any of these files exist"
//
// TRUTH vs MEANING:
// - This check returns MEASUREMENT only (matchedFiles: string[])
// - Status (PASS/FAIL) is computed by Enricher applying threshold from YAML

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import { resolveGitLabContext } from './evidence-links.js';

const AnyFileExistsParamsSchema = z.object({
  paths: z
    .array(z.string())
    .min(1)
    .describe('List of file/directory paths to check'),
  contextKey: z
    .string()
    .optional()
    .default('git')
    .describe('Context key to use (default: git)'),
});

type AnyFileExistsParams = z.output<typeof AnyFileExistsParamsSchema>;

interface GitData {
  files: string[];
}

/**
 * Check if a file path matches any of the target paths
 * Supports both exact matches and directory prefix matches
 */
function fileMatchesAnyPath(file: string, paths: string[]): boolean {
  const fileLower = file.toLowerCase();

  for (const path of paths) {
    const pathLower = path.toLowerCase();

    // Exact match
    if (fileLower === pathLower) {
      return true;
    }

    // Directory match: file starts with path/ (e.g., ".cursor/rules" matches ".cursor")
    if (fileLower.startsWith(`${pathLower}/`)) {
      return true;
    }
  }

  return false;
}

/**
 * AnyFileExistsCheck - Measures if any of the specified files/directories exist
 *
 * TRUTH vs MEANING: Returns measurement (matchedFiles: string[]), not judgment (PASS/FAIL).
 * The Enricher applies threshold from YAML to determine PASS/FAIL.
 * 
 * Example YAML threshold:
 *   threshold:
 *     field: matchedFiles.length
 *     operator: gt
 *     value: 0
 *
 * Reusable for:
 * - AI IDE config detection (.cursor/, .cursorrules, copilot-instructions)
 * - License file detection (LICENSE, LICENSE.md, COPYING)
 * - CI config detection (.gitlab-ci.yml, .github/workflows)
 */
export const AnyFileExistsCheck: DefinedCheck<AnyFileExistsParams> = {
  id: 'any_file_exists',
  name: 'Any File Exists Check',
  windowType: 'STATIC', // Point-in-time config check → derives CORE
  schema: AnyFileExistsParamsSchema,

  run(context: EvaluationContext, params: AnyFileExistsParams): MeasurementResult {
    const { paths, contextKey } = params;

    // Check if context exists
    const data = context.get<GitData>(contextKey);

    if (!data) {
      const error = context._errors[contextKey];
      return {
        observedValue: { matchedFiles: [] },
        displayValue: 'N/A',
        error: {
          kind: error?.kind ?? 'COLLECTOR_FAILED',
          message: error?.message ?? `Context "${contextKey}" not available`,
          missingContextKey: contextKey,
        },
      };
    }

    // Check if any of the paths exist - MEASUREMENT ONLY
    const matchedFiles = data.files.filter((file) => fileMatchesAnyPath(file, paths));
    const anyExists = matchedFiles.length > 0;

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(context, paths, anyExists, matchedFiles);

    // Return measurement only - NO status/judgment
    const displayFiles = matchedFiles.slice(0, 3).join(', ');
    return {
      observedValue: { matchedFiles },
      displayValue: anyExists 
        ? `Found: ${displayFiles}${matchedFiles.length > 3 ? '...' : ''}`
        : 'Not found',
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for any file exists check
 * 
 * Common checks must answer "What did you look at?" with:
 * - raw.repo: repo + ref
 * - raw.inputs: what we tried
 * - raw.resolution: what we found
 */
function buildEvidence(
  context: EvaluationContext,
  searchedPaths: string[],
  found: boolean,
  matchedFiles: string[],
): CheckEvidence {
  const links: EvidenceLink[] = [];
  const now = new Date().toISOString();
  
  // Build links to matched files if we have GitLab info
  const gitlab = resolveGitLabContext(context);
  
  if (gitlab) {
    if (found && matchedFiles.length > 0) {
      for (const file of matchedFiles) {
        links.push({
          title: `View: ${file}`,
          url: `${gitlab.gitlabUrl}/${gitlab.projectPath}/-/blob/${gitlab.branch}/${file}`,
          kind: 'gitlab',
        });
      }
    } else {
      links.push({
        title: 'Repository tree',
        url: `${gitlab.gitlabUrl}/${gitlab.projectPath}/-/tree/${gitlab.branch}`,
        kind: 'gitlab',
        note: 'None of the expected files found',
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
        searchedPaths,
      },
      resolution: {
        found,
        matchedFiles,
      },
    },
  };
}
