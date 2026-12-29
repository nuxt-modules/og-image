import { beforeEach, describe, expect, it, vi } from 'vitest'

const launch = vi.fn()
const runtimeConfig: { security?: { renderTimeout?: number } } = {}

vi.mock('playwright-core', () => ({ default: { chromium: { launch } } }))
vi.mock('playwright', () => ({ default: { chromium: { launch } } }))
vi.mock('chrome-launcher', () => ({ Launcher: { getFirstInstallation: () => '/path/to/chrome' } }))
vi.mock('tinyexec', () => ({
  exec: () => Object.assign(Promise.resolve({ stdout: '', stderr: '', exitCode: 0 }), { kill: vi.fn() }),
}))
vi.mock('../../src/runtime/server/utils', () => ({
  useOgImageRuntimeConfig: () => runtimeConfig,
}))

const bindings = {
  'chrome-launcher': () => import('../../src/runtime/server/og-image/bindings/browser/chrome-launcher'),
  'on-demand': () => import('../../src/runtime/server/og-image/bindings/browser/on-demand'),
  'playwright': () => import('../../src/runtime/server/og-image/bindings/browser/playwright'),
}

describe.each(Object.entries(bindings))('%s createBrowser', (_name, load) => {
  beforeEach(() => {
    launch.mockReset()
    delete runtimeConfig.security
  })

  it('uses security.renderTimeout as the launch timeout', async () => {
    runtimeConfig.security = { renderTimeout: 60_000 }
    const { createBrowser } = await load()
    await createBrowser()
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ timeout: 60_000 }))
  })

  it('defaults to 15 seconds', async () => {
    const { createBrowser } = await load()
    await createBrowser()
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ timeout: 15_000 }))
  })
})
