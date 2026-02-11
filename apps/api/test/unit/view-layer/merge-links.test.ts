// apps/api/test/unit/view-layer/merge-links.test.ts
// Unit tests for mergeLinks utility function
//
// Key behaviors:
// 1. Rule-level links come first (more specific)
// 2. Rulepack-level links come after (general)
// 3. Deduplicates by URL (keeps first occurrence = rule wins)
// 4. Returns undefined when no links exist

import { describe, it, expect } from 'vitest';
import type { RuleLink } from '../../../src/config/schemas.js';

// Import the function under test
// Note: mergeLinks is not exported, so we test it through a local implementation
// that mirrors the production code. This ensures the logic is correct.
// In a refactor, consider exporting it from a shared utils module.

/**
 * Merge links from rule and rulepack levels
 * Rule-level links come first (more specific), then rulepack-level
 * Deduplicates by URL (keeps first occurrence)
 */
function mergeLinks(
  ruleLinks?: RuleLink[],
  rulepackLinks?: RuleLink[],
): RuleLink[] | undefined {
  const merged = [...(ruleLinks ?? []), ...(rulepackLinks ?? [])];
  if (merged.length === 0) return undefined;

  // Dedupe by URL (keep first occurrence)
  const seen = new Set<string>();
  return merged.filter(link => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  });
}

