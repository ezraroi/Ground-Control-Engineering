// apps/api/vitest.unit.config.ts
// Unit tests config - no testcontainers, fast execution

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Unit tests only - no global setup needed
    include: ['test/unit/**/*.test.ts'],

    // Faster timeout for unit tests
    testTimeout: 10000,

    // Console output + JUnit XML for GitLab MR test reports
    reporters: ['default', 'junit'],
    outputFile: { junit: './test-results/unit.xml' },

    // TypeScript support
    typecheck: {
      enabled: false,
      tsconfig: './tsconfig.test.json',
    },
  },
});
