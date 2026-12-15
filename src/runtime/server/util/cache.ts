import type { OgImageRenderEventContext } from '../../types'
import { fnv1a64Base36 } from 'fnv1a-64'
import { withTrailingSlash } from 'ufo'
import { joinKeys, prefixStorage } from 'unstorage'
import { handleCacheHeaders, setHeader, setHeaders } from '#nuxtseo/h3'
import { useStorage } from '#nuxtseo/nitro'
import { logger } from '../../logger'
import { toStorageKey } from './storageKey'

const directReadDrivers = new Set(['memory', 'nuxt-og-image-lru-cache', 'redis', 'cloudflare-kv-binding'])

/**
 * Emit a single warning per Nitro app when the cache backend is unreachable.
 * Throttled via a flag stashed on the Nitro app so a broken binding doesn't
 * spam the logs on every request.
 */
function warnCacheBackendUnreachable(ctx: OgImageRenderEventContext, baseCacheKey: string | false, e: unknown): void {
  if (ctx._nitro._ogImageCacheBackendWarned)
    return
  ctx._nitro._ogImageCacheBackendWarned = true
  logger.warn(`[Nuxt OG Image] Cache backend "${baseCacheKey}" unreachable, continuing without cache: ${(e as Error)?.message || e}`)
}

// TODO replace once https://github.com/unjs/nitro/pull/1969 is merged
export async function useOgImageBufferCache(ctx: OgImageRenderEventContext, options: {
  baseCacheKey: string | false
  cacheMaxAgeSeconds?: number
  /** The caller has checked the purge token. Drop the stored entry and render again. */
  purge?: boolean
}): Promise<void | { cachedItem: false | BufferSource, enabled: boolean, expiresAt: number, update: (image: BufferSource | Buffer | Uint8Array) => Promise<void> }> {
  const maxAge = Number(options.cacheMaxAgeSeconds)
  // Skip the runtime buffer cache during prerender. The output is written to a static
  // file served via the `/_og/s/**` route rule (which sets its own immutable caching),
  // and the configured backend may not exist in the Node build environment — e.g. a
  // Cloudflare KV binding is only bound at runtime in the Worker, not during prerender (#613).
  const intentionallyEnabled = options.baseCacheKey !== false && !import.meta.dev && !import.meta.prerender && maxAge > 0
  let enabled = intentionallyEnabled
  const baseCacheKey = options.baseCacheKey
  const storage = baseCacheKey === false ? undefined : useStorage()
  const cache = storage && baseCacheKey !== false ? prefixStorage(storage, withTrailingSlash(baseCacheKey)) : undefined
  // `ctx.key` is an identity that hooks may also set. The stored key is always its digest.
  const key = toStorageKey('image', ctx.key)

  // cache will invalidate if the options change
  let cachedItem: BufferSource | false = false
  let cacheExpiresAt = 0
  if (enabled && cache && storage) {
    const itemKey = joinKeys(`${baseCacheKey}`, key)
    const mount = storage.getMount(itemKey)
    // getMount adds a separator, so a mount at the exact item key may serve only its children.
    const canReadDirectly = mount.base !== `${itemKey}:` && directReadDrivers.has(mount.driver.name || '')
    const entry = await (async () => {
      if (canReadDirectly || await cache.hasItem(key))
        return cache.getItem(key)
      return null
    })().catch((e) => {
      // An unreachable backend must leave the render usable and skip cache writes.
      enabled = false
      warnCacheBackendUnreachable(ctx, options.baseCacheKey, e)
      return null
    }) as any
    if (entry) {
      const { value, expiresAt, headers } = entry
      if (options.purge) {
        await cache.removeItem(key).catch((err) => {
          // Cache purge should not fail the request if the backend already removed the item.
          void err
        })
      }
      else if (expiresAt > Date.now()) {
        cacheExpiresAt = expiresAt
        cachedItem = Buffer.from(value, 'base64')
        // Check for cache headers
        if (
          handleCacheHeaders(ctx.e, {
            modifiedTime: new Date(headers['last-modified'] as string),
            etag: headers.etag as string,
            maxAge,
          })
        ) {
          return
        }

        setHeaders(ctx.e, headers)
        setHeader(ctx.e, 'X-OG-Cache', 'HIT')
      }
      else {
        // expired
        await cache.removeItem(key).catch((err) => {
          // Expired cache cleanup is best-effort.
          void err
        })
      }
    }
  }
  if (!enabled && !import.meta.prerender) {
    // add http headers so the file isn't cached — but not during prerender, where the
    // static output is meant to be cached and its headers come from the route rule.
    setHeader(ctx.e, 'Cache-Control', 'no-cache, no-store, must-revalidate')
    setHeader(ctx.e, 'Pragma', 'no-cache')
    setHeader(ctx.e, 'Expires', '0')
  }
  return {
    enabled,
    cachedItem,
    get expiresAt() { return cacheExpiresAt },
    async update(item) {
      // `enabled` is false when caching is off OR the backend degraded mid-request;
      // either way this isn't a normal miss that will be written back.
      setHeader(ctx.e, 'X-OG-Cache', enabled ? 'MISS' : 'DISABLED')
      if (!enabled || !cache)
        return
      const value = Buffer.from(item as Uint8Array).toString('base64')
      cacheExpiresAt = Date.now() + (maxAge * 1000)
      const headers = {
        // avoid multi-tenancy cache issues
        'Vary': 'accept-encoding, host',
        'etag': `W/"${fnv1a64Base36(value)}"`,
        'last-modified': new Date().toUTCString(),
        'cache-control': `public, max-age=${maxAge}, s-maxage=${maxAge}, immutable`,
      }
      setHeaders(ctx.e, headers)
      // `expiresAt` is only checked when the same key is read again, so also hand the TTL to the driver: drivers that
      // support it (Redis, Cloudflare KV, ...) then drop entries that are never requested again. Cloudflare KV rejects
      // TTLs under 60s; a longer storage TTL is harmless since reads still honour `expiresAt`.
      await cache.setItem(key, {
        value,
        headers,
        expiresAt: cacheExpiresAt,
      }, { ttl: Math.max(maxAge, 60) }).catch(err => logger.warn(`[Nuxt OG Image] Failed to write cache for key "${key}": ${err?.message || err}`))
    },
  }
}
