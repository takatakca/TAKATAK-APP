import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Tests unitaires et PostgreSQL seulement ; les tests navigateur Playwright
// (tests/*.spec.mjs, tests/e2e/*.spec.mjs) restent exécutés par leur propre étape CI.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    environment: 'node',
    // Valeurs factices CI seulement, appliquées si absentes (jamais en production).
    setupFiles: ['tests/setup-env.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
