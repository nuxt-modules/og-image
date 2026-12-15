import { createResolver } from '@nuxt/kit'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { describe, expect, it } from 'vitest'

const { resolve } = createResolver(import.meta.url)

// Satori needs sharp to encode JPEG. Without sharp at runtime, the build warns that JPEG renders as PNG.
await setup({
  rootDir: resolve('../fixtures/server-route-image'),
  server: true,
  build: true,
  nuxtConfig: {
    ogImage: {
      compatibility: { runtime: { sharp: false } },
    },
  },
})

describe('satori JPEG without sharp', () => {
  it.each(['jpeg', 'jpg'])('renders a .%s request as PNG', async (extension) => {
    const response = await fetch(`/_og/d/c_RouteImageSatori.${extension}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    const image = Buffer.from(await response.arrayBuffer())
    expect(image.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4E, 0x47]))
  })

  it('still renders JPEG with Takumi', async () => {
    const response = await fetch('/_og/d/c_RouteImageTakumi.jpeg')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    const image = Buffer.from(await response.arrayBuffer())
    expect(image.subarray(0, 3)).toEqual(Buffer.from([0xFF, 0xD8, 0xFF]))
  })
})
