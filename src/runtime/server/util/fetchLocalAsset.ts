import type { H3Event } from '#nuxtseo/h3'
import { fetchWithEvent } from '#nuxtseo/nitro'
import { tryCloudflareAssetsFetch } from './cloudflareAssets'
import { getOgImageOrigin } from './origin'
import { fetchWithRedirectValidation, resolveSameOriginUrl } from './ssrf'

export interface FetchLocalAssetOptions {
  fetchTimeout: number
  headers?: Record<string, string>
  /**
   * Also attempt an external HTTP fetch to `getNitroOrigin(event) + path` when
   * ASSETS and Nitro localFetch both miss. Enable for platforms where static
   * files are served by edge routing that never reaches the Nitro handler
   * (Vercel, Netlify). Disable for CF Workers where no ASSETS means no assets.
   */
  includeExternalFallback?: boolean
  /** Reject a response and continue to the next transport. */
  accept?: (bytes: ArrayBuffer) => boolean
  onStepFailure?: (url: string, err: unknown) => void
}

/**
 * Resolve a same-origin asset path to bytes, trying (in order):
 *   1. Cloudflare Workers ASSETS binding
 *   2. Nitro localFetch through the event-aware bridge, which resolves dynamic routes too
 *   3. External fetch with redirect validation (opt-in)
 *
 * All steps share a single `AbortSignal.timeout(fetchTimeout)` so a broken
 * URL can't burn N× the configured budget.
 *
 * Returns `undefined` when every step fails or times out.
 */
export async function fetchLocalAsset(
  event: H3Event,
  path: string,
  options: FetchLocalAssetOptions,
): Promise<ArrayBuffer | undefined> {
  const absolute = resolveSameOriginUrl(path, getOgImageOrigin(event))
  if (!path.startsWith('/') || !absolute)
    return
  const url = new URL(absolute)
  path = `${url.pathname}${url.search}`
  const { fetchTimeout, headers, includeExternalFallback = false, accept, onStepFailure } = options
  const deadline = AbortSignal.timeout(fetchTimeout)
  const accepted = (bytes: ArrayBuffer | undefined) => bytes && (!accept || accept(bytes)) ? bytes : undefined

  // Caller-side timeout enforcement: some transports (notably Nitro's
  // internal fetch on Cloudflare Workers) don't propagate AbortSignal to the
  // in-process handler, so a hung upstream blocks beyond fetchTimeout. Race
  // each step against a shared timer so the deadline is enforced regardless.
  let expired = false
  const timer = new Promise<undefined>((resolve) => {
    setTimeout(() => {
      expired = true
      resolve(undefined)
    }, fetchTimeout)
  })
  const race = <T>(p: Promise<T | undefined>): Promise<T | undefined> => Promise.race([p, timer])

  let result = accepted(await race(tryCloudflareAssetsFetch(event, path, deadline).catch((err) => {
    onStepFailure?.(path, err)
    return undefined
  })))
  if (result || expired)
    return result

  result = accepted(await race(fetchWithEvent<ArrayBuffer>(event, path, {
    responseType: 'arrayBuffer',
    redirect: 'manual',
    signal: deadline,
    timeout: fetchTimeout,
    headers,
    onResponse({ response }) {
      if (!response.ok)
        throw new Error(response.statusText || String(response.status))
    },
  }).catch((err: unknown) => {
    onStepFailure?.(path, err)
    return undefined
  }) as Promise<ArrayBuffer | undefined>))
  if (result || expired || !includeExternalFallback)
    return result

  return accepted(await race(fetchWithRedirectValidation(absolute, {
    signal: deadline,
    timeout: fetchTimeout,
    headers,
    trustedHost: url.host,
  }).then(buffer => buffer ?? undefined)))
}
