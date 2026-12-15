import { LRUCache } from 'lru-cache'

interface CacheOptions {
  max?: number
  maxSize?: number
}

const encoder = new TextEncoder()

function byteLength(value: unknown): number {
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value))
    return value.byteLength
  const data = typeof value === 'string'
    ? value
    : JSON.stringify(value, (_key, entry: unknown) => typeof entry === 'bigint' ? entry.toString() : entry) ?? ''
  return typeof Buffer === 'undefined' ? encoder.encode(data).length : Buffer.byteLength(data)
}

/** Nitro 3's built-in driver resolves its library from the app. Use OG Image's dependency. */
export default function lruCacheDriver(options: CacheOptions = {}) {
  const cache = new LRUCache<string, NonNullable<unknown>>({
    max: 1000,
    ...options,
    sizeCalculation: options.maxSize ? (value, key) => byteLength(key) + byteLength(value) : undefined,
  })
  const getItem = (key: string) => cache.get(key) ?? null
  const setItem = (key: string, value: unknown) => {
    if (value == null)
      cache.delete(key)
    else
      cache.set(key, value)
  }
  return {
    name: 'nuxt-og-image-lru-cache',
    options,
    hasItem: (key: string) => cache.has(key),
    getItem,
    getItemRaw: getItem,
    setItem,
    setItemRaw: setItem,
    removeItem: (key: string) => { cache.delete(key) },
    getKeys: () => [...cache.keys()],
    clear: () => cache.clear(),
    dispose: () => cache.clear(),
  }
}
