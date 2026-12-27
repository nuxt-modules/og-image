import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateMeta } from '../../src/runtime/shared'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('generateMeta dev warnings for prebuilt URLs', () => {
  it.each([
    ['https://cdn.example.com/logo.svg', 'image/svg+xml'],
    ['https://cdn.example.com/hero.avif', 'image/avif'],
    ['https://cdn.example.com/BANNER.SVG?w=1200#top', 'image/svg+xml'],
    ['https://cdn.example.com/photo.avif#v2', 'image/avif'],
  ])('warns once for unsupported prebuilt format %s', (url, mime) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    generateMeta(url, { url })
    generateMeta(url, { url })

    expect(warn).toHaveBeenCalledTimes(1)
    const message = warn.mock.calls[0]![0] as string
    expect(message).toContain(url)
    expect(message).toContain(mime)
    expect(message).toContain('PNG, JPEG, or WebP')
    expect(message).toContain('X, Facebook, Slack, LinkedIn')
  })

  it('warns for a prebuilt twitter-only image using an unsupported format', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const url = 'https://cdn.example.com/twitter-card.avif'

    generateMeta(url, { url, key: 'twitter' })

    expect(warn).toHaveBeenCalledTimes(1)
  })

  it.each([
    'https://cdn.example.com/card.png',
    'https://cdn.example.com/card.jpg',
    'https://cdn.example.com/card.jpeg',
    'https://cdn.example.com/card.webp',
    'https://cdn.example.com/media/abc123',
  ])('does not warn for supported or extensionless prebuilt URL %s', (url) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    generateMeta(url, { url })

    expect(warn).not.toHaveBeenCalled()
  })

  it('does not warn for rendered non-prebuilt images', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    generateMeta('https://example.com/_og/d/card.svg', { extension: 'svg' })

    expect(warn).not.toHaveBeenCalled()
  })
})
