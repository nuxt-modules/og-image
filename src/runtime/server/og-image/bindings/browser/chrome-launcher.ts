import type { Browser } from 'playwright-core'
import type { H3Event } from '#nuxtseo/h3'
import { Launcher } from 'chrome-launcher'
import playwrightCore from 'playwright-core'
import { useOgImageRuntimeConfig } from '../../../utils'

const chromePath = Launcher.getFirstInstallation()

export async function createBrowser(_event?: H3Event): Promise<Browser | void> {
  return playwrightCore.chromium.launch({
    headless: true,
    executablePath: chromePath,
    timeout: useOgImageRuntimeConfig().security?.renderTimeout ?? 15_000,
  })
}
