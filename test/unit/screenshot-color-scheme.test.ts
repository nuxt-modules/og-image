import type { Browser } from 'playwright-core'
import type { OgImageRenderEventContext } from '../../src/runtime/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createScreenshot } from '../../src/runtime/server/og-image/browser/screenshot'

const config = vi.hoisted(() => ({ colorPreference: 'light' as 'light' | 'dark' | undefined }))
vi.mock('#nuxtseo/nitro', () => ({ fetchWithEvent: vi.fn() }))
vi.mock('../../src/runtime/server/utils', () => ({
  useOgImageRuntimeConfig: () => ({ colorPreference: config.colorPreference, defaults: {}, security: {} }),
}))
vi.mock('../../src/runtime/server/util/origin', () => ({ getOgImageOrigin: () => 'https://site.example' }))

function createPage(extra: Record<string, unknown>) {
  return {
    goto: vi.fn(),
    screenshot: vi.fn(async () => new Uint8Array()),
    close: vi.fn(),
    ...extra,
  }
}

function playwrightBrowser() {
  const page = createPage({ setViewportSize: vi.fn(), waitForLoadState: vi.fn() })
  // Like the real Playwright `newPage(options = {})`, this mock has length 0
  const newPage = vi.fn(async () => page)
  const browser = { newPage, newContext: vi.fn() }
  return { browser: browser as unknown as Browser, newPage }
}

function puppeteerBrowser() {
  const page = createPage({ setViewport: vi.fn(), emulateMediaFeatures: vi.fn() })
  const browser = { newPage: () => page }
  return { browser: browser as unknown as Browser, emulateMediaFeatures: page.emulateMediaFeatures }
}

function ctx(colorScheme?: string): OgImageRenderEventContext {
  return {
    basePath: '/',
    e: { context: {} },
    extension: 'jpeg',
    options: { component: 'PageScreenshot', screenshot: colorScheme ? { colorScheme } : undefined },
    timings: { measure: (_: string, fn: () => unknown) => fn() },
  } as unknown as OgImageRenderEventContext
}

beforeEach(() => {
  config.colorPreference = 'light'
})

describe('screenshot colorScheme', () => {
  it('uses the per-image colorScheme with Playwright', async () => {
    const { browser, newPage } = playwrightBrowser()
    await createScreenshot(ctx('dark'), browser)
    expect(newPage).toHaveBeenCalledWith(expect.objectContaining({ colorScheme: 'dark' }))
  })

  it('uses the per-image colorScheme with Puppeteer', async () => {
    const { browser, emulateMediaFeatures } = puppeteerBrowser()
    await createScreenshot(ctx('dark'), browser)
    expect(emulateMediaFeatures).toHaveBeenCalledWith([{ name: 'prefers-color-scheme', value: 'dark' }])
  })

  it('falls back to the configured colorPreference', async () => {
    config.colorPreference = 'dark'
    const playwright = playwrightBrowser()
    await createScreenshot(ctx(), playwright.browser)
    expect(playwright.newPage).toHaveBeenCalledWith(expect.objectContaining({ colorScheme: 'dark' }))

    const puppeteer = puppeteerBrowser()
    await createScreenshot(ctx(), puppeteer.browser)
    expect(puppeteer.emulateMediaFeatures).toHaveBeenCalledWith([{ name: 'prefers-color-scheme', value: 'dark' }])
  })

  it('uses no preference when neither is set', async () => {
    config.colorPreference = undefined
    const { browser, newPage } = playwrightBrowser()
    await createScreenshot(ctx(), browser)
    expect(newPage).toHaveBeenCalledWith(expect.objectContaining({ colorScheme: 'no-preference' }))
  })

  it('ignores an unsupported per-image colorScheme and keeps the global preference', async () => {
    config.colorPreference = 'dark'
    const playwright = playwrightBrowser()
    await createScreenshot(ctx('system'), playwright.browser)
    expect(playwright.newPage).toHaveBeenCalledWith(expect.objectContaining({ colorScheme: 'dark' }))

    const puppeteer = puppeteerBrowser()
    await createScreenshot(ctx('system'), puppeteer.browser)
    expect(puppeteer.emulateMediaFeatures).toHaveBeenCalledWith([{ name: 'prefers-color-scheme', value: 'dark' }])
  })

  it('ignores an unsupported global colorPreference', async () => {
    config.colorPreference = 'system' as 'light'
    const { browser, newPage } = playwrightBrowser()
    await createScreenshot(ctx(), browser)
    expect(newPage).toHaveBeenCalledWith(expect.objectContaining({ colorScheme: 'no-preference' }))
  })
})
