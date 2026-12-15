import type { H3Event } from '#nuxtseo/h3'
import { appendResponseHeader, createError, getRequestHeader, getRequestHost, H3Error, sendRedirect, setHeader, setResponseStatus } from '#nuxtseo/h3'
import { useStorage } from '#nuxtseo/nitro'
import compatibility from '#og-image/compatibility'
import { getSiteConfig } from '#site-config/server/composables/getSiteConfig'
import { logger } from '../../logger'
import { getBuildCachedImage, setBuildCachedImage } from '../og-image/cache/buildCache'
import { getPublishedImage, getPublishKey, publishImage } from '../og-image/cache/publish'
import { getPublishedImageCache, getPublishedImageCacheKey } from '../og-image/cache/published'
import { resolveContext } from '../og-image/context'
import { fetchPathHtmlAndExtractOptions } from '../og-image/devtools'
import { html } from '../og-image/templates/html'
import { useOgImageRuntimeConfig } from '../utils'
import { parseByteRange } from './byteRange'
import { useOgImageBufferCache } from './cache'
import { withUncacheableErrors } from './cacheControl'
import { warnPublishUnavailable } from './publishWarnings'
import { parsePurgeRequest } from './purge'
import { getEventQuery } from './query'

export function imageEventHandler(e: H3Event) {
  return withUncacheableErrors(e, () => handleImageRequest(e))
}

async function handleImageRequest(e: H3Event) {
  const reqStart = performance.now()
  const ctx = await resolveContext(e).catch((err: any) => {
    logger.error(`resolveContext error for ${e.path}:`, err?.message || err)
    throw err
  })
  if (ctx instanceof H3Error)
    return ctx
  const timings = ctx.timings
  // resolveContext creates the timings instance, so record after the fact
  // using the wall-clock measured from imageEventHandler entry.
  timings.record('resolve-context', performance.now() - reqStart)
  try {
    return await renderOgImage(e, ctx)
  }
  finally {
    timings.record('total', performance.now() - reqStart)
    const header = timings.header()
    // h3 v1 can send cached 304s early; h3 v2 prepares headers until the handler returns.
    if (header && !e.node?.res?.headersSent)
      appendResponseHeader(e, 'Server-Timing', header)
  }
}

