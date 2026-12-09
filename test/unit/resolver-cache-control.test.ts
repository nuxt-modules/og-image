import { describe, expect, it, vi } from 'vitest'

vi.mock('#nuxtseo/h3', () => ({
  H3Error: class extends Error {},
  setHeader: () => {},
}))

const { resolverCacheControl } = await import('../../src/runtime/server/util/cacheControl')

describe('resolverCacheControl', () => {
  it('lets shared caches keep the redirect briefly and revalidate it', () => {
    expect(resolverCacheControl(60 * 60 * 24 * 3)).toBe('public, max-age=0, s-maxage=300, stale-while-revalidate=259200')
  })

  it('never marks the redirect immutable', () => {
    expect(resolverCacheControl(31536000)).not.toContain('immutable')
  })

  it('uses a short TTL as the shared age', () => {
    expect(resolverCacheControl(60)).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=60')
  })

  it('sends no policy when caching is off', () => {
    expect(resolverCacheControl(0)).toBeUndefined()
    expect(resolverCacheControl(undefined)).toBeUndefined()
  })
})
