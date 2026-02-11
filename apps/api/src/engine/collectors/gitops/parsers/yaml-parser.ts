// apps/api/src/engine/collectors/gitops/parsers/yaml-parser.ts
// YAML parser with multi-document support

import yaml from 'js-yaml';
import { createLogger } from '../../../../lib/logger.js';

const logger = createLogger('yaml-parser');

/**
 * Result of parsing a YAML file
 */
export interface YamlParseResult {
  success: boolean;
  documents: unknown[];
  error?: string;
}

/**
 * Parse a YAML file that may contain multiple documents (separated by ---)
 * @param content - Raw YAML content
 * @param filePath - File path for logging
 * @returns Parsed documents array
 */
export function parseYamlMultiDoc(content: string, filePath?: string): YamlParseResult {
  try {
    const documents: unknown[] = [];

    // js-yaml's loadAll handles multi-document YAML
    yaml.loadAll(content, (doc) => {
      if (doc !== null && doc !== undefined) {
        documents.push(doc);
      }
    });

    logger.debug({ filePath, documentCount: documents.length }, 'YAML parsed successfully');

    return {
      success: true,
      documents,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown parse error';
    logger.warn({ error, filePath }, 'Failed to parse YAML');

    return {
      success: false,
      documents: [],
      error: errorMessage,
    };
  }
}

/**
 * Parse a single YAML document
 * @param content - Raw YAML content
 * @param filePath - File path for logging
 * @returns Parsed document or null on error
 */
export function parseYaml(content: string, filePath?: string): unknown | null {
  try {
    const doc = yaml.load(content);
    return doc ?? null;
  } catch (error) {
    logger.warn({ error, filePath }, 'Failed to parse YAML');
    return null;
  }
}
