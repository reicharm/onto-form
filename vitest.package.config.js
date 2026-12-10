import { defineConfig } from 'vitest/config'

// Tests of the built, packed library as a consumer would receive it.
// They build the library themselves, so they are slower than the unit tests
// and run separately: npm run test:package
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/package/**/*.test.js'],
    testTimeout: 120000,
    hookTimeout: 240000,
    fileParallelism: false
  }
})
