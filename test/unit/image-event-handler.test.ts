import type { H3Event } from '#nuxtseo/h3'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createStorage } from 'unstorage'
import memoryDriver from 'unstorage/drivers/memory'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPublishedImage, getPublishKey, publishImage } from '../../src/runtime/server/og-image/cache/publish'
import { getPublishedImageCache, getPublishedImageCacheKey } from '../../src/runtime/server/og-image/cache/published'
import { imageEventHandler } from '../../src/runtime/server/util/eventHandlers'
import { createTimings } from '../../src/runtime/server/util/timings'

const { compatibility, resolveContext, useOgImageBufferCache, useStorage, useOgImageRuntimeConfig, warn } = vi.hoisted(() => ({
  compatibility: {} as { sharp?: false },
  resolveContext: vi.fn(),
  useOgImageBufferCache: vi.fn(),
  useStorage: vi.fn(),
  useOgImageRuntimeConfig: vi.fn(),
  warn: vi.fn(),
}))

// Model both adapter header APIs while retaining Node's real sent-header errors.
vi.mock('#nuxtseo/h3', () => ({
  appendResponseHeader: (event: H3Event, name: string, value: string) => {
    if (event.node?.res) {
      const current = event.node.res.getHeader(name)
      event.node.res.setHeader(name, current ? [...(Array.isArray(current) ? current : [current.toString()]), value] : value)
    }
    else {
      (event as unknown as { res: { headers: Headers } }).res.headers.append(name, value)
    }
  },
  H3Error: Error,
  createError: (input: object) => Object.assign(new Error('HTTP error'), input),
  getRequestHeader: (event: H3Event, name: string) => event.node?.req.headers[name.toLowerCase()] as string | undefined,
  getRequestHost: () => 'localhost',
  setResponseStatus: (event: H3Event, code: number) => {
    if (event.node?.res)
      event.node.res.statusCode = code
  },
  sendRedirect: (event: H3Event, url: string, status: number) => {
    event.node.res.statusCode = status
    event.node.res.setHeader('Location', url)
    return 'redirect'
  },
  setHeader: (event: H3Event, name: string, value: string) => {
    if (event.node?.res)
      event.node.res.setHeader(name, value)
    else
      (event as unknown as { res: { headers: Headers } }).res.headers.set(name, value)
  },
}))
vi.mock('#site-config/server/composables/getSiteConfig', () => ({ getSiteConfig: () => ({ url: 'http://localhost' }) }))
vi.mock('#nuxtseo/nitro', () => ({ useStorage }))
vi.mock('#og-image/compatibility', () => ({ default: compatibility }))
vi.mock('../../src/runtime/server/og-image/context', () => ({ resolveContext }))
vi.mock('../../src/runtime/server/util/cache', () => ({ useOgImageBufferCache }))
vi.mock('../../src/runtime/server/utils', () => ({ useOgImageRuntimeConfig }))
vi.mock('../../src/runtime/logger', () => ({ logger: { warn, debug: vi.fn(), error: vi.fn() } }))
vi.mock('../../src/runtime/server/og-image/cache/buildCache', () => ({ getBuildCachedImage: vi.fn(), setBuildCachedImage: vi.fn() }))
vi.mock('../../src/runtime/server/og-image/devtools', () => ({ fetchPathHtmlAndExtractOptions: vi.fn() }))
vi.mock('../../src/runtime/server/og-image/templates/html', () => ({ html: vi.fn() }))

const image = Buffer.from('cached image')

function nodeEvent() {
  const req = new IncomingMessage(new Socket())
  const res = new ServerResponse(req)
  return {
    node: { req, res },
    path: '/og.png',
    waitUntil: vi.fn(),
    get handled() { return res.headersSent },
  } as unknown as H3Event & { path: string }
}

function webEvent(node?: object) {
  return { node, path: '/og.png', res: { headers: new Headers() } }
}

