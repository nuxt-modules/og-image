import { createResolver } from '@nuxt/kit'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { describe, expect, it } from 'vitest'
import { extractOgImageUrl } from '../utils'

const { resolve } = createResolver(import.meta.url)

// The `/_og/d/**` and `/_og/r/**` route rules send a long-lived `immutable` policy.
// An error must replace it, or a CDN can keep a transient failure for the whole TTL.
await setup({
  rootDir: resolve('../fixtures/basic'),
  server: true,
  build: true,
  nuxtConfig: {
    ogImage: {
      security: {
        // Every runtime render times out, so the image endpoint returns a 408.
        renderTimeout: 1,
      },
    },
  },
})

function expectNotStored(res: Response) {
  expect(res.headers.get('cache-control')).toBe('no-store')
}

describe('error responses are not cacheable', () => {
  it('image endpoint: returned 400', async () => {
    const res = await fetch('/_og/d/o_abc123.png')
    expect(res.status).toBe(400)
    expectNotStored(res)
  }, 60000)

  it('image endpoint: thrown 500 for an unknown component', async () => {
    const res = await fetch('/_og/d/c_DoesNotExist.png')
    expect(res.status).toBe(500)
    expectNotStored(res)
  }, 60000)

  it('image endpoint: render timeout 408', async () => {
    const html = await $fetch('/satori/query-param?title=TimeoutTest') as string
    const ogUrl = extractOgImageUrl(html)
    expect(ogUrl).toBeTruthy()
    const res = await fetch(ogUrl!)
    expect(res.status).toBe(408)
    expectNotStored(res)
  }, 60000)

  it('resolver endpoint: 400 for an internal route', async () => {
    const res = await fetch('/_og/r/_internal', { redirect: 'manual' })
    expect(res.status).toBe(400)
    expectNotStored(res)
  }, 60000)

  it('resolver endpoint: 400 for an oversized path', async () => {
    const res = await fetch(`/_og/r/${'a'.repeat(2100)}`, { redirect: 'manual' })
    expect(res.status).toBe(400)
    expectNotStored(res)
  }, 60000)

  it('resolver endpoint: success keeps the route rule policy', async () => {
    const res = await fetch('/_og/r/satori', { redirect: 'manual' })
    expect(res.status).toBe(302)
    expect(res.headers.get('cache-control')).toContain('max-age=')
  }, 60000)
})
