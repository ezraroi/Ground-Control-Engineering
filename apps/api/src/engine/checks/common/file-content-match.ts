// apps/api/src/engine/checks/common/file-content-match.ts
// Generic parameterized check for file content pattern matching
//
// TRUTH vs MEANING: This check measures pattern matches.
// Enricher applies threshold to determine PASS/FAIL.

import { z } from 'zod';
import type { DefinedCheck, MeasurementResult, CheckEvidence, EvidenceLink } from '../../../domain/interfaces/check.js';
import type { EvaluationContext } from '../../../domain/interfaces/context.js';
import { resolveGitLabContext } from './evidence-links.js';

const FileContentMatchParamsSchema = z.object({
  contentKey: z
    .string()
    .describe('Path in context to the content object (e.g., "readme" for git.readme)'),
  patterns: z
    .array(z.string())
    .min(1)
    .describe('List of patterns to search for in the content'),
  minMatches: z
    .number()
    .int()
    .min(1)
    .optional()
    .default(1)
    .describe('Minimum number of patterns that must match (default: 1)'),
  caseSensitive: z
    .boolean()
    .optional()
    .default(false)
    .describe('Whether pattern matching is case-sensitive (default: false)'),
  contextKey: z
    .string()
    .optional()
    .default('git')
    .describe('Context key to use (default: git)'),
});

type FileContentMatchParams = z.output<typeof FileContentMatchParamsSchema>;

interface ContentData {
  exists: boolean;
  content?: string;
}

/**
 * Check if content contains a pattern
 */
function contentContainsPattern(
  content: string,
  pattern: string,
  caseSensitive: boolean
): boolean {
  if (caseSensitive) {
    return content.includes(pattern);
  }
  return content.toLowerCase().includes(pattern.toLowerCase());
}

/**
 * FileContentMatchCheck - measures pattern matches in file content
 *
 * Returns: { matchCount, matchedPatterns[], missingPatterns[], ... }
 * Threshold in YAML determines PASS/FAIL based on matchCount >= minMatches.
 */
export const FileContentMatchCheck: DefinedCheck<FileContentMatchParams> = {
  id: 'file_content_match',
  name: 'File Content Match Check',
  windowType: 'STATIC',
  schema: FileContentMatchParamsSchema,

  run(context: EvaluationContext, params: FileContentMatchParams): MeasurementResult {
    const { contentKey, patterns, minMatches, caseSensitive, contextKey } = params;

    // Check if context exists
    const data = context.get<Record<string, unknown>>(contextKey);

    if (!data) {
      const ctxError = context._errors[contextKey];
      return {
        observedValue: null,
        displayValue: 'N/A',
        error: {
          kind: ctxError?.kind ?? 'COLLECTOR_FAILED',
          message: ctxError?.message ?? `Context "${contextKey}" not available`,
          missingContextKey: contextKey,
        },
      };
    }

    // Get the content data from the nested key
    const contentData = data[contentKey] as ContentData | undefined;

    if (!contentData) {
      return {
        observedValue: null,
        displayValue: 'N/A',
        error: {
          kind: 'COLLECTOR_FAILED',
          message: `Content key "${contentKey}" not found in context "${contextKey}"`,
        },
      };
    }

    // Check if file exists
    if (!contentData.exists) {
      return {
        observedValue: { exists: false, matchCount: 0 },
        displayValue: 'File not found',
      };
    }

    // Check if content was fetched (explicit undefined check, empty string is valid)
    if (contentData.content === undefined) {
      return {
        observedValue: { exists: true, content: null },
        displayValue: 'Content unavailable',
        error: {
          kind: 'COLLECTOR_FAILED',
          message: `File exists but content could not be fetched`,
        },
      };
    }

    // Find matching patterns
    const matchedPatterns = patterns.filter((pattern) =>
      contentContainsPattern(contentData.content!, pattern, caseSensitive)
    );

    const matchCount = matchedPatterns.length;
    const missingPatterns = patterns.filter((p) => !matchedPatterns.includes(p));

    // Evidence V2 - build extended evidence for verification
    const evidence = buildEvidence(
      context, contentKey, patterns, minMatches, caseSensitive,
      contentData.exists, contentData.content?.length, matchedPatterns, missingPatterns
    );

    // Return measurement - Enricher determines PASS/FAIL
    return {
      observedValue: { matchCount, matchedPatterns, missingPatterns, required: minMatches },
      displayValue: `${matchCount}/${minMatches} patterns`,
      evidence,
    };
  },
};

/**
 * Build Evidence V2 payload for file content match check
 * 
 * Common checks must answer "What did you look at?" with:
 * - raw.repo: repo + ref
 * - raw.inputs: what we tried
 * - raw.resolution: what we found
 */
function buildEvidence(
  context: EvaluationContext,
  contentKey: string,
  patterns: string[],
  minRequired: number,
  caseSensitive: boolean,
  fileExists: boolean,
  contentLength: number | undefined,
  matchedPatterns: string[],
  missingPatterns: string[],
): CheckEvidence {
  const links: EvidenceLink[] = [];
  const now = new Date().toISOString();
  
  // Build link to file if we have GitLab info
  const gitlab = resolveGitLabContext(context);
  
  if (gitlab && fileExists) {
    // Try to derive file path from contentKey (e.g., "readme" -> "README.md")
    const filePathGuess = contentKey.toUpperCase() === 'README' ? 'README.md' : contentKey;
    links.push({
      title: `View file: ${filePathGuess}`,
      url: `${gitlab.gitlabUrl}/${gitlab.projectPath}/-/blob/${gitlab.branch}/${filePathGuess}`,
      kind: 'gitlab',
      note: `Content key: ${contentKey}`,
    });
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
        file: contentKey,
        patterns,
        minRequired,
        caseSensitive,
      },
      resolution: {
        fileExists,
        contentLength,
        matchedPatterns,
        missingPatterns,
      },
    },
  };
}