function setupPublishing({ secret }: { secret?: string } = {}) {
  const app = {} as Parameters<typeof getPublishedImageCache>[0]
  const storage = createStorage().mount('public', memoryDriver())
  const input = {
    storage,
    mount: 'public',
    baseURL: 'https://images.example',
    key: getPublishKey('http://localhost/_og/d/c_Test.png', {}, 'v1'),
    extension: 'png' as const,
    maxAgeSeconds: 60,
    now: Date.now,
    render: async () => new Uint8Array(image),
  }
  useStorage.mockReturnValue(storage)
  useOgImageRuntimeConfig.mockReturnValue({
    defaults: {},
    security: { renderTimeout: 15000, secret },
    publish: { storage: input.mount, baseURL: input.baseURL, cacheVersion: 'v1' },
  })
  const createImage = vi.fn(async () => image)
  resolveContext.mockResolvedValue({
    _nitro: app,
    timings: createTimings(),
    extension: 'png',
    renderer: { supportedFormats: ['png'], createImage },
    options: { cacheMaxAgeSeconds: 60 },
  })
  const event = nodeEvent()
  event.path = '/_og/d/c_Test.png'
  const cache = getPublishedImageCache(app)
  const cacheKey = getPublishedImageCacheKey({ storage: input.mount, baseURL: input.baseURL }, input.key, input.extension)
  return { app, storage, input, event, cache, cacheKey, createImage }
}

beforeEach(() => {
  vi.resetAllMocks()
  delete compatibility.sharp
  useOgImageRuntimeConfig.mockReturnValue({})
  resolveContext.mockResolvedValue({
    timings: createTimings(),
    extension: 'png',
    renderer: { supportedFormats: ['png'] },
    options: {},
  })
  useOgImageBufferCache.mockResolvedValue({ cachedItem: image })
})

