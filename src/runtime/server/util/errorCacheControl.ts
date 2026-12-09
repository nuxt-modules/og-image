import type { H3Event } from '#nuxtseo/h3'
import { H3Error, setHeader } from '#nuxtseo/h3'

function preventCaching(e: H3Event) {
  // h3 v1 can flush headers early, for example on a cached 304. A late write would replace the original error.
  if (!e.node?.res?.headersSent)
    setHeader(e, 'Cache-Control', 'no-store')
}

/**
 * Route rules give `/_og/d/**` and `/_og/r/**` a long-lived `immutable` policy before the handler runs.
 * An error response must replace that policy, or a CDN can keep a transient failure for the whole TTL.
 *
 * This works on Nitro 2 only. On Nitro 3, the h3 `headers` route rule writes its values after the handler returns.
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
