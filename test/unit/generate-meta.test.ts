import type { OgImageOptions } from '../../src/runtime/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateMeta } from '../../src/runtime/shared'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('generateMeta', () => {
  const url = 'https://example.com/_og/s/abc.png'
  const options: OgImageOptions = { width: 1200, height: 600, alt: 'test', extension: 'png' }

  function tagNames(meta: ReturnType<typeof generateMeta>) {
    return meta.map(m => ('name' in m ? m.name : m.property))
  }

  it('emits twitter tags alongside og tags by default', () => {
    const names = tagNames(generateMeta(url, { ...options }))
    expect(names).toContain('twitter:card')
    expect(names).toContain('twitter:image')
    expect(names).toContain('og:image')
  })

  it('omits redundant Twitter image metadata while keeping the card and alt text', () => {
    const names = tagNames(generateMeta(url, { ...options }))
    expect(names).toContain('twitter:image:alt')
    expect(names).not.toContain('twitter:image:src')
    expect(names).not.toContain('twitter:image:width')
    expect(names).not.toContain('twitter:image:height')
  })

  it('emits twitter tags when includeTwitter is true', () => {
    const names = tagNames(generateMeta(url, { ...options }, { includeTwitter: true }))
    expect(names).toContain('twitter:card')
    expect(names).toContain('og:image')
  })

  it('omits all twitter tags when includeTwitter is false while keeping og tags', () => {
    const meta = generateMeta(url, { ...options }, { includeTwitter: false })
    expect(tagNames(meta).filter(name => String(name).startsWith('twitter:'))).toEqual([])
    const names = tagNames(meta)
    expect(names).toContain('og:image')
    expect(names).toContain('og:image:type')
    expect(names).toContain('og:image:width')
    expect(names).toContain('og:image:height')
    expect(names).toContain('og:image:alt')
  })

  it('emits nothing for the twitter key when includeTwitter is false', () => {
    const meta = generateMeta(url, { ...options, key: 'twitter' }, { includeTwitter: false })
    expect(meta).toEqual([])
  })

  it('keeps twitter tags for the twitter key by default', () => {
    const meta = generateMeta(url, { ...options, key: 'twitter' })
    expect(tagNames(meta)).toContain('twitter:card')
    expect(tagNames(meta)).not.toContain('og:image')
  })

  function imageType(imageUrl: string, opts: OgImageOptions = {}) {
    const tag = generateMeta(imageUrl, opts).find(m => 'property' in m && m.property === 'og:image:type')
    return tag ? (typeof tag.content === 'function' ? tag.content() : tag.content) : undefined
  }

  it('maps the URL extension to its MIME type', () => {
    expect(imageType('https://example.com/_og/s/abc.png')).toBe('image/png')
    expect(imageType('https://example.com/photo.JPG')).toBe('image/jpeg')
    expect(imageType('https://example.com/photo.jpeg?w=1200')).toBe('image/jpeg')
    expect(imageType('https://example.com/photo.png#v1')).toBe('image/png')
    expect(imageType('https://example.com/photo.webp?w=1200#hero')).toBe('image/webp')
    expect(imageType('https://example.com/photo.gif')).toBe('image/gif')
    expect(imageType('https://example.com/photo.avif')).toBe('image/avif')
    expect(imageType('https://example.com/logo.svg')).toBe('image/svg+xml')
  })

  it('omits the type when a prebuilt URL has no known image extension', () => {
    expect(imageType('https://cdn.example.com/img/abc123?w=1200')).toBeUndefined()
    expect(imageType('https://example.com/og/')).toBeUndefined()
    expect(imageType('https://example.com/file.php')).toBeUndefined()
    expect(imageType('https://example.com/og#section.png')).toBeUndefined()
    expect(imageType('https://example.com/.png')).toBeUndefined()
    expect(imageType('https://example.com/photo.')).toBeUndefined()
    expect(imageType('https://cdn.example.png')).toBeUndefined()
  })

  it('falls back to the configured extension for an extensionless URL', () => {
    expect(imageType('https://example.com/_og/r/blog/post', { extension: 'jpeg' })).toBe('image/jpeg')
    expect(imageType('https://example.com/og#section.png', { extension: 'jpeg' })).toBe('image/jpeg')
    expect(imageType('https://example.com/photo.', { extension: 'png' })).toBe('image/png')
    expect(imageType('https://example.com', { extension: 'png' })).toBe('image/png')
  })

  it('reads image MIME types from data URIs without falling back to extension', () => {
    expect(imageType('data:image/svg+xml;base64,PHN2Zz4=', { extension: 'png' })).toBe('image/svg+xml')
    expect(imageType('data:image/png;base64,iVBORw0KGgo=')).toBe('image/png')
    expect(imageType('DATA:IMAGE/WEBP;base64,UklGR')).toBe('image/webp')
    expect(imageType('data:text/plain;base64,SGVsbG8=', { extension: 'png' })).toBeUndefined()
  })

  it('handles reactive getters resolving to undefined without throwing', () => {
    const meta = generateMeta(() => undefined as unknown as string, {})
    const tag = meta.find(m => 'property' in m && m.property === 'og:image:type')
    expect(tag).toBeUndefined()
  })

  it('does not warn for prebuilt SVG or AVIF URLs outside dev mode', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    generateMeta('https://cdn.example.com/logo.svg', { url: 'https://cdn.example.com/logo.svg' })
    generateMeta('https://cdn.example.com/hero.avif', { url: 'https://cdn.example.com/hero.avif' })
    expect(warn).not.toHaveBeenCalled()
  })
})
