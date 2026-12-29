import { fileURLToPath } from 'node:url'
import { defineConfig, defineProject } from 'vitest/config'

// Nitro sets this alias per preset. Unit tests run on Node.
const runtimeAlias = {
  '#og-image/bindings/fetch': fileURLToPath(new URL('./src/runtime/server/og-image/bindings/fetch/node.ts', import.meta.url)),
}

export default defineConfig({
  test: {
    projects: [
      defineProject({
        resolve: { alias: runtimeAlias },
        test: {
          name: 'unit',
          environment: 'node',
          include: [
            './**/*.test.ts',
          ],
          exclude: [
            './test/e2e/**/*.test.ts',
            './test/e2e-not-nuxt/**/*.test.ts',
            './test/unit/dev-warnings.test.ts',
            './test/unit/dev-warnings-client.test.ts',
            './test/unit/prerender-mode.test.ts',
            './test/unit/resvg-worker-queue.test.ts',
            './test/unit/takumi-worker-queue.test.ts',
            '**/.claude/**',
            '**/node_modules/**',
          ],
        },
      }),
      defineProject({
        resolve: { alias: runtimeAlias },
        define: {
          'import.meta.dev': 'true',
          'import.meta.server': 'true',
          'import.meta.prerender': 'false',
        },
        test: {
          name: 'unit-dev',
          environment: 'node',
          include: [
            './test/unit/dev-warnings.test.ts',
          ],
        },
      }),
      defineProject({
        resolve: { alias: runtimeAlias },
        define: {
          'import.meta.dev': 'true',
          'import.meta.server': 'false',
          'import.meta.prerender': 'false',
        },
        test: {
          name: 'unit-dev-client',
          environment: 'node',
          include: [
            './test/unit/dev-warnings-client.test.ts',
          ],
        },
      }),
      defineProject({
        resolve: { alias: runtimeAlias },
        define: {
          'import.meta.prerender': 'true',
          'import.meta.server': 'true',
          'import.meta.client': 'false',
          'import.meta.dev': 'false',
        },
        test: {
          name: 'unit-prerender',
          environment: 'node',
          include: [
            './test/unit/prerender-mode.test.ts',
          ],
        },
      }),
      defineProject({
        test: {
          name: 'unit-forks',
          environment: 'node',
          // The binding tests saturate a native render thread each; running
          // the files in parallel makes render durations flaky.
          fileParallelism: false,
          // The worker bindings load a native addon inside a worker thread,
          // which deadlocks under the default worker-thread pool.
          pool: 'forks',
          include: [
            './test/unit/resvg-worker-queue.test.ts',
            './test/unit/takumi-worker-queue.test.ts',
          ],
          testTimeout: 30_000,
        },
      }),
      defineProject({
        test: {
          name: 'e2e',
          // fileParallelism: isCI,
          include: [
            './test/e2e/**/*.test.ts',
            './test/e2e-not-nuxt/**/*.test.ts',
          ],
          exclude: [
            '**/.claude/**',
            '**/node_modules/**',
          ],
          hookTimeout: 240_000,
        },
      }),
    ],
  },
})
