import { beforeEach, describe, expect, it, vi } from 'vitest'

const launch = vi.fn()

vi.mock('@cloudflare/puppeteer', () => ({
  default: { sessions: async () => [], connect: vi.fn(), launch },
}))
vi.mock('../../src/runtime/server/util/cloudflare', () => ({
  getCloudflareEnv: () => ({ BROWSER: {} }),
}))
vi.mock('../../src/runtime/server/utils', () => ({
  useOgImageRuntimeConfig: () => ({ browser: { binding: 'BROWSER' }, security: { renderTimeout: 1000 } }),
}))

describe('cloudflare createBrowser', () => {
  beforeEach(() => {
    launch.mockReset()
    vi.resetModules()
  })

  it('retries after a failed launch instead of caching the rejection', async () => {
    const fakeBrowser = { connected: true, on: vi.fn() }
    launch.mockRejectedValueOnce(new Error('binding unavailable'))
    launch.mockResolvedValueOnce(fakeBrowser)
    const { createBrowser } = await import('../../src/runtime/server/og-image/bindings/browser/cloudflare')

    await expect(createBrowser()).rejects.toThrow('binding unavailable')
    await expect(createBrowser()).resolves.toBe(fakeBrowser)
    expect(launch).toHaveBeenCalledTimes(2)
  })
})
