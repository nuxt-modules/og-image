import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolve as resolveCloudflareFont } from '../../src/runtime/server/og-image/bindings/font-assets/cloudflare'
import { resolve } from '../../src/runtime/server/og-image/bindings/font-assets/node'

const { app, fetchWithEvent, guardedFetch } = vi.hoisted(() => ({
  app: { baseURL: '/docs/', cdnURL: 'https://assets.example.com/static/' },
  fetchWithEvent: vi.fn(),
  guardedFetch: vi.fn(),
}))

vi.mock('#nuxtseo/nitro', () => ({
  fetchWithEvent,
  useRuntimeConfig: () => ({ app }),
}))
vi.mock('#nuxtseo/h3', () => ({ getRequestURL: () => new URL('https://app.example.com') }))
vi.mock('#site-config/server/composables', () => ({
  getSiteConfig: () => ({ url: 'https://app.example.com' }),
  getNitroOrigin: () => 'https://app.example.com',
}))
vi.mock('#og-image/bindings/fetch', () => ({ guardedFetch }))
vi.mock('../../src/runtime/server/utils', () => ({ useOgImageRuntimeConfig: () => ({}) }))

// eslint-disable-next-line harlanzw/no-test-file-reads -- supply a real font as a transport response.
const fontBytes = readFileSync(new URL('../../src/runtime/public/_og-fonts/inter-400-latin.ttf', import.meta.url))
const binary = () => new Uint8Array(fontBytes)
const html = '<!doctype html><title>Application</title>'
const event = { context: {} } as Parameters<typeof resolve>[0]
const font = { family: 'Inter', style: 'normal', weight: 400, src: '/docs/_nuxt/fonts/inter.ttf?v=a%2Fb', localPath: '' } as const

describe('runtime font resolution', () => {
  beforeEach(() => {
    app.cdnURL = 'https://assets.example.com/static/'
    guardedFetch.mockReset()
    fetchWithEvent.mockReset()
  })

  it('uses the configured CDN prefix for build-resolved fonts and keeps the query', async () => {
    guardedFetch.mockImplementation(async (url: string) => url === 'https://assets.example.com/static/_nuxt/fonts/inter.ttf?v=a%2Fb'
      ? new Response(binary())
      : new Response(null, { status: 403 }))

    expect((await resolve(event, font, 'build')).equals(fontBytes)).toBe(true)
    expect(fetchWithEvent).not.toHaveBeenCalled()
  })

  it('loads an absolute font URL from a CDN configured at its root', async () => {
    app.cdnURL = 'https://assets.example.com/'
    const src = 'https://assets.example.com/_nuxt/fonts/inter.ttf?v=a%2Fb'
    guardedFetch.mockImplementation(async (url: string) => url === src
      ? new Response(binary())
      : new Response(null, { status: 404 }))

    expect((await resolve(event, { ...font, src }, 'build')).equals(fontBytes)).toBe(true)
    expect(fetchWithEvent).not.toHaveBeenCalled()
  })

  it('falls back to the local asset when the CDN and the origin serve HTML with HTTP 200', async () => {
    guardedFetch.mockImplementation(async () => new Response(html))
    fetchWithEvent.mockImplementation(async (_event, path: string) => path === font.src ? binary().buffer : null)

    expect((await resolve(event, font, 'build')).equals(fontBytes)).toBe(true)
  })

  it('reconstructs the local path when a resolved CDN URL is unavailable', async () => {
    guardedFetch.mockImplementation(async (url: string) => url === 'https://app.example.com/docs/_nuxt/fonts/inter.ttf?v=a%2Fb'
      ? new Response(binary())
      : new Response(null, { status: 404 }))

    const result = await resolve(event, {
      ...font,
      src: 'https://assets.example.com/static/_nuxt/fonts/inter.ttf?v=a%2Fb',
    }, 'build')
    expect(result.equals(fontBytes)).toBe(true)
  })

  it.each([
    '/docs/docs/font.ttf',
    'https://assets.example.com/static/docs/font.ttf',
  ])('keeps the nested origin path when the CDN request for %s fails', async (src) => {
    guardedFetch.mockImplementation(async (url: string) => url === 'https://app.example.com/docs/docs/font.ttf'
      ? new Response(binary())
      : new Response(null, { status: 404 }))

    expect((await resolve(event, { ...font, src }, 'build')).equals(fontBytes)).toBe(true)
    expect(fetchWithEvent).not.toHaveBeenCalled()
  })

  it('loads a per-image relative font through the existing origin', async () => {
    guardedFetch.mockImplementation(async (url: string) => url === 'https://app.example.com/docs/_nuxt/fonts/inter.ttf?v=a%2Fb'
      ? new Response(binary())
      : new Response(null, { status: 404 }))

    expect((await resolve(event, font)).equals(fontBytes)).toBe(true)
    expect(guardedFetch.mock.calls.map(([url]) => url)).toEqual(['https://app.example.com/docs/_nuxt/fonts/inter.ttf?v=a%2Fb'])
  })

  it('does not grant a per-image font access to the configured CDN origin', async () => {
    await expect(resolve(event, { ...font, src: 'https://assets.example.com/static/inter.ttf' }))
      .rejects
      .toThrow(/not supported/)
    expect(guardedFetch).not.toHaveBeenCalled()
    expect(fetchWithEvent).not.toHaveBeenCalled()
  })

  it('rejects a successful local response that is not a font', async () => {
    guardedFetch.mockImplementation(async () => new Response(null, { status: 404 }))
    fetchWithEvent.mockImplementation(async () => new TextEncoder().encode(html).buffer)

    await expect(resolve(event, font)).rejects.toThrow(/font/i)
  })

  it('checks redirects from the CDN before falling back to the site', async () => {
    guardedFetch.mockImplementation(async (url: string) => url.startsWith('https://assets.example.com/')
      ? new Response(null, { status: 302, headers: { location: 'http://localhost/font.ttf' } })
      : new Response(binary()))

    expect((await resolve(event, font, 'build')).equals(fontBytes)).toBe(true)
    expect(guardedFetch.mock.calls.map(([url]) => url)).toEqual([
      'https://assets.example.com/static/_nuxt/fonts/inter.ttf?v=a%2Fb',
      'https://app.example.com/docs/_nuxt/fonts/inter.ttf?v=a%2Fb',
    ])
  })

  it('falls back to a local Cloudflare route if the static asset binding serves HTML', async () => {
    const assets = { fetch: vi.fn(async () => new Response(html)) }
    const request = { context: { ASSETS: assets } } as unknown as Parameters<typeof resolveCloudflareFont>[0]
    fetchWithEvent.mockResolvedValue(binary().buffer)

    expect((await resolveCloudflareFont(request, font)).equals(fontBytes)).toBe(true)
    expect(fetchWithEvent).toHaveBeenCalledWith(request, font.src, expect.anything())
  })
})
