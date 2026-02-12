// apps/api/test/unit/config/rule-link-validation.test.ts
// Unit tests for RuleLinkSchema and LinkIconSchema validation
//
// Key validation rules:
// 1. Links are OPTIONAL at rule/rulepack level (array can be omitted)
// 2. If a link is provided, it MUST follow the full structure
// 3. title and url are REQUIRED, icon and description are optional
// 4. url must be a valid URL (fail-fast at startup)

import { describe, it, expect } from 'vitest';
import { RuleLinkSchema, LinkIconSchema, RuleConfigSchema, RulepackConfigSchema } from '../../../src/config/schemas.js';

describe('LinkIconSchema', () => {
  it('accepts valid icon types', () => {
    const validIcons = ['notion', 'confluence', 'github', 'gitlab', 'docs', 'external'];
    
    for (const icon of validIcons) {
      const result = LinkIconSchema.safeParse(icon);
      expect(result.success, `Expected "${icon}" to be valid`).toBe(true);
    }
  });

  it('rejects unknown icon types', () => {
    const result = LinkIconSchema.safeParse('jira');
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.errors[0].message).toContain('Invalid enum value');
    }
  });

  it('rejects empty string', () => {
    const result = LinkIconSchema.safeParse('');
    expect(result.success).toBe(false);
  });
});

describe('RuleLinkSchema', () => {
  describe('required fields', () => {
    it('accepts valid link with all fields', () => {
      const link = {
        title: 'How to Fix Flaky Tests',
        url: 'https://notion.so/company/flaky-tests-guide',
        icon: 'notion',
        description: 'Step-by-step guide for fixing test flakiness',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(true);
    });

    it('accepts valid link with only required fields', () => {
      const link = {
        title: 'CI Best Practices',
        url: 'https://docs.company.com/ci-best-practices',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(true);
    });

    it('rejects link without title', () => {
      const link = {
        url: 'https://docs.company.com/guide',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errors.some(e => e.path.includes('title'))).toBe(true);
      }
    });

    it('rejects link with empty title', () => {
      const link = {
        title: '',
        url: 'https://docs.company.com/guide',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errors[0].message).toBe('Link title cannot be empty');
      }
    });

    it('rejects link without url', () => {
      const link = {
        title: 'My Guide',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errors.some(e => e.path.includes('url'))).toBe(true);
      }
    });
  });

  describe('URL validation (fail-fast)', () => {
    it('accepts valid HTTPS URL', () => {
      const link = {
        title: 'Guide',
        url: 'https://docs.company.com/guide',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(true);
    });

    it('accepts valid HTTP URL', () => {
      const link = {
        title: 'Internal Docs',
        url: 'http://internal.company.local/docs',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(true);
    });

    it('rejects invalid URL', () => {
      const link = {
        title: 'Bad Link',
        url: 'not-a-valid-url',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errors[0].message).toBe('Link url must be a valid URL');
      }
    });

    it('rejects empty URL', () => {
      const link = {
        title: 'Guide',
        url: '',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(false);
    });

    it('rejects URL without protocol', () => {
      const link = {
        title: 'Guide',
        url: 'www.company.com/guide',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(false);
    });
  });

  describe('optional fields', () => {
    it('allows icon to be omitted', () => {
      const link = {
        title: 'Guide',
        url: 'https://docs.company.com/guide',
        description: 'A helpful guide',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(true);
    });

    it('allows description to be omitted', () => {
      const link = {
        title: 'Guide',
        url: 'https://docs.company.com/guide',
        icon: 'docs',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(true);
    });

    it('validates icon value when provided', () => {
      const link = {
        title: 'Guide',
        url: 'https://docs.company.com/guide',
        icon: 'invalid-icon',
      };
      
      const result = RuleLinkSchema.safeParse(link);
      expect(result.success).toBe(false);
    });
  });
});

describe('RuleConfigSchema links integration', () => {
  const minimalRule = {
    ruleId: 'test-rule',
    checkId: 'test-check',
    name: 'Test Rule',
    implication: 'This matters because...',
    remediation: 'Fix by doing...',
    impact: 'HIGH',
    effort: 'MODERATE',
  };

  it('accepts rule without links (optional at rule level)', () => {
    const result = RuleConfigSchema.safeParse(minimalRule);
    expect(result.success).toBe(true);
  });

  it('accepts rule with empty links array', () => {
    const rule = { ...minimalRule, links: [] };
    const result = RuleConfigSchema.safeParse(rule);
    expect(result.success).toBe(true);
  });

  it('accepts rule with valid links', () => {
    const rule = {
      ...minimalRule,
      links: [
        { title: 'Guide 1', url: 'https://docs.company.com/guide1' },
        { title: 'Guide 2', url: 'https://docs.company.com/guide2', icon: 'notion' },
      ],
    };
    
    const result = RuleConfigSchema.safeParse(rule);
    expect(result.success).toBe(true);
  });

  it('rejects rule with invalid link in array', () => {
    const rule = {
      ...minimalRule,
      links: [
        { title: 'Valid', url: 'https://docs.company.com/valid' },
        { title: '', url: 'https://docs.company.com/invalid' }, // empty title
      ],
    };
    
    const result = RuleConfigSchema.safeParse(rule);
    expect(result.success).toBe(false);
  });
});

describe('RulepackConfigSchema links integration', () => {
  const minimalRulepack = {
    id: 'test-rulepack',
    name: 'Test Rulepack',
    description: 'A test rulepack for link validation',
    rationale: 'Testing link validation',
    pillarId: 'test-pillar',
    badge: { type: 'GATEKEEPER', baseline: 'PASS' },
    rules: [],
  };

  it('accepts rulepack without links (optional at rulepack level)', () => {
    const result = RulepackConfigSchema.safeParse(minimalRulepack);
    expect(result.success).toBe(true);
  });

  it('accepts rulepack with valid links', () => {
    const rulepack = {
      ...minimalRulepack,
      links: [
        { title: 'General Guide', url: 'https://docs.company.com/general', icon: 'docs' },
      ],
    };
    
    const result = RulepackConfigSchema.safeParse(rulepack);
    expect(result.success).toBe(true);
  });

  it('rejects rulepack with invalid link URL', () => {
    const rulepack = {
      ...minimalRulepack,
      links: [
        { title: 'Bad Link', url: 'not-a-url' },
      ],
    };
    
    const result = RulepackConfigSchema.safeParse(rulepack);
    expect(result.success).toBe(false);
  });
});

describe('error messages for fail-fast debugging', () => {
  it('provides actionable error for empty title', () => {
    const link = { title: '', url: 'https://example.com' };
    const result = RuleLinkSchema.safeParse(link);
    
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.errors[0].message).toBe('Link title cannot be empty');
    }
  });

  it('provides actionable error for invalid URL', () => {
    const link = { title: 'Guide', url: 'invalid' };
    const result = RuleLinkSchema.safeParse(link);
    
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.errors[0].message).toBe('Link url must be a valid URL');
    }
  });
});
