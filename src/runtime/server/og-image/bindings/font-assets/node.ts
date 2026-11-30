import type { H3Event } from '#nuxtseo/h3'
import type { FontConfig } from '../../../../types'
import { withBase } from 'ufo'
import { fetchWithEvent, useRuntimeConfig } from '#nuxtseo/nitro'
import { getSiteConfig } from '#site-config/server/composables'
import { getFetchTimeout } from '../../../util/fetchTimeout'
import { getOgImageOrigin } from '../../../util/origin'
import { fetchWithRedirectValidation } from '../../../util/ssrf'
import { useOgImageRuntimeConfig } from '../../../utils'
import { hasFontSignature } from '../../font-binary'
import { fetchCdnFont } from './cdn'
import { fetchSpecialFontUrl, isDataFontUrl, isExternalFontUrl } from './external-url'

export async function resolve(event: H3Event, font: FontConfig, source?: 'build') {
  const originalPath = font.src || font.localPath
  const runtimeConfig = useOgImageRuntimeConfig()
  const timeout = getFetchTimeout(runtimeConfig)
  const { app } = useRuntimeConfig()
  const cdn = source === 'build' ? await fetchCdnFont(originalPath, app, timeout) : undefined
  if (cdn?.data)
    return Buffer.from(cdn.data)

  const path = cdn?.path ?? originalPath
  const origin = getOgImageOrigin(event)
  const fullPath = withBase(path, app.baseURL)

  // `data:` and external font URLs are attacker-reachable via the `fonts` URL
  // param (GHSA-q8hw-4fvp-9rwv). `data:` is decoded inline; external URLs are
  // unsupported (use @nuxt/fonts) except the site's own origin, fetched through
  // the SSRF guard. Classification is canonicalized so crafted paths like
  // " //127.0.0.1" can't slip past as relative into the raw fetch below.
  if (path && (isDataFontUrl(path) || isExternalFontUrl(path)))
    return fetchSpecialFontUrl(path, getSiteConfig(event).url, timeout)

  // Same-origin asset fetch. `trustedHost` exempts our own origin from the
  // block classifier (it may be loopback behind a proxy) while still
  // re-validating any redirect that leaves the origin — so an open redirect on
  // the app can't bounce the font fetch to an internal target (GHSA-q8hw-4fvp-9rwv).
  const target = new URL(fullPath, origin)
  const ab = await fetchWithRedirectValidation(target.href, { timeout, trustedHost: target.host }).catch(() => {
    // An unreachable origin falls through to Nitro's internal fetch.
    return null
  })
  if (ab && hasFontSignature(ab)) {
    return Buffer.from(ab)
  }
  // Fallback to Nitro's internal handler when origin is unreachable
  // (behind a proxy, serverless, or server not fully started)
  const arrayBuffer = await fetchWithEvent<ArrayBuffer>(event, fullPath, {
    responseType: 'arrayBuffer',
    timeout,
    redirect: 'manual',
    onResponse({ response }) {
      if (!response.ok)
        throw new Error(response.statusText || String(response.status))
    },
  })
  if (!arrayBuffer || !hasFontSignature(arrayBuffer))
    throw new Error('[Nuxt OG Image] The font response did not contain a supported font.')
  return Buffer.from(arrayBuffer)
}
