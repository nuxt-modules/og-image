import { describe, expect, it } from 'vitest'
import { dropUnsupportedExtension, parseOgImageExtensionConfig } from '../../src/runtime/shared/extension'

describe('parseOgImageExtensionConfig', () => {
  it('accepts image extensions', () => {
    expect(parseOgImageExtensionConfig({ extension: 'jpeg' }, { '/blog/**': { ogImage: { extension: 'webp' } } })).toEqual({ _tag: 'Ok' })
  })

  it('accepts config without an extension', () => {
    expect(parseOgImageExtensionConfig(undefined, { '/': { ogImage: false }, '/about': {} })).toEqual({ _tag: 'Ok' })
  })

  it.each(['svg', 'html'])('rejects %s in ogImage.defaults.extension', (extension) => {
    const result = parseOgImageExtensionConfig({ extension }, {})

    expect(result._tag).toBe('Err')
    expect(result._tag === 'Err' && result.reason).toContain('ogImage.defaults.extension')
    expect(result._tag === 'Err' && result.reason).toContain(`'${extension}'`)
  })

  it('rejects svg and html in route rules', () => {
    const result = parseOgImageExtensionConfig({}, { '/docs/**': { ogImage: { extension: 'html' } } })

    expect(result._tag).toBe('Err')
    expect(result._tag === 'Err' && result.reason).toContain('routeRules[\'/docs/**\'].ogImage.extension')
  })
})

describe('dropUnsupportedExtension', () => {
  it.each(['svg', 'html'])('removes %s and returns it', (extension) => {
    const options: { extension?: unknown } = { extension }

    expect(dropUnsupportedExtension(options)).toBe(extension)
    expect(options).toEqual({})
  })

  it('keeps an image extension', () => {
    const options = { extension: 'jpg' }

    expect(dropUnsupportedExtension(options)).toBeUndefined()
    expect(options).toEqual({ extension: 'jpg' })
  })
})

describe('dropUnsupportedExtension with a prebuilt image', () => {
  it('keeps the extension of a prebuilt url', () => {
    const options = { url: 'https://example.com/card', extension: 'svg' }

    expect(dropUnsupportedExtension(options)).toBeUndefined()
    expect(options.extension).toBe('svg')
  })
})
