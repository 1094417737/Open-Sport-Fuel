import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    include: ['packages/*/tests/**/*.test.ts', 'scripts/**/tests/**/*.test.ts'],
    environment: 'node',
  },
  resolve: {
    alias: {
      '@open-sport-fuel/core/sim': path.resolve(__dirname, 'packages/core/src/sim/index.ts'),
      '@open-sport-fuel/core/i18n': path.resolve(__dirname, 'packages/core/src/i18n/index.ts'),
      '@open-sport-fuel/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@open-sport-fuel/portions': path.resolve(__dirname, 'packages/portions/src/index.ts'),
      '@open-sport-fuel/adapters': path.resolve(__dirname, 'packages/adapters/src/index.ts'),
    },
  },
})
