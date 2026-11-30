import type { Buffer } from 'node:buffer'
import type { Browser, Page, PageScreenshotOptions } from 'playwright-core'
import type { OgImageRenderEventContext } from '../../../types'
import { withQuery } from 'ufo'
import { toValue } from 'vue'
import { fetchWithEvent } from '#nuxtseo/nitro'
import { buildOgImageUrl } from '../../../shared'
import { getFetchTimeout } from '../../util/fetchTimeout'
import { logger } from '../../util/logger'
import { getOgImageOrigin } from '../../util/origin'
import { withPageQuery } from '../../util/query'
import { resolveSameOriginUrl } from '../../util/ssrf'
import { useOgImageRuntimeConfig } from '../../utils'
import { isScreenshotColorScheme, resolveScreenshotColorScheme } from './colorScheme'

// Detect if we're using Playwright or Puppeteer
// Playwright has setViewportSize, Puppeteer has setViewport
function isPlaywrightPage(page: Page): boolean {
  return typeof (page as any).setViewportSize === 'function'
}

async function setViewport(page: Page, width: number, height: number): Promise<void> {
  if (isPlaywrightPage(page)) {
    await (page as any).setViewportSize({ width, height })
  }
  else {
    // Puppeteer API
    await (page as any).setViewport({ width, height })
  }
}

async function waitForIdle(page: Page): Promise<void> {
  if (isPlaywrightPage(page)) {
    await page.waitForLoadState('networkidle')
  }
  else {
    // Puppeteer doesn't have waitForLoadState, use a short delay as fallback
    // The page is already loaded since we used setContent, just wait for network
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}

async function gotoWithIdle(page: Page, url: string, timeout: number): Promise<void> {
  if (isPlaywrightPage(page)) {
    await page.goto(url, { timeout, waitUntil: 'networkidle' })
  }
  else {
    // Puppeteer uses 'networkidle0' instead of 'networkidle'
    await (page as any).goto(url, { timeout, waitUntil: 'networkidle0' })
  }
}

async function waitForDelay(page: Page, ms: number): Promise<void> {
  if (isPlaywrightPage(page)) {
    await page.waitForTimeout(ms)
  }
  else {
    // Puppeteer also has waitForTimeout but may differ, use native timeout
    await new Promise(resolve => setTimeout(resolve, ms))
  }
}

async function takeScreenshot(page: Page, selector: string | undefined, options: PageScreenshotOptions): Promise<Buffer> {
  // Remove animations option for Puppeteer (not supported)
  const puppeteerOptions = { ...options }
  if (!isPlaywrightPage(page)) {
    delete (puppeteerOptions as any).animations
  }

  if (selector) {
    if (isPlaywrightPage(page)) {
      return await page.locator(selector).screenshot(puppeteerOptions)
    }
    else {
      // Puppeteer uses page.$(selector) instead of locator
      const element = await (page as any).$(selector)
      if (!element) {
        throw new Error(`Element not found: ${selector}`)
      }
      return await element.screenshot(puppeteerOptions)
    }
  }

  return await page.screenshot(puppeteerOptions)
}

export async function createScreenshot({ basePath, e, options, extension, timings }: OgImageRenderEventContext, browser: Browser): Promise<Buffer> {
  const runtimeConfig = useOgImageRuntimeConfig(e)
  const { colorPreference, defaults, security } = runtimeConfig
  // A per-image `colorScheme` (e.g. from defineOgImageScreenshot) overrides the global preference.
  // Values other than light/dark are dropped: Playwright rejects them and fails the request.
  const requestedColorScheme = options.screenshot?.colorScheme
  if (requestedColorScheme != null && !isScreenshotColorScheme(requestedColorScheme))
    logger.warn(`Ignoring unsupported screenshot colorScheme "${String(requestedColorScheme)}", expected "light" or "dark".`)
  const colorScheme = resolveScreenshotColorScheme(options, colorPreference)
  // For browser renderer, we need to load the HTML template with options encoded in URL
  const path = options.component === 'PageScreenshot'
    ? withPageQuery(basePath, options._query)
    : buildOgImageUrl(options, 'html', false, defaults, security?.secret || undefined).url

  // Create page - Playwright and Puppeteer have different newPage signatures.
  // Detect Playwright by `newContext`: its `newPage(options = {})` also has length 0.
  let page: Page
  if (typeof (browser as any).newContext !== 'function') {
    // Puppeteer: browser.newPage() takes no args, need to set options after
    page = await browser.newPage()
    // Set color scheme via emulation for Puppeteer
    if (colorScheme) {
      await (page as any).emulateMediaFeatures?.([
        { name: 'prefers-color-scheme', value: colorScheme },
      ])
    }
  }
  else {
    // Playwright: browser.newPage({ colorScheme, baseURL })
    page = await browser.newPage({
      colorScheme: colorScheme || 'no-preference',
      baseURL: getOgImageOrigin(e),
    })
  }

  try {
    if (options.html) {
      logger.warn('The `html` option is deprecated and will be removed in the next major version. Use a Vue component instead.')
    }
    if (import.meta.prerender && options._prerenderHtml)
      options.html = options._prerenderHtml
    if (import.meta.prerender && !options.html) {
      // we need to do a nitro fetch for the HTML instead of rendering with browser
      options.html = await timings.measure('html-fetch', () =>
        fetchWithEvent(e, path, { timeout: getFetchTimeout(runtimeConfig) }).catch((err) => {
          // Browser rendering can continue without prerendered HTML.
          void err
          return undefined
        })) as string
    }

    await setViewport(
      page,
      toValue(options.width) || 1200,
      toValue(options.height) || 600,
    )

    if (options.html) {
      const html = options.html
      if (isPlaywrightPage(page)) {
        await page.evaluate((html) => {
          document.open('text/html')
          document.write(html)
          document.close()
        }, html)
        await waitForIdle(page)
      }
      else {
        // Puppeteer: use setContent instead of evaluate
        await (page as any).setContent(html, { waitUntil: 'networkidle0' })
      }
    }
    else {
      // avoid another fetch to the base path to resolve options
      // The headless browser must never leave the site origin, on either engine.
      const url = resolveSameOriginUrl(withQuery(path, options.props || {}), getOgImageOrigin(e))
      if (!url)
        throw new Error('[Nuxt OG Image] The browser renderer can only navigate to a same-origin path.')
      await gotoWithIdle(page, url, 10000)
    }

    const screenshotOptions: PageScreenshotOptions = {
      timeout: 10000,
      animations: 'disabled',
      type: extension === 'png' ? 'png' : 'jpeg',
    }

    const _options = options.screenshot || {}
    if (_options.delay)
      await waitForDelay(page, _options.delay)

    if (_options.mask) {
      await page.evaluate((mask) => {
        for (const el of document.querySelectorAll(mask) as any as HTMLElement[])
          el.style.display = 'none'
      }, _options.mask)
    }

    return await timings.measure('render-browser', () => takeScreenshot(page, _options.selector, screenshotOptions))
  }
  finally {
    await page.close()
  }
}
