import type { H3Event } from '#nuxtseo/h3'
import { H3Error, setHeader } from '#nuxtseo/h3'

function preventCaching(e: H3Event) {
  // h3 v1 can flush headers early, for example on a cached 304. A late write would replace the original error.
  if (!e.node?.res?.headersSent)
    setHeader(e, 'Cache-Control', 'no-store')
}

/**
 * A CDN must not keep a transient failure, such as a render timeout, for the whole cache TTL.
 * The handlers set their success cache policy themselves, so every error gets `no-store`.
 */
export function withUncacheableErrors<T>(e: H3Event, handler: () => Promise<T>): Promise<T> {
  return handler().then(
    (result) => {
      if (result instanceof H3Error)
        preventCaching(e)
      return result
    },
    (err: unknown) => {
      preventCaching(e)
      throw err
    },
  )
}

// The redirect target changes when the page content changes, so shared caches keep it briefly and then revalidate.
const MAX_REDIRECT_SHARED_AGE_SECONDS = 300

/**
 * Cache policy for a successful resolver redirect.
 * Returns `undefined` when caching is off.
 */
export function resolverCacheControl(cacheMaxAgeSeconds: number | undefined): string | undefined {
  const ttl = Number(cacheMaxAgeSeconds)
  if (!Number.isFinite(ttl) || ttl <= 0)
    return undefined
  const sharedAge = Math.min(Math.floor(ttl), MAX_REDIRECT_SHARED_AGE_SECONDS)
  return `public, max-age=0, s-maxage=${sharedAge}, stale-while-revalidate=${Math.floor(ttl)}`
}
