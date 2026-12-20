import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Source keeps `jsx: preserve` for consumers' bundlers; tests need a runtime
  esbuild: { jsx: 'automatic' },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.d.ts', 'src/exports/**', 'src/version.ts'],
    },
  },
})
