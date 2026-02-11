// apps/api/vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Use global setup/teardown for testcontainers
    globalSetup: ['./test/setup/global-setup.ts'],
    
    // Test file patterns
    include: ['test/**/*.test.ts'],
    
    // Run tests sequentially (containers are shared)
    maxWorkers: 1,
    isolate: false,
    
    // Longer timeout for container startup and async operations
    testTimeout: 30000,
    hookTimeout: 60000,
    
    // TypeScript support - use test tsconfig
    typecheck: {
      enabled: false, // We run typecheck separately
      tsconfig: './tsconfig.test.json',
    },
  },
});