afterEach(async () => {
  if (vi.isFakeTimers())
    await vi.runOnlyPendingTimersAsync()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('imageEventHandler response timing', () => {
  it('cancels renderer work when the HTTP render deadline expires', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    const update = vi.fn()
    useOgImageRuntimeConfig.mockReturnValue({ security: { renderTimeout: 10 } })
    useOgImageBufferCache.mockResolvedValue({ update })
    resolveContext.mockResolvedValue({
      timings: createTimings(),
      extension: 'png',
      options: {},
      renderer: {
        supportedFormats: ['png'],
        createImage: (ctx: { signal?: AbortSignal }) => {
          signal = ctx.signal
          return new Promise(() => {})
        },
      },
    })
    const response = imageEventHandler(nodeEvent())
    await vi.advanceTimersByTimeAsync(10)
    expect(await response).toMatchObject({ statusCode: 408 })
    expect(signal?.aborted).toBe(true)
    expect(update).not.toHaveBeenCalled()
  })

  it('redirects when the published manifest takes more than 500 ms to read', async () => {
    vi.useFakeTimers()
    const { storage, input, event } = setupPublishing()
    const published = await publishImage(input)
    if (published._tag !== 'Published')
      throw new Error('Expected publication')
    const read = storage.getItem.bind(storage)
    vi.spyOn(storage, 'getItem').mockImplementation(async (key, options) => {
      await new Promise(resolve => setTimeout(resolve, 750))
      return read(key, options)
    })

    const response = imageEventHandler(event)
    await vi.advanceTimersByTimeAsync(750)

    expect(await response).toBe('redirect')
    expect(event.node.res.getHeader('Location')).toBe(published.url)
    expect(useOgImageBufferCache).not.toHaveBeenCalled()
  })

  it('publishes in the background after a slow manifest miss', async () => {
    vi.useFakeTimers()
    const { storage, input, event } = setupPublishing()
    const read = storage.getItem.bind(storage)
    const delayedRead = vi.spyOn(storage, 'getItem').mockImplementation(async (key, options) => {
      await new Promise(resolve => setTimeout(resolve, 750))
      return read(key, options)
    })

    const response = imageEventHandler(event)
    await vi.advanceTimersByTimeAsync(750)

    expect(await response).toBe(image)
    expect(event.waitUntil).toHaveBeenCalledOnce()
    await vi.mocked(event.waitUntil).mock.calls[0]![0]
    delayedRead.mockRestore()
    expect(await getPublishedImage(input)).toMatchObject({ _tag: 'Published', url: expect.stringMatching(/^https:\/\/images\.example\//) })
  })

  it('returns image bytes without waiting for a background upload', async () => {
    vi.useFakeTimers()
    const storage = createStorage().mount('public', memoryDriver())
    vi.spyOn(storage, 'setItemRaw').mockReturnValue(new Promise(() => {}))
    useStorage.mockReturnValue(storage)
    useOgImageRuntimeConfig.mockReturnValue({
      defaults: {},
      security: { renderTimeout: 100 },
      publish: { storage: 'public', baseURL: 'https://images.example', cacheVersion: 'v1' },
    })
    resolveContext.mockResolvedValue({
      _nitro: {},
      timings: createTimings(),
      extension: 'png',
      renderer: { supportedFormats: ['png'] },
      options: { cacheMaxAgeSeconds: 60 },
    })
    const event = nodeEvent()
    event.path = '/_og/d/c_Test.png'
    const completed = vi.fn()
    const response = imageEventHandler(event).then(completed)
    await vi.advanceTimersByTimeAsync(0)
    expect(completed).toHaveBeenCalledWith(image)
    await response
    expect(event.waitUntil).toHaveBeenCalledOnce()
    const next = nodeEvent()
    next.path = event.path
    expect(await imageEventHandler(next)).toBe(image)
    expect(next.waitUntil).not.toHaveBeenCalled()
  })

  it('warms the local URL cache only after the background upload completes', async () => {
    const { storage, input, event, cache, cacheKey } = setupPublishing()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const write = storage.setItemRaw.bind(storage)
    vi.spyOn(storage, 'setItemRaw').mockImplementation(async (key, value, options) => {
      await gate
      await write(key, value, options)
    })
    const expiresAt = Date.now() + 5000
    useOgImageBufferCache.mockResolvedValue({ cachedItem: image, expiresAt })
    expect(await imageEventHandler(event)).toBe(image)
    expect(cache.get(cacheKey, Date.now())).toBeUndefined()
    release()
    await vi.mocked(event.waitUntil).mock.calls[0]![0]
    const published = await getPublishedImage(input)
    expect(cache.get(cacheKey, Date.now())).toEqual(published)
    expect(cache.get(cacheKey, Date.now())?.expiresAt).toBe(expiresAt)
  })

  it('redirects a published image without rendering or extending its redirect TTL', async () => {
    vi.useFakeTimers({ now: 1000 })
    const { input, event } = setupPublishing()
    const published = await publishImage(input)
    if (published._tag !== 'Published')
      throw new Error('Expected publication')
    await vi.advanceTimersByTimeAsync(1500)
    expect(await imageEventHandler(event)).toBe('redirect')
    expect(event.node.res.statusCode).toBe(302)
    expect(event.node.res.getHeader('Location')).toBe(published.url)
    expect(event.node.res.getHeader('Cache-Control')).toBe('public, max-age=58, s-maxage=58')
    expect(useOgImageBufferCache).not.toHaveBeenCalled()
    expect(event.waitUntil).not.toHaveBeenCalled()
  })

  it('bypasses the published object on purge and publishes the fresh bytes', async () => {
    const { input, event, createImage } = setupPublishing({ secret: 'signing-secret' })
    const old = await publishImage(input)
    const fresh = Buffer.from('fresh image')
    createImage.mockResolvedValue(fresh)
    useOgImageBufferCache.mockResolvedValue({ cachedItem: false, update: vi.fn(), expiresAt: Date.now() + 60000 })
    event.path += '?purge=signing-secret'
    expect(await imageEventHandler(event)).toBe(fresh)
    expect(useOgImageBufferCache).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ purge: true }))
    expect(event.node.res.statusCode).toBe(200)
    await vi.mocked(event.waitUntil).mock.calls[0]![0]
    expect(await getPublishedImage(input)).not.toEqual(old)
  })

  it.each([
    { secret: undefined, query: '?purge' },
    { secret: undefined, query: '?purge=true' },
    { secret: 'signing-secret', query: '?purge' },
    { secret: 'signing-secret', query: '?purge=wrong' },
  ])('answers 403 to a purge that lacks the signing secret ($query, secret: $secret)', async ({ secret, query }) => {
    const { input, event, cache, cacheKey, createImage } = setupPublishing({ secret })
    const published = await publishImage(input)
    await imageEventHandler(event)
    useOgImageBufferCache.mockClear()
    vi.mocked(event.waitUntil).mockClear()
    event.path += query
    expect(await imageEventHandler(event)).toMatchObject({ statusCode: 403 })
    expect(useOgImageBufferCache).not.toHaveBeenCalled()
    expect(createImage).not.toHaveBeenCalled()
    expect(cache.get(cacheKey, Date.now())).toEqual(published)
    expect(await getPublishedImage(input)).toEqual(published)
    expect(event.waitUntil).not.toHaveBeenCalled()
  })

  it('answers 403 to a purge on a server without a publish target', async () => {
    useOgImageRuntimeConfig.mockReturnValue({ security: {} })
    const event = nodeEvent()
    event.path = '/_og/d/c_Test.png?purge=1'
    expect(await imageEventHandler(event)).toMatchObject({ statusCode: 403 })
    expect(useOgImageBufferCache).not.toHaveBeenCalled()
  })

  it('serves the image without purging when the query has no purge', async () => {
    useOgImageRuntimeConfig.mockReturnValue({ security: { secret: 'signing-secret' } })
    const event = nodeEvent()
    expect(await imageEventHandler(event)).toBe(image)
    expect(useOgImageBufferCache).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ purge: false }))
  })

  it('warns once per app when publishing fails and still serves each image', async () => {
    const app = {}
    useStorage.mockReturnValue(createStorage())
    useOgImageRuntimeConfig.mockReturnValue({
      defaults: {},
      security: { renderTimeout: 100 },
      publish: { storage: 'missing', baseURL: 'https://files.example.com', cacheVersion: 'v1' },
    })
    resolveContext.mockImplementation(async () => ({
      _nitro: app,
      timings: createTimings(),
      extension: 'png',
      renderer: { supportedFormats: ['png'] },
      options: { cacheMaxAgeSeconds: 60 },
    }))
    for (let request = 0; request < 2; request++) {
      const event = nodeEvent()
      event.path = '/_og/d/c_Test.png'
      expect(await imageEventHandler(event)).toBe(image)
    }
    expect(warn).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Publish storage is unavailable'), expect.stringContaining('mounted driver'))
  })

  it('adds timing to an unsent Node response and returns the image', async () => {
    const event = nodeEvent()

    expect(await imageEventHandler(event)).toBe(image)
    expect(event.node.res.getHeader('Server-Timing')).toContain('total;dur=')
  })

  it.each([
    { existing: 'app;dur=12' },
    { existing: ['app;dur=12', 'db;dur=4'] },
  ])('preserves existing Node timing $existing', async ({ existing }) => {
    const event = nodeEvent()
    event.node.res.setHeader('Server-Timing', existing)

    expect(await imageEventHandler(event)).toBe(image)
    const timing = event.node.res.getHeader('Server-Timing')
    const value = Array.isArray(timing) ? timing.join(', ') : String(timing)
    for (const metric of [existing].flat())
      expect(value).toContain(metric)
    expect(value).toContain('total;dur=')
  })

  it('preserves existing web timing', async () => {
    const event = webEvent()
    event.res.headers.set('Server-Timing', 'app;dur=12, db;dur=4')

    expect(await imageEventHandler(event as unknown as H3Event)).toBe(image)
    const timing = event.res.headers.get('Server-Timing')
    expect(timing).toContain('app;dur=12, db;dur=4')
    expect(timing).toContain('total;dur=')
  })

  it('preserves a committed 304 response', async () => {
    const event = nodeEvent()
    useOgImageBufferCache.mockImplementation(async () => {
      event.node.res.writeHead(304)
      event.node.res.end()
    })

    expect(await imageEventHandler(event)).toBeUndefined()
    expect(event.node.res.statusCode).toBe(304)
    expect(event.node.res.getHeader('Server-Timing')).toBeUndefined()
  })

  it('preserves the original error after Node headers are sent', async () => {
    const event = nodeEvent()
    const error = new Error('cache failed')
    useOgImageBufferCache.mockImplementation(async () => {
      event.node.res.writeHead(200)
      throw error
    })

    await expect(imageEventHandler(event)).rejects.toBe(error)
    expect(event.node.res.getHeader('Server-Timing')).toBeUndefined()
  })

  it.each([undefined, {}])('adds timing to a web response with node=%j', async (node) => {
    const event = webEvent(node)

    expect(await imageEventHandler(event as unknown as H3Event)).toBe(image)
    expect(event.res.headers.get('Server-Timing')).toContain('total;dur=')
  })

  it('preserves the original error and timing on a web response', async () => {
    const event = webEvent()
    const error = new Error('cache failed')
    useOgImageBufferCache.mockRejectedValue(error)

    await expect(imageEventHandler(event as unknown as H3Event)).rejects.toBe(error)
    expect(event.res.headers.get('Server-Timing')).toContain('total;dur=')
  })
})