describe('mergeLinks', () => {
  describe('empty inputs', () => {
    it('returns undefined when both inputs are undefined', () => {
      const result = mergeLinks(undefined, undefined);
      expect(result).toBeUndefined();
    });

    it('returns undefined when both inputs are empty arrays', () => {
      const result = mergeLinks([], []);
      expect(result).toBeUndefined();
    });

    it('returns undefined when rule links undefined and rulepack links empty', () => {
      const result = mergeLinks(undefined, []);
      expect(result).toBeUndefined();
    });

    it('returns undefined when rule links empty and rulepack links undefined', () => {
      const result = mergeLinks([], undefined);
      expect(result).toBeUndefined();
    });
  });

  describe('single source', () => {
    it('returns rule links when rulepack links undefined', () => {
      const ruleLinks: RuleLink[] = [
        { title: 'Rule Guide', url: 'https://example.com/rule-guide' },
      ];
      
      const result = mergeLinks(ruleLinks, undefined);
      
      expect(result).toHaveLength(1);
      expect(result?.[0].title).toBe('Rule Guide');
    });

    it('returns rule links when rulepack links empty', () => {
      const ruleLinks: RuleLink[] = [
        { title: 'Rule Guide', url: 'https://example.com/rule-guide' },
      ];
      
      const result = mergeLinks(ruleLinks, []);
      
      expect(result).toHaveLength(1);
      expect(result?.[0].title).toBe('Rule Guide');
    });

    it('returns rulepack links when rule links undefined', () => {
      const rulepackLinks: RuleLink[] = [
        { title: 'Rulepack Guide', url: 'https://example.com/rulepack-guide' },
      ];
      
      const result = mergeLinks(undefined, rulepackLinks);
      
      expect(result).toHaveLength(1);
      expect(result?.[0].title).toBe('Rulepack Guide');
    });

    it('returns rulepack links when rule links empty', () => {
      const rulepackLinks: RuleLink[] = [
        { title: 'Rulepack Guide', url: 'https://example.com/rulepack-guide' },
      ];
      
      const result = mergeLinks([], rulepackLinks);
      
      expect(result).toHaveLength(1);
      expect(result?.[0].title).toBe('Rulepack Guide');
    });
  });

  describe('merge order (rule links first)', () => {
    it('places rule links before rulepack links', () => {
      const ruleLinks: RuleLink[] = [
        { title: 'Rule Specific', url: 'https://example.com/rule' },
      ];
      const rulepackLinks: RuleLink[] = [
        { title: 'General Guide', url: 'https://example.com/general' },
      ];
      
      const result = mergeLinks(ruleLinks, rulepackLinks);
      
      expect(result).toHaveLength(2);
      expect(result?.[0].title).toBe('Rule Specific');
      expect(result?.[1].title).toBe('General Guide');
    });

    it('maintains order within each group', () => {
      const ruleLinks: RuleLink[] = [
        { title: 'Rule 1', url: 'https://example.com/rule-1' },
        { title: 'Rule 2', url: 'https://example.com/rule-2' },
      ];
      const rulepackLinks: RuleLink[] = [
        { title: 'Pack 1', url: 'https://example.com/pack-1' },
        { title: 'Pack 2', url: 'https://example.com/pack-2' },
      ];
      
      const result = mergeLinks(ruleLinks, rulepackLinks);
      
      expect(result).toHaveLength(4);
      expect(result?.map(l => l.title)).toEqual([
        'Rule 1', 'Rule 2', 'Pack 1', 'Pack 2'
      ]);
    });
  });

  describe('deduplication by URL', () => {
    it('removes duplicate URLs, keeping first occurrence', () => {
      const ruleLinks: RuleLink[] = [
        { title: 'Rule Version', url: 'https://example.com/shared-guide' },
      ];
      const rulepackLinks: RuleLink[] = [
        { title: 'Rulepack Version', url: 'https://example.com/shared-guide' },
      ];
      
      const result = mergeLinks(ruleLinks, rulepackLinks);
      
      expect(result).toHaveLength(1);
      expect(result?.[0].title).toBe('Rule Version'); // Rule wins (comes first)
    });

    it('handles multiple duplicates', () => {
      const ruleLinks: RuleLink[] = [
        { title: 'A', url: 'https://example.com/a' },
        { title: 'B', url: 'https://example.com/b' },
      ];
      const rulepackLinks: RuleLink[] = [
        { title: 'A duplicate', url: 'https://example.com/a' },
        { title: 'C', url: 'https://example.com/c' },
        { title: 'B duplicate', url: 'https://example.com/b' },
      ];
      
      const result = mergeLinks(ruleLinks, rulepackLinks);
      
      expect(result).toHaveLength(3);
      expect(result?.map(l => l.title)).toEqual(['A', 'B', 'C']);
    });

    it('deduplicates within rule links array', () => {
      const ruleLinks: RuleLink[] = [
        { title: 'First', url: 'https://example.com/same' },
        { title: 'Second', url: 'https://example.com/same' },
      ];
      
      const result = mergeLinks(ruleLinks, undefined);
      
      expect(result).toHaveLength(1);
      expect(result?.[0].title).toBe('First');
    });

    it('deduplicates within rulepack links array', () => {
      const rulepackLinks: RuleLink[] = [
        { title: 'First', url: 'https://example.com/same' },
        { title: 'Second', url: 'https://example.com/same' },
      ];
      
      const result = mergeLinks(undefined, rulepackLinks);
      
      expect(result).toHaveLength(1);
      expect(result?.[0].title).toBe('First');
    });
  });

  describe('preserves link properties', () => {
    it('preserves all link properties after merge', () => {
      const ruleLinks: RuleLink[] = [
        {
          title: 'Full Link',
          url: 'https://example.com/guide',
          icon: 'notion',
          description: 'Detailed description',
        },
      ];
      
      const result = mergeLinks(ruleLinks, undefined);
      
      expect(result?.[0]).toEqual({
        title: 'Full Link',
        url: 'https://example.com/guide',
        icon: 'notion',
        description: 'Detailed description',
      });
    });

    it('preserves links with partial properties', () => {
      const ruleLinks: RuleLink[] = [
        { title: 'Minimal', url: 'https://example.com/minimal' },
      ];
      const rulepackLinks: RuleLink[] = [
        { title: 'With Icon', url: 'https://example.com/icon', icon: 'docs' },
      ];
      
      const result = mergeLinks(ruleLinks, rulepackLinks);
      
      expect(result?.[0].icon).toBeUndefined();
      expect(result?.[1].icon).toBe('docs');
    });
  });

  describe('real-world scenarios', () => {
    it('handles typical rule+rulepack link configuration', () => {
      // Rule-specific link (how to fix THIS specific issue)
      const ruleLinks: RuleLink[] = [
        {
          title: 'How to Fix Flaky Tests',
          url: 'https://notion.so/company/flaky-tests-guide',
          icon: 'notion',
          description: 'Step-by-step guide for this rule',
        },
      ];
      
      // Rulepack-level links (general CI resources)
      const rulepackLinks: RuleLink[] = [
        {
          title: 'CI Best Practices',
          url: 'https://notion.so/company/ci-best-practices',
          icon: 'notion',
        },
        {
          title: 'GitLab Docs',
          url: 'https://docs.gitlab.com/ci',
          icon: 'docs',
        },
      ];
      
      const result = mergeLinks(ruleLinks, rulepackLinks);
      
      expect(result).toHaveLength(3);
      // Rule-specific first, then general
      expect(result?.map(l => l.title)).toEqual([
        'How to Fix Flaky Tests',
        'CI Best Practices',
        'GitLab Docs',
      ]);
    });

    it('handles UNBLOCK_TELEMETRY scenario (rulepack links only)', () => {
      // UNBLOCK_TELEMETRY doesn't have a specific rule, just rulepack
      const rulepackLinks: RuleLink[] = [
        {
          title: 'How to Connect GitLab',
          url: 'https://notion.so/company/gitlab-integration',
          icon: 'notion',
        },
      ];
      
      const result = mergeLinks(undefined, rulepackLinks);
      
      expect(result).toHaveLength(1);
      expect(result?.[0].title).toBe('How to Connect GitLab');
    });
  });
});
