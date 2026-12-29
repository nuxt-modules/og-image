import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateMeta } from '../../src/runtime/shared'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('generateMeta dev warnings for prebuilt URLs', () => {
  it.each([
    ['https://cdn.example.com/logo.svg', 'https://cdn.example.com/logo.svg', 'image/svg+xml'],
    ['https://cdn.example.com/hero.avif', 'https://cdn.example.com/hero.avif', 'image/avif'],
    ['https://cdn.example.com/BANNER.SVG?w=1200#top', 'https://cdn.example.com/BANNER.SVG', 'image/svg+xml'],
    ['https://cdn.example.com/photo.avif#v2', 'https://cdn.example.com/photo.avif', 'image/avif'],
  ])('warns once for unsupported prebuilt format %s', (url, loggedUrl, mime) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    generateMeta(url, { url })
    generateMeta(url, { url })

    expect(warn).toHaveBeenCalledTimes(1)
    const message = warn.mock.calls[0]![0] as string
    expect(message).toContain(loggedUrl)
    expect(message).toContain(mime)
    expect(message).toContain('PNG, JPEG, or WebP')
    expect(message).toContain('X, Facebook, Slack, LinkedIn')
  })

  it('strips credentials, query strings, and hashes from warning logs and deduplicates them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const first = 'https://user:secret@cdn.example.com/@team/signed.svg?token=abc123#v1'
    const second = 'https://cdn.example.com/@team/signed.svg?token=xyz789'

    generateMeta(first, { url: first })
    generateMeta(second, { url: second })

    expect(warn).toHaveBeenCalledTimes(1)
    const message = warn.mock.calls[0]![0] as string
    expect(message).toContain('https://cdn.example.com/@team/signed.svg')
    expect(message).not.toContain('user:secret')
    expect(message).not.toContain('token=')
    expect(message).not.toContain('#v1')
  })

  it('strips credentials containing @ without stripping @ in the path', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const url = 'https://user@domain:secret@cdn.example.com/@team/multi-at.svg?token=abc#v1'

    generateMeta(url, { url })

    expect(warn).toHaveBeenCalledTimes(1)
    const message = warn.mock.calls[0]![0] as string
    expect(message).toContain('https://cdn.example.com/@team/multi-at.svg')
    expect(message).not.toContain('user')
    expect(message).not.toContain('domain')
    expect(message).not.toContain('secret')
    expect(message).not.toContain('token=')
  })

  it('warns for a prebuilt twitter-only image using an unsupported format', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const url = 'https://cdn.example.com/twitter-card.avif'

    generateMeta(url, { url, key: 'twitter' })

    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('does not warn when a prebuilt twitter-only image is disabled', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const url = 'https://cdn.example.com/disabled-twitter.svg'

    generateMeta(url, { url, key: 'twitter' }, { includeTwitter: false })

    expect(warn).not.toHaveBeenCalled()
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