describe('imageEventHandler og:video', () => {
  function videoRequest(security: { secret?: string }) {
    useOgImageRuntimeConfig.mockReturnValue({ defaults: {}, security: { renderTimeout: 15000, ...security } })
    useOgImageBufferCache.mockResolvedValue({ cachedItem: false, update: vi.fn() })
    const createImage = vi.fn(async () => image)
    resolveContext.mockResolvedValue({
      _nitro: {},
      key: 'video-key',
      timings: createTimings(),
      extension: 'mp4',
      renderer: { name: 'takumi', supportedFormats: ['mp4'], createImage },
      // Without signing, the request itself can carry this option.
      options: { video: true, cacheMaxAgeSeconds: 60 },
    })
    const event = nodeEvent()
    event.path = '/_og/d/mp4_dHJ1ZQ,c_Test.takumi.mp4'
    return { event, createImage }
  }

  it('refuses a runtime video render when URL signing is off', async () => {
    const { event, createImage } = videoRequest({})
    expect(await imageEventHandler(event)).toMatchObject({ statusCode: 403 })
    expect(createImage).not.toHaveBeenCalled()
  })

  it('shares one render between concurrent requests for the same video', async () => {
    const { event, createImage } = videoRequest({ secret: 'test-secret' })
    let finish!: (bytes: typeof image) => void
    createImage.mockImplementation(() => new Promise<typeof image>((resolve) => {
      finish = resolve
    }))
    const second = nodeEvent()
    second.path = event.path
    const responses = Promise.all([imageEventHandler(event), imageEventHandler(second)])
    await vi.waitFor(() => expect(createImage).toHaveBeenCalled())
    finish(image)
    expect(await responses).toEqual([image, image])
    expect(createImage).toHaveBeenCalledOnce()
  })

  it('renders a runtime video when URL signing is on', async () => {
    const { event, createImage } = videoRequest({ secret: 'test-secret' })
    await imageEventHandler(event)
    expect(createImage).toHaveBeenCalledOnce()
  })

  it('bounds distinct video misses and rejects requests beyond the pending limit', async () => {
    const { createImage } = videoRequest({ secret: 'test-secret' })
    const context = await resolveContext()
    resolveContext.mockImplementation(async (event: H3Event) => ({ ...context, key: event.path, timings: createTimings() }))
    const finishes: (() => void)[] = []
    let active = 0
    let peak = 0
    createImage.mockImplementation(async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise<void>(resolve => finishes.push(resolve))
      active--
      return image
    })
    const requests = Array.from({ length: 7 }, (_, index) => {
      const event = nodeEvent()
      event.path = `/signed-${index}.mp4`
      return imageEventHandler(event)
    })
    try {
      await vi.waitFor(() => expect(createImage).toHaveBeenCalled())
      expect(active).toBe(2)
      expect(await requests[6]).toMatchObject({ statusCode: 503 })
      useOgImageBufferCache.mockResolvedValueOnce({ cachedItem: image })
      expect(await imageEventHandler(nodeEvent())).toBe(image)
      const stillRenderer = vi.fn(async () => image)
      resolveContext.mockResolvedValueOnce({
        ...context,
        extension: 'png',
        renderer: { supportedFormats: ['png'], createImage: stillRenderer },
      })
      expect(await imageEventHandler(nodeEvent())).toBe(image)
      expect(stillRenderer).toHaveBeenCalledOnce()
      const duplicate = nodeEvent()
      duplicate.path = '/signed-0.mp4'
      requests.push(imageEventHandler(duplicate))
      for (let completed = 0; completed < 6; completed += 2) {
        await vi.waitFor(() => expect(createImage).toHaveBeenCalledTimes(completed + 2))
        finishes.splice(0).forEach(finish => finish())
      }
      expect(await Promise.all(requests.slice(0, 6))).toEqual(Array.from({ length: 6 }).fill(image))
      expect(await requests[7]).toBe(image)
      expect(peak).toBe(2)
      const retry = nodeEvent()
      retry.path = '/retry.mp4'
      createImage.mockResolvedValue(image)
      expect(await imageEventHandler(retry)).toBe(image)
    }
    finally {
      createImage.mockResolvedValue(image)
      finishes.splice(0).forEach(finish => finish())
      await Promise.all(requests)
    }
  })

  it('expires queued videos without starting them or releasing active render slots', async () => {
    vi.useFakeTimers()
    const { createImage } = videoRequest({ secret: 'test-secret' })
    const context = await resolveContext()
    resolveContext.mockImplementation(async (event: H3Event) => ({ ...context, key: event.path, timings: createTimings() }))
    const finishes: (() => void)[] = []
    createImage.mockImplementation(async () => {
      await new Promise<void>(resolve => finishes.push(resolve))
      return image
    })
    const request = (path: string) => {
      const event = nodeEvent()
      event.path = path
      return imageEventHandler(event)
    }
    const requests = ['/one.mp4', '/two.mp4', '/queued.mp4'].map(request)
    await vi.advanceTimersByTimeAsync(0)
    expect(createImage).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(15000)
    expect(await Promise.all(requests)).toEqual([
      expect.objectContaining({ statusCode: 408 }),
      expect.objectContaining({ statusCode: 408 }),
      expect.objectContaining({ statusCode: 408 }),
    ])
    const retry = request('/retry.mp4')
    await vi.advanceTimersByTimeAsync(0)
    expect(createImage).toHaveBeenCalledTimes(2)
    createImage.mockResolvedValue(image)
    finishes.forEach(finish => finish())
    expect(await retry).toBe(image)
    expect(createImage).toHaveBeenCalledTimes(3)
  })

  it('starts the next queued video when an encoder fails', async () => {
    const { createImage } = videoRequest({ secret: 'test-secret' })
    const context = await resolveContext()
    resolveContext.mockImplementation(async (event: H3Event) => ({ ...context, key: event.path, timings: createTimings() }))
    const failure = new Error('encoder failed')
    let fail!: (error: Error) => void
    let finish!: (bytes: typeof image) => void
    createImage.mockImplementationOnce(() => new Promise<typeof image>((_, reject) => {
      fail = reject
    })).mockImplementationOnce(() => new Promise<typeof image>((resolve) => {
      finish = resolve
    }))
    const requests = Array.from({ length: 3 }, (_, index) => {
      const event = nodeEvent()
      event.path = `/signed-${index}.mp4`
      return imageEventHandler(event).catch(error => error)
    })
    await vi.waitFor(() => expect(createImage).toHaveBeenCalledTimes(2))
    fail(failure)
    expect(await requests[0]).toBe(failure)
    expect(await requests[2]).toBe(image)
    finish(image)
    expect(await requests[1]).toBe(image)
    expect(createImage).toHaveBeenCalledTimes(3)
  })
})

