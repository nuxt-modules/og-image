import { createStorage } from 'unstorage'
import lruCacheDriver from 'unstorage/drivers/lru-cache'
import { afterEach, expect, it, vi } from 'vitest'
import { toStorageKey } from '../../src/runtime/server/util/storageKey'

const storage = createStorage()
vi.mock('#nuxtseo/nitro', () => ({ useStorage: () => storage }))
vi.mock('#nuxtseo/h3', () => ({
  setHeader: () => {},
  setHeaders: () => {},
  handleCacheHeaders: () => false,
  createError: (error: unknown) => error,
}))

const { useOgImageBufferCache } = await import('../../src/runtime/server/util/cache')

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('serves a cache hit with one storage read and retains its expiry', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  const ctx = { e: { path: '/_og/d/title_Test.png' }, key: 'expiry-test', _nitro: {} } as any
  const options = { baseCacheKey: 'test-cache', cacheMaxAgeSeconds: 60 }
  const miss = await useOgImageBufferCache(ctx, options)
  if (!miss || !('update' in miss))
    throw new Error('Expected buffer cache')
  await miss.update(new Uint8Array([1, 2, 3]))
  expect(miss.expiresAt).toBe(61000)

  vi.setSystemTime(31000)
  const hasItem = vi.spyOn(storage, 'hasItem')
  const getItem = vi.spyOn(storage, 'getItem')
  const hit = await useOgImageBufferCache(ctx, options)
  if (!hit || !('cachedItem' in hit))
    throw new Error('Expected buffer cache')
  expect(hit.cachedItem).toEqual(Buffer.from([1, 2, 3]))
  expect(hit.expiresAt).toBe(61000)
  expect(getItem).toHaveBeenCalledOnce()
  expect(hasItem).not.toHaveBeenCalled()
})

it('keeps sliding expiry on configured LRU cache hits', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  const baseCacheKey = 'sliding-cache'
  storage.mount(baseCacheKey, lruCacheDriver({ ttl: 100, ttlResolution: 0, updateAgeOnHas: true, perf: { now: Date.now } }))
  try {
    const ctx = { e: {}, key: 'sliding', _nitro: {} } as any
    const options = { baseCacheKey, cacheMaxAgeSeconds: 60 }
    const first = await useOgImageBufferCache(ctx, options)
    await first?.update(Buffer.from('image'))

    vi.setSystemTime(1060)
    expect((await useOgImageBufferCache(ctx, options))?.cachedItem).toEqual(Buffer.from('image'))
    vi.setSystemTime(1120)
    expect((await useOgImageBufferCache(ctx, options))?.cachedItem).toEqual(Buffer.from('image'))
  }
  finally {
    await storage.unmount(baseCacheKey)
  }
})

it('uses the parent cache driver when a mount matches the full image key', async () => {
  const baseCacheKey = 'custom-cache'
  const ctx = { e: {}, key: 'exact-mount', _nitro: {} } as any
  const itemMount = `${baseCacheKey}:${toStorageKey('image', ctx.key)}`
  storage.mount(baseCacheKey, {
    name: 'custom',
    hasItem: () => false,
    getItem: () => ({ value: Buffer.from('image').toString('base64'), expiresAt: Date.now() + 60000, headers: {} }),
  })
  storage.mount(itemMount, createStorage().getMount().driver)
  try {
    const result = await useOgImageBufferCache(ctx, { baseCacheKey, cacheMaxAgeSeconds: 60 })
    expect(result?.cachedItem).toBe(false)
  }
  finally {
    await storage.unmount(itemMount)
    await storage.unmount(baseCacheKey)
  }
})