async function renderOgImage(e: H3Event, ctx: Exclude<Awaited<ReturnType<typeof resolveContext>>, H3Error>) {
  const timings = ctx.timings

  // Satori encodes JPEG with sharp. Without sharp at runtime, the build warns that JPEG renders as PNG.
  // Prerender writes a `.jpeg` file that static hosts serve as JPEG, so it keeps failing there.
  if (!import.meta.prerender && ctx.renderer.name === 'satori' && compatibility.sharp === false && (ctx.extension === 'jpeg' || ctx.extension === 'jpg')) {
    ctx.extension = 'png'
    // A shared cache may hold JPEG bytes for this URL from a deployment with sharp.
    ctx.key = `${ctx.key}:png`
  }
  const { isDevToolsContextRequest, extension, renderer } = ctx
  const config = useOgImageRuntimeConfig(e)
  const { debug, baseCacheKey, security, publish } = config

  // Origin restriction: block runtime requests from unknown hosts.
  // Loopback requests (localhost, 127.0.0.1, ::1) are allowed only when URL
  // signing is active, so production builds running locally for e2e/CI don't
  // need to disable the check entirely. Without a secret we cannot trust the
  // Host / X-Forwarded-Host headers (user-controlled), so the allowlist must
  // be enforced. With a secret, HMAC verification is what actually protects
  // these requests; the host check is just an extra layer.
  if (!import.meta.prerender && !import.meta.dev && security?.restrictRuntimeImagesToOrigin) {
    const requestHost = getRequestHost(e, { xForwardedHost: true })
    // Parse the hostname via URL so bracketed IPv6 hosts like `[::1]:3000`
    // are handled correctly (split(':') would yield `[` as the first segment).
    let requestHostname: string | undefined
    if (requestHost) {
      try {
        requestHostname = new URL(`http://${requestHost}`).hostname
      }
      catch {
        requestHostname = undefined
      }
    }
    const isLoopback = !!security.secret && (
      requestHostname === 'localhost'
      || requestHostname === '127.0.0.1'
      || requestHostname === '::1'
    )
    if (!isLoopback) {
      const siteHost = new URL(getSiteConfig(e).url).host
      const allowedHosts = [siteHost, ...security.restrictRuntimeImagesToOrigin.map((o) => {
        try {
          return new URL(o).host
        }
        catch {
          return o
        }
      })]
      if (!requestHost || !allowedHosts.includes(requestHost)) {
        return createError({
          statusCode: 403,
          statusMessage: '[Nuxt OG Image] Host not allowed.',
        })
      }
    }
  }
  // Dev and prerender have no runtime cache, so a purge there has nothing to drop.
  const purgeRequest = import.meta.dev || import.meta.prerender
    ? { _tag: 'None' as const }
    : parsePurgeRequest(getEventQuery(e).purge, security?.secret)
  if (purgeRequest._tag === 'Denied') {
    return createError({
      statusCode: 403,
      statusMessage: '[Nuxt OG Image] Invalid purge token. Provide the signing secret as ?purge=<secret>.',
    })
  }
  const purge = purgeRequest._tag === 'Authorized'
  // debug - allow in dev mode OR when debug is enabled in config
  if ((import.meta.dev || debug) && isDevToolsContextRequest) {
    setHeader(e, 'Content-Type', 'application/json')
    // Run extraction and renderer debug in parallel
    // renderer.debug may fail if the resolved component is a default fallback
    // that doesn't match the page's actual defineOgImage component
    const [extract, rendererDebug] = await Promise.all([
      fetchPathHtmlAndExtractOptions(e, ctx.basePath, ctx.key),
      renderer.debug
        ? renderer.debug(ctx).catch((err: any) => {
            logger.debug(`renderer.debug failed for ${ctx.options.component}: ${err?.message || err}`)
            return {}
          })
        : {},
    ])
    return {
      extract,
      siteUrl: getSiteConfig(e).url,
      ...rendererDebug,
    }
  }
  switch (extension) {
    case 'html':
      setHeader(e, 'Content-Type', `text/html`)
      // if the user is loading the iframe we need to render a nicer template
      // also used for chromium screenshots
      return html(ctx)
    case 'svg': {
      if (!debug && !import.meta.dev) {
        return createError({
          statusCode: 404,
        })
      }
      if (ctx.renderer.name !== 'satori') {
        return createError({
          statusCode: 400,
          statusMessage: `[Nuxt OG Image] Generating ${extension}'s with ${renderer.name} is not supported.`,
        })
      }
      // add svg headers
      setHeader(e, 'Content-Type', `image/svg+xml`)
      const debugResult = await ctx.renderer.debug(ctx)
      return debugResult.svg
    }
    case 'png':
    case 'jpeg':
    case 'jpg':
    case 'webp':
      if (!renderer.supportedFormats.includes(extension)) {
        return createError({
          statusCode: 400,
          statusMessage: `[Nuxt OG Image] Generating ${extension}'s with ${renderer.name} is not supported.`,
        })
      }
      setHeader(e, 'Content-Type', `image/${extension === 'jpg' ? 'jpeg' : extension}`)
      break
    case 'mp4':
      if (!renderer.supportedFormats.includes(extension)) {
        return createError({
          statusCode: 400,
          statusMessage: `[Nuxt OG Image] Generating ${extension}'s with ${renderer.name} is not supported.`,
        })
      }
      // A video costs one render per frame, so render one only for an image that asked for it.
      if (!ctx.options.video) {
        return createError({
          statusCode: 400,
          statusMessage: `[Nuxt OG Image] og:video is not enabled for this image. Set the \`video\` option in defineOgImage().`,
        })
      }
      // Without URL signing, the request itself can add `video`, so only a signed URL may start a runtime render.
      if (!import.meta.prerender && !import.meta.dev && !security?.secret) {
        return createError({
          statusCode: 403,
          statusMessage: `[Nuxt OG Image] og:video renders at runtime only with URL signing. Enable URL signing, or prerender the page.`,
        })
      }
      setHeader(e, 'Content-Type', 'video/mp4')
      break
    default:
      return createError({
        statusCode: 400,
        statusMessage: `[Nuxt OG Image] Invalid request for og.${extension}.`,
      })
  }
  // Check build cache first (CI persistence)
  const buildCachedImage = import.meta.prerender
    ? getBuildCachedImage(ctx.options, extension, ctx.renderer.name)
    : null
  if (buildCachedImage) {
    timings.record('cache-hit', 0)
    return buildCachedImage
  }

  let publication = publish && extension !== 'mp4' && !import.meta.dev && !import.meta.prerender
    ? (() => {
        const key = getPublishKey(new URL(e.path, getSiteConfig(e).url).href, config.defaults, publish.cacheVersion)
        return {
          cache: getPublishedImageCache(ctx._nitro),
          cacheKey: getPublishedImageCacheKey(publish, key, extension),
          input: {
            storage: useStorage(),
            mount: publish.storage,
            baseURL: publish.baseURL,
            key,
            extension,
            maxAgeSeconds: Number(ctx.options.cacheMaxAgeSeconds),
            timeoutMs: security.renderTimeout,
            now: Date.now,
          },
        }
      })()
    : undefined
  if (publication && !purge && !publication.cache.isPublishing(publication.cacheKey, Date.now())) {
    const result = await getPublishedImage(publication.input)
    if (result._tag === 'Published' && result.expiresAt > Date.now()) {
      publication.cache.remember(publication.cacheKey, result, Date.now())
      const remainingAge = Math.max(0, Math.floor((result.expiresAt - Date.now()) / 1000))
      setHeader(e, 'Cache-Control', `public, max-age=${remainingAge}, s-maxage=${remainingAge}`)
      return sendRedirect(e, result.url, 302)
    }
    publication.cache.forget(publication.cacheKey)
    if (result._tag === 'Unavailable') {
      warnPublishUnavailable(ctx._nitro, result.reason, logger)
      publication = undefined
    }
  }

  const endCacheLookup = timings.start('cache-lookup')
  const cacheApi = await useOgImageBufferCache(ctx, {
    cacheMaxAgeSeconds: ctx.options.cacheMaxAgeSeconds,
    baseCacheKey,
    purge,
  }).finally(endCacheLookup)
  // we sent a 304 not modified
  if (typeof cacheApi === 'undefined') {
    return
  }
  if (publication && purge)
    publication.cache.forget(publication.cacheKey)

  let image: H3Error | BufferSource | Buffer | Uint8Array | false | void = cacheApi.cachedItem
  if (image) {
    timings.record('cache-hit', 0)
  }
  if (!image) {
    const timeout = security?.renderTimeout ?? 15_000
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const endRender = timings.start('render-total')
    image = await Promise.race([
      // Shared video renders keep their own deadline across range requests.
      renderShared(extension === 'mp4' ? ctx : { ...ctx, signal: controller.signal }, timeout),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error(`OG image render timed out after ${timeout}ms`)
          reject(error)
          controller.abort(error)
        }, timeout)
      }),
    ]).catch((err: any) => {
      if (err?.message?.includes('timed out')) {
        logger.error(`renderer.createImage timeout for ${e.path}`)
        return createError({ statusCode: 408, statusMessage: `[Nuxt OG Image] Request timed out while waiting for OG image render.` })
      }
      logger.error(`renderer.createImage error for ${e.path}:`, err?.stack || err?.message || err)
      throw err
    }).finally(() => {
      clearTimeout(timer)
      endRender()
    })
    if (image instanceof H3Error) {
      return image
    }
    if (!image) {
      return createError({
        statusCode: 500,
        statusMessage: `Failed to generate og.${extension}.`,
      })
    }
    await cacheApi.update(image)
    // Save to build cache for CI persistence
    if (import.meta.prerender && ctx.options.cacheMaxAgeSeconds) {
      setBuildCachedImage(ctx.options, extension, image as Buffer, ctx.options.cacheMaxAgeSeconds, ctx.renderer.name)
    }
  }
  if (publication) {
    const maxAge = Number(ctx.options.cacheMaxAgeSeconds)
    // A cache hit retains its original expiry. Publishing must never renew stale bytes.
    const expiresAt = cacheApi.expiresAt || Date.now() + (Number.isFinite(maxAge) ? Math.max(0, maxAge) : 0) * 1000
    const remainingAge = Math.max(0, (expiresAt - Date.now()) / 1000)
    const { cache, cacheKey, input } = publication
    const token = cache.begin(cacheKey, Date.now(), input.timeoutMs)
    if (token) {
      const bytes = new Uint8Array(image as Uint8Array)
      const app = ctx._nitro
      const task = publishImage({
        ...input,
        maxAgeSeconds: remainingAge,
        expiresAt,
        force: true,
        render: async () => bytes,
      }).then((result) => {
        cache.complete(cacheKey, token, result, Date.now())
        if (result._tag === 'Unavailable')
          warnPublishUnavailable(app, result.reason, logger)
      }).catch((reason) => {
        cache.complete(cacheKey, token, { _tag: 'Unavailable' }, Date.now())
        warnPublishUnavailable(app, reason, logger)
      })
      e.waitUntil(task)
    }
  }
  if (extension === 'mp4')
    return sendVideoRange(e, image)
  return image
}