describe('imageEventHandler JPEG without sharp', () => {
  function jpegRequest(rendererName: string) {
    useOgImageBufferCache.mockResolvedValue({ cachedItem: undefined, update: vi.fn() })
    const createImage = vi.fn(async (ctx: { extension: string }) => Buffer.from(ctx.extension))
    resolveContext.mockResolvedValue({
      timings: createTimings(),
      key: 'jpeg-image',
      extension: 'jpeg',
      renderer: { name: rendererName, supportedFormats: ['png', 'jpeg', 'jpg'], createImage },
      options: {},
    })
    const event = nodeEvent()
    event.path = '/_og/d/c_Test.jpeg'
    return { event, createImage }
  }

  it('renders Satori JPEG requests as PNG when the runtime has no sharp', async () => {
    compatibility.sharp = false
    const { event } = jpegRequest('satori')

    expect(await imageEventHandler(event)).toEqual(Buffer.from('png'))
    expect(event.node.res.getHeader('Content-Type')).toBe('image/png')
  })

  it('caches the PNG fallback apart from JPEG bytes that another deployment cached', async () => {
    compatibility.sharp = false
    const { event } = jpegRequest('satori')

    await imageEventHandler(event)
    expect(useOgImageBufferCache.mock.calls[0]![0].key).not.toBe('jpeg-image')
  })

  it('keeps JPEG for renderers that encode it without sharp', async () => {
    compatibility.sharp = false
    const { event } = jpegRequest('takumi')

    expect(await imageEventHandler(event)).toEqual(Buffer.from('jpeg'))
    expect(event.node.res.getHeader('Content-Type')).toBe('image/jpeg')
    expect(useOgImageBufferCache.mock.calls[0]![0].key).toBe('jpeg-image')
  })
})
