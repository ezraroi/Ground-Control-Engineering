// apps/api/vitest.integration.config.ts
// Integration tests config - uses testcontainers for real DB/Redis

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Use global setup/teardown for testcontainers
    globalSetup: ['./test/setup/global-setup.ts'],

    // Integration tests only
    include: ['test/integration/**/*.test.ts'],

    // Run tests sequentially (containers are shared)
    maxWorkers: 1,
    isolate: false,

    // Longer timeout for container startup and async operations
    testTimeout: 30000,
    hookTimeout: 60000,

    // Console output + JUnit XML for GitLab MR test reports
    reporters: ['default', 'junit'],
    outputFile: { junit: './test-results/integration.xml' },

    // TypeScript support
    typecheck: {
      enabled: false,
      tsconfig: './tsconfig.test.json',
    },
  },
});