type RenderContext = Exclude<Awaited<ReturnType<typeof resolveContext>>, H3Error>
type VideoRender = ReturnType<RenderContext['renderer']['createImage']>

interface VideoRenders {
  renders: Map<string, VideoRender>
  active: number
  pending: (() => void)[]
}

// Keep CPU and memory available for page and still-image requests.
const MAX_ACTIVE_VIDEO_RENDERS = 2
const MAX_PENDING_VIDEO_RENDERS = 4

/**
 * A video costs one render per frame, and a player opens it with several range requests at once.
 * Concurrent requests for one uncached video therefore share a single render.
 */
function renderShared(ctx: RenderContext, timeout: number) {
  if (ctx.extension !== 'mp4')
    return ctx.renderer.createImage(ctx)
  const nitro = ctx._nitro as { _ogImageVideoRenders?: VideoRenders }
  const state: VideoRenders = nitro._ogImageVideoRenders ||= { renders: new Map(), active: 0, pending: [] }
  const shared = state.renders.get(ctx.key)
  if (shared)
    return shared
  if (state.active >= MAX_ACTIVE_VIDEO_RENDERS && state.pending.length >= MAX_PENDING_VIDEO_RENDERS)
    return Promise.resolve(createError({ statusCode: 503 }))

  const render: VideoRender = new Promise<Awaited<VideoRender>>((resolve, reject) => {
    let queueTimer: ReturnType<typeof setTimeout> | undefined
    const start = () => {
      clearTimeout(queueTimer)
      state.active++
      // Release capacity only when the renderer stops, even if its request times out first.
      Promise.resolve().then(() => ctx.renderer.createImage(ctx)).finally(() => {
        state.active--
        state.pending.shift()?.()
      }).then(resolve, reject)
    }
    if (state.active < MAX_ACTIVE_VIDEO_RENDERS) {
      start()
    }
    else {
      state.pending.push(start)
      queueTimer = setTimeout(() => {
        state.pending.splice(state.pending.indexOf(start), 1)
        reject(new Error(`OG image render timed out after ${timeout}ms`))
      }, timeout)
    }
  }).finally(() => state.renders.delete(ctx.key))
  state.renders.set(ctx.key, render)
  return render
}

/**
 * Safari and other video players read an MP4 in byte ranges, so a cached video and a fresh render
 * both answer a `Range` request with only the requested bytes.
 */
function sendVideoRange(e: H3Event, video: BufferSource | Buffer | Uint8Array) {
  const bytes = ArrayBuffer.isView(video) ? new Uint8Array(video.buffer, video.byteOffset, video.byteLength) : new Uint8Array(video)
  setHeader(e, 'Accept-Ranges', 'bytes')
  const range = parseByteRange(getRequestHeader(e, 'range'), bytes.byteLength)
  switch (range._tag) {
    case 'Full':
      return video
    case 'Unsatisfiable':
      setResponseStatus(e, 416)
      // The cached video sets a long-lived policy. A range error must not keep it.
      setHeader(e, 'Cache-Control', 'no-store')
      setHeader(e, 'Content-Range', `bytes */${bytes.byteLength}`)
      return ''
    case 'Partial':
      setResponseStatus(e, 206)
      setHeader(e, 'Content-Range', `bytes ${range.start}-${range.end}/${bytes.byteLength}`)
      return bytes.subarray(range.start, range.end + 1)
  }
}
